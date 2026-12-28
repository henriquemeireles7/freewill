# Architecture

freewill is a headless CRM with a decision layer on top and an ops engine underneath, built as one native Blood `0.0.23` binary. It embeds SQLite (`bsqlite`, WAL mode, 5 s busy timeout) and the Mission Control web assets, so it needs no broker, database server, or Node/Python runtime.

`freewill doctor` reports `"subsystems":8`:

1. Durable loops
2. Work board
3. OTel
4. Experiments and axioms
5. Gen 3
6. Health
7. Decisions
8. CRM

The section headers in `src/*.blood` use the same numbering for 1–7. The CRM modules carry the `Customer Brain` and `Client Records` headers.

## Topology

```mermaid
flowchart TB
  subgraph clients[Clients]
    MCP[MCP agent - stdio or POST /mcp JSON-RPC]
    HTTP[HTTP / JSON clients]
    UI[Mission Control UI]
    IN[Webhooks + OTel JSONL]
  end
  subgraph bin[freewill binary]
    CRM["CRM pillars<br/>/api/crm/* · freewill.crm_*"]
    DEC["Decisions layer<br/>/api/decisions/* · freewill.*decision*"]
    ENG["Ops engine<br/>loops · board · otel · experiments · gen3 · health"]
  end
  CRMDB[(crm.db<br/>customer PII)]
  OPSDB[(freewill.db<br/>PII-free ops)]
  MCP --> CRM & DEC & ENG
  HTTP --> CRM & DEC & ENG
  UI --> ENG
  IN --> ENG
  CRM --> CRMDB
  CRM -- "approvals: IDs + counts only" --> OPSDB
  DEC --> OPSDB
  ENG --> OPSDB
```

There are three entry points: `serve` (HTTP, the embedded UI and remote MCP at `POST /mcp`), `mcp` (MCP over stdio) and the CLI subcommands, including `mcp-token create|list|revoke` for remote MCP tokens. `serve`, `mcp` and `bench-crm` open both databases. The other CLI subcommands open `freewill.db` only. `route_crm_api` (`src/crm_api.blood`) handles `/api/crm/*` before the engine router, and hands the sales and support paths to `route_crm_sales` and `route_crm_support`. `route_decisions_api` (`src/decisions_api.blood`) handles `/api/decisions/*`.

## Two Databases: the PII Wall

| | `crm.db` | `freewill.db` |
|---|---|---|
| Holds | Customer PII and records | Ops state: workflows, tasks, telemetry, experiments, findings, approvals, decisions, remote MCP tokens and audit |
| Path | `FREEWILL_CRM_DB` or `--crm-db`. The default is `crm.db` beside `freewill.db` (`<name>.crm.db` for other file names). | `FREEWILL_DB` or `--db`. The default is `$HOME/.freewill/freewill.db`. |
| Opened by | `open_crm_store` (`src/crm_store.blood`) | `open_store` (`src/store.blood`) |
| Tables | 30 | 29 (schema `user_version` 6) |

The rules that keep `crm.db` and `freewill.db` apart:

- **Customer data stays in `crm.db`.** Names, emails, phones, handles, message bodies and payment events are written only there.
- **CRM approvals carry only IDs and counts.** A CRM action that needs approval (a campaign send, a content publish or solving a money-gated ticket) creates its row in `freewill.db` `fw_approvals` through `create_pending_approval`. The title holds only the campaign, content or ticket ID plus a count, channel or category, and it passes through `sanitize_text`.
- **Remote MCP stores no PII.** `fw_mcp_tokens` keeps only the SHA-256 digest of each token. `fw_mcp_audit` keeps the token ID, tool name, result code and timing, never arguments or results.
- **Ops free text is sanitized.** Free text bound for `freewill.db` passes through `sanitize_text`, which redacts API keys, bearer tokens, JWTs, PEM blocks and email addresses. This covers task titles, telemetry, findings and approvals.
- **Every row is scoped to a project.** Rows in both databases are keyed by `project_id`, which must match `^[a-z0-9][a-z0-9._-]{0,63}$`. Over HTTP, a CRM request can name its project in the `X-Freewill-Project` header. If the header disagrees with the `project_id` in the query or body, the request gets `403`.
- **Forgetting a contact leaves no PII behind.** `freewill.crm_gdpr_forget` erases the contact's PII across all `crm.db` tables, then writes a SHA-256 receipt to `fw_gdpr_receipts` that contains no PII. The receipt returned to the caller lists the rows erased per section (21 sections, from `identities` to `contact`). Its hash covers those counts with the project and contact, so two different erasures do not share a hash. The stored row keeps only the hash. Erase and receipt run in one transaction: any failure, including at `COMMIT`, rolls back every table. Feedback votes are erased only on this project's feedback, so another project's tallies stay intact. Revenue events (cl-b584): an event that a deal in the project links as its revenue is kept but anonymized (`contact_id` cleared, `external_event_id` replaced by `forgotten:<event id>`), so won revenue in the forecast stays right; the receipt counts these as `revenue_events_anonymized`. Every other event of the contact is deleted and counted as `revenue_events`, because nothing in `crm.db` sums unlinked events and the payment provider keeps the bookkeeping record. Amount, currency, status, provider and time stay on kept events. New events cannot use the `forgotten:` prefix. A provider event replayed after forget is no longer recognized as a duplicate. Deals keep their amounts and stages, but lose the contact link, title, next step and lost reason. Tickets lose their subject, CSAT comment and external reference. Custom field values on the contact's deals and tickets are deleted. Owner rows on those deals and tickets stay, because they name only the record and a staff owner.
- **Export lists every row that forget touches.** `freewill.crm_gdpr_export` returns the contact, consents, messages, the full timeline (no 200-event cap), attributions, revenue events, feedback, account links, owners, custom fields, deals with stage history, tickets, and `deal_ticket_custom_fields`. Its receipt hashes a count for each of these sections, never their values. A bundle whose JSON is over 4 MiB (or a lower `max_bytes`) is never cut short: the call returns `413` with each section's row count, stores no receipt, and the caller fetches each section with `section`, `offset` and `limit`. Every page carries `total`, `offset`, `count`, `next_offset` and `complete`, and stays within the cap unless a single row is larger than the cap on its own.
- **Pulse reads only the ops database.** `freewill_pulse` and `/api/pulse` report ops counts only. They never read `crm.db`.

## CRM Pillar Modules (`crm.db`)

| Pillar | Source | Tables |
|---|---|---|
| **Client Records** | `crm_store.blood`, `crm_contacts.blood`, `crm_accounts.blood`, `crm_accounts_api.blood` | `fw_contacts`, `fw_identities`, `fw_consents`, `fw_suppressions`, `fw_timeline`, `fw_gdpr_receipts`, `fw_accounts`, `fw_contact_accounts`, `fw_record_owners`, `fw_custom_field_defs`, `fw_custom_field_values` |
| **Sales** | `crm_sales.blood` (pipelines, deals, leads, forecast), `crm_sales_api.blood` (HTTP and MCP), `crm_growth.blood` (revenue, attribution) | `fw_pipelines`, `fw_pipeline_stages`, `fw_deals`, `fw_deal_stage_history`, `fw_revenue_events`, `fw_attributions` |
| **Customer Support** | `crm_support.blood` (tickets, SLA, macros, CSAT), `crm_support_api.blood` (HTTP and MCP), `crm_engage.blood` (inbox), `mcp_dispatch.blood` / `server_api.blood` (`support.ingest`) | `fw_tickets`, `fw_sla_policies`, `fw_macros`, `fw_threads`, `fw_messages` |
| **Marketing** | `crm_engage.blood` (segments, campaigns), `crm_growth.blood` (referrals, CAPI, content) | `fw_segments`, `fw_campaigns`, `fw_deliveries`, `fw_referrals`, `fw_capi_outbox`, `fw_content_queue` |
| **Decision evidence** | `crm_growth.blood` (feedback) | `fw_feedback`, `fw_feedback_votes` |

Notes on behaviour:

- **Identities.** Identities are normalized before they are stored: emails are lowercased, phones are reduced to `+` and digits, and handles lose their leading `@`. Each identity kind (`email`, `phone`, `whatsapp`, `ig`, `stripe`, `lastlink`) is indexed, so a lookup goes straight to one contact.
- **Consent.** Every opt-in, opt-out or revocation is stored with a proof hash. Opt-out and revoked entries feed the suppression list, and segment evaluation skips suppressed addresses.
- **Campaigns.** `queue_campaign_send` resolves the recipients first. If there is more than one recipient, or the campaign is cold outbound, it opens a Four-Stops approval and sets the campaign to `pending_approval`. Delivery feedback counts bounces and complaints. When complaints reach the threshold, the campaign is paused as `paused_spam`.
- **CAPI.** The CAPI outbox accepts the `meta` and `google` platforms. It only queues events as `queued_dry_run`; nothing is sent to an ad platform.
- **Revenue.** Revenue events are idempotent on `(provider, external_event_id)` and update contact LTV in the same transaction. The LTV copy into feedback votes touches only votes on the contact's own project's feedback.
- **Deals.** Each project gets a default pipeline (`new` 10%, `qualified` 25%, `demo` 40%, `proposal` 60%, `negotiation` 80%, `won` 100%, `lost` 0%). A custom pipeline has 3–20 stages, with exactly one won stage, at least one lost stage and at least one open stage. Every stage change is written to `fw_deal_stage_history`. A lost deal needs a `lost_reason`, and a closed deal must be reopened before it can move. Winning a deal promotes the contact to `paid` when the lifecycle rules allow that move, never from `paid` or `advocate`. A revenue event can link to one deal of the same contact and currency. The forecast weights every open deal by its stage probability, grouped by expected close month and owner. Won commit, win rate and sales-cycle length cover deals closed inside a window, which defaults to the last 90 days.
- **Tickets.** Statuses run `new`, `open`, `pending`, `on_hold`, `solved`, `closed`. `closed` is final, and `pending` and `on_hold` pause the resolution clock. Each priority has a default SLA (first response / resolution): `low` 24 h / 5 d, `normal` 8 h / 2 d, `high` 2 h / 1 d, `urgent` 30 min / 4 h. A thread holds at most one ticket that is not `closed`, and `external_ref` makes opening idempotent. Billing and refund tickets, and tickets whose category or subject carries a Four-Stops signal, are money-gated: solving one opens a `crm_ticket_solve` approval and leaves the ticket unsolved until a human approves. Replies and macros are recorded on the thread and never delivered. Each solved or closed ticket takes one 1–5 CSAT rating.

### CRM HTTP Routes

Every route lives under `/api/crm/` and takes `project_id` from the `X-Freewill-Project` header, the query string, or the JSON body.

| Area | Routes |
|---|---|
| Contacts | `GET`/`POST /contacts`, `POST /contacts/stage`, `POST /contacts/enrich`, `GET /timeline` |
| Consent | `POST /consents`, `GET /consents/check` |
| Accounts | `GET`/`POST /accounts`, `POST /accounts/link`, `POST /accounts/unlink`, `GET /accounts/by-contact` |
| Owners & fields | `GET`/`POST /owners`, `POST /owners/unassign`, `GET`/`POST /fields/defs`, `GET`/`POST /fields` |
| Inbox | `POST /messages` |
| Segments & campaigns | `POST /segments`, `GET`/`POST /segments/eval`, `POST /campaigns`, `POST /campaigns/queue`, `POST /campaigns/approve`, `POST /campaigns/feedback` |
| Revenue & attribution | `POST /revenue`, `POST /attributions`, `POST /capi` |
| GDPR/LGPD | `GET`/`POST /gdpr/export`, `POST /gdpr/forget` |
| Sales | `GET`/`POST /pipelines`, `GET`/`POST /deals` (`GET ?id=` returns one deal with its stage history), `GET /deals/stale`, `POST /deals/stage`, `POST /deals/win`, `POST /deals/lose`, `POST /deals/reopen`, `POST /deals/update`, `GET /leads`, `POST /leads/convert`, `GET /forecast` |
| Support | `GET`/`POST /tickets` (`GET ?id=` returns one ticket), `POST /tickets/update`, `POST /tickets/approve`, `POST /tickets/reply`, `POST /tickets/csat`, `GET /tickets/csat/summary`, `POST /tickets/feedback`, `GET`/`POST /macros`, `POST /macros/apply`, `GET`/`POST /sla/policies`, `GET`/`POST /sla/scan` |
| Feedback, referrals, content | `POST /feedback`, `POST /feedback/vote`, `GET /feedback/top`, `POST /referrals`, `POST /referrals/redeem`, `POST /content-queue` |

## Decision Layer (`freewill.db`)

| Source | Role |
|---|---|
| `decisions.blood` | Proposing and deciding: question gatekeeper, `CHOICE` cards with 2–3 options, unified approvals, taste rules |
| `decisions_feed.blood` | For-You ranking: 4-bucket balance boost (`FEATURES`, `QUALITY`, `SPEED_SAFETY`, `APPROVALS`), template quality, Shadow CEO agreement, decisions log |
| `decisions_lineage.blood` | Votes, skips, asks, settings, commit receipts, and lineage from each decision to its tasks, commits, OTel, experiments and `financial_return_cents` |
| `decisions_api.blood` | `/api/decisions/*` (`feed`, `log`, `lineage`, `settings`, `propose`, `ask`, `commit-receipt`, `decide`, `vote`, `skip`) and the MCP tools. It also lets a local decisions app call it through CORS. |

The tables are `fw_decisions`, `fw_decision_options`, `fw_decision_votes`, `fw_taste_rules`, `fw_decision_settings` and `fw_commit_receipts`.

CRM evidence reaches the decision layer through the agent. The agent reads `freewill.crm_top_feedback`, account LTV and revenue events, then passes them to `freewill.propose_decision` as `context` and `expected_impact`. The code has no automatic job that turns CRM data into decisions.

`freewill.decide` resolves any linked Four-Stops approval and can spawn a work board task. Over MCP it requires `FREEWILL_APPROVAL_TOKEN` to be set on the server.

## Ops Engine (`freewill.db`)

| Subsystem | Tables | HTTP |
|---|---|---|
| **Durable loops** | `fw_control`, `fw_workflows`, `fw_workflow_runs`, `fw_dead_letters` | `/api/workflows` (+ `/trigger`, `/tick`, `/pause`, `/kill-switch`, `/dlq`, `/dlq/replay`), `/webhooks/*` |
| **Work board** | `fw_tasks`, `fw_task_deps`, `fw_surface_locks` | `/api/board/tasks`, `/claim`, `/done`, `/locks`, `/pulse` |
| **OTel** | `fw_otel_spans`, `fw_otel_metrics`, `fw_otel_errors` | `/v1/otel/jsonl`, `/v1/traces`, `/v1/metrics`, `/v1/errors`, `/api/otel/spans`, `/rollups`, `/errors` |
| **Experiments & axioms** | `fw_experiments`, `fw_exp_observations`, `fw_axioms`, `fw_axiom_evidence` | `/api/experiments` (+ `/bucket`, `/obs`, `/evaluate`), `/api/axioms` (+ `/evidence`) |
| **Gen 3 & approvals** | `fw_gen3_findings`, `fw_gen3_ledger`, `fw_gen3_meta_reviews`, `fw_approvals` | `/api/gen3/findings`, `/api/gen3/meta-review`, `/api/approvals`, `/api/approvals/decide`, `/api/support/ingest` |
| **Health** | `fw_health_probes`, `fw_health_incidents`, `fw_rollbacks` | `/api/health`, `/api/health/probes` (+ `/run`), `/api/health/incidents`, `/api/health/rollbacks` |

`/api/pulse` returns the consolidated ops snapshot.

### Gen 3 Escalation Ladder

1. **`l0`, the `$0` check:** a deterministic probe, schema check or fingerprint match. It costs no model tokens.
2. **`l0_heal`, the `$0` verified self-heal:** applies a known non-money fix and verifies it afterwards. A heal that passes resolves the finding as `healed_at_zero`, with proof in `fw_gen3_ledger`.
3. **`small_ai_triage`:** a compact classification and dedup step, used when a deterministic heal cannot resolve the finding.
4. **`strong_ai_wake`:** wakes a strong agent with a redacted `context_packet_json`. The agent then records a Q0..Q4 meta-review (`q0_eliminate`, `q1_better_check`, `q2_context_score`, `q3_self_heal`, `q4_propagate`) so that repeats of the issue drop back to `$0`.

### Four-Stops Invariants

1. Anything that touches billing, refunds, payouts, live prices, ad spend or locked gates carries `money_gated = 1` or a `four_stops_action`. That covers workflows, probes, findings, CRM sends, money-gated ticket solves and the MCP tools.
2. For money-gated items, `auto_heal_allowed` is always `false`. Health rollbacks log `status = 'blocked'`, and Gen 3 records `tier_used = 'suppressed_four_stops'`.
3. Execution resumes only after a human approval token is recorded in `fw_approvals`. Approvals over MCP also require `FREEWILL_APPROVAL_TOKEN` on the server, and remote MCP (`POST /mcp`) refuses them outright. Each token digest can be used only once.
4. `sanitize_text` redacts secrets and email addresses before ops data is stored.

## HTTP Security

- **Guarded paths.** The guard in `check_http_guard` covers `/api/*`, `/v1/*`, `/webhooks/*` and every non-`GET` request.
- **Without a token.** If `FREEWILL_API_TOKEN` is not set, guarded requests are accepted only when the server is bound to loopback and the `Host` check plus the `Origin`/`Referer` check pass. `serve` refuses to bind a non-loopback host without the token.
- **With a token.** If `FREEWILL_API_TOKEN` is set, every guarded request must send `Authorization: Bearer <token>`.
- **Extra hosts.** `FREEWILL_ALLOWED_HOSTS` adds `Host` values that the guard accepts.
- **Webhooks.** When `FREEWILL_WEBHOOK_SECRET` is set, every `/webhooks/*` request needs a valid HMAC in `X-Freewill-Signature` and `X-Freewill-Timestamp`.
- **Remote MCP.** `POST /mcp` always needs an `Authorization: Bearer fwm_…` token, even on loopback, and does not accept `FREEWILL_API_TOKEN`. Each token holds scopes (`crm:read`, `crm:write`, `ops:read`, `ops:write`) and a project list, expires (90 days by default) and is rate-limited per minute. A tool outside the token's scopes, or a `project_id` outside its projects, gets `-32003`. Approval decisions (`approval_decide`, `freewill.decide`) are human-only and always refused remotely. The account, sales and support CRM tools are mapped to `crm:read` or `crm:write` (cl-7c2e); money-gated ones still stop at a Four-Stops approval. Stdio MCP has no token layer, because the client launches the binary itself. See [Remote Transport](MCP-REFERENCE.md#remote-transport-post-mcp).

## Embedded Mission Control

`web/index.html`, `web/styles.css` and `web/app.js` are compiled into `src/web_assets_*.blood` and served by `get_web_asset(path)`. Unit tests check that the compiled copies match `web/` byte for byte. Mission Control has views for the engine (overview and pulse, loops, board, OTel, experiments, Gen 3 and health) and for approvals. CRM screens are in progress (cl-5dd4).
