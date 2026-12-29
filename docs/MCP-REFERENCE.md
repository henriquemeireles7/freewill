# MCP Tool Reference

`freewill mcp` runs an MCP server that speaks newline-delimited JSON-RPC 2.0 over stdin and stdout, on protocol `2024-11-05`. `freewill serve` also serves the same tools remotely at `POST /mcp`, limited by token scopes (see [Remote Transport](#remote-transport-post-mcp)). Both open both databases: CRM tools read and write `crm.db`, and every other tool uses `freewill.db`. See [Architecture](ARCHITECTURE.md#two-databases-the-pii-wall).

The code registers **83 tools**:

- 45 CRM tools
- 8 decision tools
- 30 engine tools

All canonical tool names in `tools/list` are dot-free (`^[a-zA-Z0-9_-]{1,64}$`, using `freewill_*` underscores). Legacy dotted aliases (`freewill.*`, including `freewill.support.ingest` and `freewill.pulse`) remain accepted on `tools/call` for one release for backward compatibility with existing consumers.

This page is generated from the `add_mcp_tool` calls in `src/mcp.blood`, `src/crm_api.blood`, `src/crm_accounts_api.blood`, `src/crm_sales_api.blood`, `src/crm_support_api.blood`, `src/crm_kb_api.blood`, `src/crm_scoring_api.blood`, `src/crm_webhooks_api.blood` and `src/decisions_api.blood`, and checked against `tools/list`. Required and optional arguments come from each tool's input schema, and each description is the one in code. In the `Gate` column, **money-gated** is the `money_gated` flag set in code, and ¹ marks a tool that `tools/list` reports as gated even though the code does not set the flag.

> [!IMPORTANT]
> **Nine tools are money-gated in code:** `freewill_crm_queue_campaign`, `freewill_crm_queue_content`, `freewill_crm_ticket_open`, `freewill_crm_ticket_update`, `freewill_crm_macro_apply`, `freewill_crm_kb_draft_answer`, `freewill_decide`, `approval_decide` and `freewill_support_ingest`. They carry `money_gated: true` and `auto_heal_allowed: false`. Each of these calls does one of three things:
>
> - **Opens an approval.** Bulk or cold campaign sends, content publishing, billing KB drafts and billing tickets from `freewill_support_ingest` open a Four-Stops approval in `fw_approvals`. So does solving a money-gated support ticket with `freewill_crm_ticket_update`, or with `freewill_crm_macro_apply` when the macro sets the status to `solved`. The ticket stays unsolved and the call returns `ok: false` with reason `four_stops_approval_required` and the `approval_id`.
> - **Consumes a token.** `approval_decide` consumes a human approval token. So does `freewill_decide` when the decision is linked to an approval. Over MCP, that requires the server to have `FREEWILL_APPROVAL_TOKEN` set.
> - **Runs ungated.** `freewill_crm_queue_campaign` queues a warm send to a single recipient without an approval. `freewill_support_ingest` files a non-billing ticket without one. `freewill_crm_ticket_open` only records the ticket, and every other ticket or macro change that does not solve a money-gated ticket needs no approval.

`tools/list` publishes these flags under each tool's `annotations`.

¹ **Listed only.** bloodkit's Four-Stops text matcher also flags `freewill_crm_lookup_contact` and `freewill_crm_record_revenue` as `money_gated`, because their descriptions mention Stripe. These two tools run without an approval. Only their `tools/list` annotations change.

## Transport

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"freewill_crm_upsert_contact","arguments":{"project_id":"demo","full_name":"Ada Example","email":"ada@example.com"}}}' \
  | FREEWILL_DB=./freewill.db ./build/freewill mcp
```

Every CRM write tool requires `project_id`, which must match `^[a-z0-9][a-z0-9._-]{0,63}$`.

## Remote Transport (`POST /mcp`)

`freewill serve` also serves MCP over Streamable HTTP for hosted assistants that cannot spawn a stdio process. Everything goes through one endpoint, `POST /mcp`. It uses the same dispatcher as `freewill mcp`, so a permitted tool call gets byte-identical JSON-RPC output on both transports.

| Rule | Behaviour |
|---|---|
| Method | `POST` with `Content-Type: application/json`. Any other method gets `405` with `Allow: POST`. A different content type gets `415`. |
| Body | One JSON-RPC 2.0 request per POST. A batch (`[...]`) gets `400` with error `-32600`. Replies are `application/json`; there is no SSE stream. |
| Notifications | A request without an `id` gets `202 Accepted` with an empty body. |
| `initialize` | Echoes `protocolVersion` if it is `2025-06-18`, `2025-03-26` or `2024-11-05`. Otherwise the reply uses `2025-06-18`. |
| `MCP-Protocol-Version` | Optional. If sent, it must be one of the versions above, or the request gets `400`. |
| Sessions | None. The endpoint is stateless and issues no `Mcp-Session-Id`. |
| Auth | `Authorization: Bearer fwm_…` is always required, loopback included. A missing token gets `401` with `WWW-Authenticate: Bearer realm="freewill-mcp"`. An invalid, expired or revoked token gets `401` with `error="invalid_token"` added to that header. |
| Origin | If an `Origin` header is sent, it must be `http://localhost`, `http://127.0.0.1` or `http://[::1]` (any port), or appear in `FREEWILL_MCP_ALLOWED_ORIGINS` (comma-separated, exact match). Any other origin gets `403`. |
| Host | The usual Host allow-list still applies. Behind a tunnel or proxy, add its hostname to `FREEWILL_ALLOWED_HOSTS`. |
| Rate limit | Each token gets a fixed 60-second window of `FREEWILL_MCP_RATE_PER_MIN` requests (default 120). Requests over the limit get `429` with `Retry-After`. |
| Body size | Same 8 MiB limit as every other route. |

`/mcp` does not accept `FREEWILL_API_TOKEN`, and `/api/*` does not accept MCP tokens. `/api/*` behaves exactly as before.

### Tokens

```sh
freewill mcp-token create --label claude --scopes crm:read,crm:write --projects eddy,scaly [--ttl-days 90]
freewill mcp-token list
freewill mcp-token revoke mct_<id>
```

- `create` prints the token (`fwm_` + 64 hex characters) exactly once.
- Only its SHA-256 digest is stored, in `fw_mcp_tokens` in the ops database. Lookups compare digests in constant time.
- `list` shows id, label, scopes, projects, status (`active`, `expired` or `revoked`) and timestamps. It never shows the token or its digest.
- `last_used_s` is `0` until the token's first use. After that it is refreshed at most once every 60 seconds.
- The TTL defaults to 90 days and must be between 1 and 3650 days.

### Scopes

A tool can be called remotely only if it is listed below and the token holds that scope. Every other tool is denied, and `tools/list` returns only the tools the token can call (using canonical dot-free names; legacy dotted aliases are still accepted on `tools/call` for one release).

| Scope | Tools |
|---|---|
| `crm:read` | `freewill_crm_lookup_contact`, `freewill_crm_eval_segment`, `freewill_crm_gdpr_export`, `freewill_crm_top_feedback`, `freewill_crm_account_get`, `freewill_crm_owner_list`, `freewill_crm_deal_list`, `freewill_crm_lead_inbox`, `freewill_crm_forecast`, `freewill_crm_ticket_list`, `freewill_crm_kb_search`, `freewill_crm_webhook_list`, `freewill_crm_webhook_deliveries` |
| `crm:write` | `freewill_crm_upsert_contact`, `freewill_crm_record_consent`, `freewill_crm_ingest_message`, `freewill_crm_record_revenue`, `freewill_crm_gdpr_forget`, `freewill_crm_queue_campaign`, `freewill_crm_queue_content`, `freewill_crm_account_upsert`, `freewill_crm_account_link`, `freewill_crm_owner_assign`, `freewill_crm_field_define`, `freewill_crm_field_set`, `freewill_crm_pipeline_list`, `freewill_crm_deal_create`, `freewill_crm_deal_move`, `freewill_crm_deal_update`, `freewill_crm_lead_convert`, `freewill_crm_ticket_open`, `freewill_crm_ticket_update`, `freewill_crm_ticket_reply`, `freewill_crm_ticket_sla_scan`, `freewill_crm_macro_apply`, `freewill_crm_ticket_csat`, `freewill_crm_ticket_feedback`, `freewill_crm_kb_upsert`, `freewill_crm_kb_draft_answer`, `freewill_crm_score_rule_upsert`, `freewill_crm_lead_score`, `freewill_crm_lead_assign`, `freewill_crm_webhook_register`, `freewill_crm_webhook_replay` |
| `ops:read` | `workflow_list`, `board_task_list`, `board_locks_list`, `otel_rollups`, `otel_errors`, `axiom_list`, `approvals_list`, `health_incidents_list`, `freewill_decisions_feed` |
| `ops:write` | `board_task_create`, `experiment_create`, `axiom_create`, `gen3_report_finding`, `freewill_ask_decision` |

- Scopes are independent: `crm:write` does not include `crm:read`.
- Money-gated tools keep their Four-Stops approval lock. Gated sends become `pending_approval` and wait for a human. Remote `freewill_crm_ticket_open`, `freewill_crm_ticket_update` and `freewill_crm_macro_apply` keep the ticket solve lock: solving a money-gated ticket returns `four_stops_approval_required` and opens a pending approval.
- Tools are placed by what their code does. `freewill_crm_pipeline_list` (seeds a default pipeline), `freewill_crm_ticket_sla_scan` (marks breaches) and `freewill_crm_ticket_csat` (records ratings) write, so they need `crm:write`.
- `approval_decide`, `freewill_decide` (and legacy `freewill.decide`), and any `*_decide` or `approve` tool can never be called remotely, whatever the token's scopes. Calls to them get `-32003` with `Forbidden: approval decisions are human-only`.
- Unlisted tools are denied, for example `freewill_pulse`, `workflow_register`, `freewill_propose_decision` and `freewill_support_ingest`. They do not appear in a remote `tools/list`, and calls to them get `-32003` with `Forbidden: tool not permitted for this token`.

### Project scoping

Every remote `tools/call` must pass a string `project_id` that is in the token's `--projects` list. There is no fallback to a default project. If `app`, `app_id` or `default_project_id` is present, it must also be in the list.

A denied call gets JSON-RPC error `-32003` with a fixed message and no project data.

### Audit

Each remote `tools/call` writes one row to `fw_mcp_audit` with `token_id`, `tool` (normalized canonical name), `ok`, `code`, `ms` and `ts_s`. Arguments and results are never stored. A tool that is not in the scope table above is recorded as `unlisted`, unless it is `approval_decide` or `freewill_decide`.

### Example

```sh
curl -s http://127.0.0.1:8787/mcp \
  -H "Authorization: Bearer $FREEWILL_MCP_TOKEN" -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"freewill_crm_top_feedback","arguments":{"project_id":"eddy"}}}'
```

## 1. CRM

### 1.1 Client Records

Contacts, identities, consent and suppression, companies/accounts, owners, custom fields, GDPR/LGPD.

- `freewill_crm_lookup_contact` accepts either `contact_id` or `kind` + `value`, where `kind` has schema enum `["email", "phone", "whatsapp", "ig", "stripe", "lastlink"]`. Passing a shorthand field such as `{"project_id":"demo","email":"a@b.com"}` or an unsupported `kind` returns a structured what/why/fix error listing the allowed kinds and exact call shape.
- `freewill_crm_record_consent` and `freewill_crm_ingest_message` expose `channel` enum `["email", "whatsapp", "ig_dm", "sms", "in_app"]` (plus `status` enum `["opted_in", "opted_out", "revoked", "pending"]` and `direction` enum `["inbound", "outbound"]`).

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `freewill_crm_upsert_contact` | — | `project_id` | `canonical_person_id`, `full_name`, `email`, `phone`, `whatsapp_id`, `ig_handle`, `stripe_customer_id`, `lastlink_customer_id`, `tags_csv`, `enrichment_json` | Upsert a customer contact and sync normalized identities in isolated crm.db |
| `freewill_crm_lookup_contact` | listed only ¹ | `project_id` | `contact_id`, `kind` (`email\|phone\|whatsapp\|ig\|stripe\|lastlink`), `value` | Resolve a customer contact by id or O(1) indexed identity (email/phone/whatsapp/ig/stripe/lastlink) |
| `freewill_crm_record_consent` | — | `project_id`, `contact_id`, `channel`, `status` | `source`, `proof_hash` | Record channel opt-in/opt-out/revoked consent with SHA-256 proof and auto-suppression |
| `freewill_crm_account_upsert` | — | `project_id` | `account_id`, `name`, `domain`, `industry`, `size_band`, `lifecycle`, `tags_csv`, `owner_id` | Upsert a company/account by id or normalized domain with lifecycle prospect\|customer\|churned, tags and owner |
| `freewill_crm_account_get` | — | `project_id` | `account_id`, `lifecycle`, `owner_id`, `tag`, `limit`, `cursor` | Get an account view (linked contacts, LTV revenue rollup, custom fields) by account_id, or list accounts filtered by lifecycle/owner_id/tag with keyset cursor |
| `freewill_crm_account_link` | — | `project_id`, `contact_id` | `account_id`, `role`, `is_primary`, `unlink`, `auto` | Link or unlink a contact to an account (one primary per contact), or auto-link by business email domain skipping free-mail |
| `freewill_crm_owner_assign` | — | `project_id`, `record_kind`, `record_id` | `owner_id`, `unassign` | Assign or unassign an operator/agent owner handle for a contact\|account\|deal\|ticket record |
| `freewill_crm_owner_list` | — | `project_id`, `owner_id` | `record_kind`, `limit` | List records owned by an operator/agent handle, optionally filtered by record_kind |
| `freewill_crm_field_define` | — | `project_id`, `record_kind`, `key`, `field_type` | `label`, `options_csv`, `required` | Define a typed custom field (text\|number\|bool\|date\|enum) for a record kind; max 100 per kind |
| `freewill_crm_field_set` | — | `project_id`, `record_kind`, `record_id`, `key` | `value` | Set (or clear with empty value) a strictly validated custom field value on a record and return its fields |
| `freewill_crm_gdpr_export` | — | `project_id`, `contact_id` | `section`, `offset`, `limit`, `max_bytes` | Export a complete portable GDPR/LGPD JSON bundle for a contact (incl. the full `timeline`, `account_links`, `record_owners`, `custom_fields`, `deals` with stage `history`, `tickets`, `deal_ticket_custom_fields`) with a SHA-256 audit receipt over per-section counts. Over 4 MiB it fails with per-section totals and no receipt; then page each section with `section`/`offset`/`limit` until `complete` |
| `freewill_crm_gdpr_forget` | — | `project_id`, `contact_id` | — | Atomically erase all PII for a contact across crm.db tables and emit a PII-free SHA-256 audit receipt whose `sections` list the rows erased per section; the hash covers those counts, the project and the contact |

The export bundle holds the contact, consents, messages, timeline, attributions, revenue events, feedback, account links, record owners, custom fields, deals with stage history, and tickets (cl-ea1b, `1da5b00`). cl-6062 added the full timeline (no 200-event cap) and `deal_ticket_custom_fields`, the custom field values on the contact's deals and tickets. Forget deletes those values in the same transaction. The receipt hashes a count for each section, never their values. Forget (cl-b584) deletes the contact's revenue events, except an event a deal links as its revenue: that one is kept for the forecast with `contact_id` cleared and `external_event_id` set to `forgotten:<event id>`. The receipt lists both counts (`revenue_events`, `revenue_events_anonymized`); `freewill_crm_record_revenue` rejects external ids that start with `forgotten:`.

### 1.2 Sales, Lead Scoring & Routing

Pipelines with ordered stages, deals, the lead inbox, stale-deal tracking, deterministic lead scoring, round-robin assignment and a weighted forecast, plus payment events and LTV. Every project gets a default pipeline (`pipe_default_<project>`) with stages `new`, `qualified`, `demo`, `proposal`, `negotiation`, `won` and `lost`. Custom pipelines are HTTP-only (`POST /api/crm/pipelines`).

- Marking a deal `lost` needs a `lost_reason`. A closed deal must be reopened before it can move.
- Winning a deal promotes its contact to `paid` when the lifecycle rules allow that move. A contact that is already `paid` or `advocate` keeps its stage.
- `freewill_crm_deal_update` links a revenue event only if it belongs to the same contact and uses the same currency. Each revenue event links to at most one deal.
- A deal is stale when it is open and its next-step due time is unset or past.
- No sales tool is money-gated.

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `freewill_crm_pipeline_list` | — | `project_id` | — | List sales pipelines with ordered stages and win probabilities (seeds the default pipeline) |
| `freewill_crm_deal_create` | — | `project_id`, `contact_id`, `title` | `pipeline_id`, `stage_key`, `account_id`, `owner_id`, `amount_cents`, `currency`, `expected_close_s`, `next_step`, `next_step_due_s`, `source` | Create an open deal for an existing contact in a pipeline stage |
| `freewill_crm_deal_move` | — | `project_id`, `deal_id` | `stage_key`, `outcome`, `lost_reason` | Move a deal to a stage, or set outcome won\|lost\|reopen (lost needs lost_reason) |
| `freewill_crm_deal_update` | — | `project_id`, `deal_id` | `next_step`, `next_step_due_s`, `owner_id`, `revenue_event_id` | Set a deal next step and due time, assign owner, or link a same-contact revenue event |
| `freewill_crm_deal_list` | — | `project_id` | `deal_id`, `status`, `owner_id`, `pipeline_id`, `contact_id`, `stale`, `limit` | Get one deal with stage history (deal_id), list deals by filters, or list stale open deals (stale=true) |
| `freewill_crm_lead_inbox` | — | `project_id` | `source`, `tag`, `limit` | List lead-stage contacts with no open deal, optionally by utm source or tag |
| `freewill_crm_lead_convert` | — | `project_id`, `contact_id` | `title`, `pipeline_id`, `stage_key`, `owner_id`, `amount_cents`, `currency`, `expected_close_s`, `next_step`, `next_step_due_s`, `source` | Convert a lead-stage contact with no open deal into a new open deal |
| `freewill_crm_forecast` | — | `project_id` | `currency`, `from_s`, `to_s` | Weighted pipeline by close month and owner, won commit, win rate and sales cycle over a window |
| `freewill_crm_record_revenue` | listed only ¹ | `project_id`, `contact_id`, `provider`, `external_event_id`, `amount_cents` | `currency`, `status` | Record an idempotent Stripe or Lastlink revenue event and atomically update contact LTV |
| `freewill_crm_score_rule_upsert` | — | `project_id`, `name`, `field`, `op`, `points` | `id`, `value`, `active` | Create or update a deterministic lead scoring rule (`eq\|contains\|gte\|exists`, points `-100..100`) |
| `freewill_crm_lead_score` | — | `project_id` | `contact_id`, `stage`, `limit` | Compute and persist deterministic lead score and breakdown for one contact or batch |
| `freewill_crm_lead_assign` | — | `project_id`, `contact_id` | `pool_key`, `owner_ids`, `owners_csv` | Atomically round-robin assign a contact/lead to the next active owner in a project pool |

### 1.3 Customer Support & Help Center KB

Tickets with SLA timers, macros, recorded replies, CSAT, ticket-to-feedback, markdown Help Center KB articles + grounded Four-Stops answer drafts, on top of inbox threads and the `freewill_support_ingest` contract.

- Statuses are `new`, `open`, `pending`, `on_hold`, `solved` and `closed`. `closed` is final, and a `solved` ticket can only reopen or close. `pending` and `on_hold` pause the resolution clock.
- Default SLA targets (first response / resolution, in minutes) are `low` 1440/7200, `normal` 480/2880, `high` 120/1440 and `urgent` 30/240. Creating SLA policies and macros is HTTP-only.
- A thread can have only one ticket that is not `closed`.
- A ticket is money-gated when the call sets `money_gated`, its category is `billing` or `refund`, or its category or subject contains a Four-Stops signal. Solving it opens a `crm_ticket_solve` approval instead. After a human approves with `approval_decide` (or `POST /api/crm/tickets/approve`), call `freewill_crm_ticket_update` with `status: "solved"` again.
- Replies, macros and KB answer drafts are recorded only. freewill never delivers them to the customer.

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `freewill_crm_ticket_open` | **money-gated** | `project_id`, `contact_id` | `thread_id`, `channel`, `body_text`, `subject`, `category`, `priority`, `assignee_id`, `external_ref`, `tags_csv`, `money_gated` | Open a support ticket on an existing contact thread or a first inbound message; billing/refund tickets are money_gated |
| `freewill_crm_ticket_list` | — | `project_id` | `ticket_id`, `status`, `priority`, `assignee_id`, `contact_id`, `breached`, `limit` | Get one ticket by id or list the support queue filtered by status (or active), priority, assignee, contact, breached |
| `freewill_crm_ticket_update` | **money-gated** | `project_id`, `ticket_id` | `status`, `priority`, `assignee_id`, `add_tags` | Change ticket status/priority/assignee/tags; solving a money_gated ticket only requests a Four-Stops approval |
| `freewill_crm_ticket_reply` | — | `project_id`, `ticket_id`, `body_text` | `direction`, `external_id` | Record an agent (outbound) or customer (inbound) reply on the ticket thread; records only, never delivers |
| `freewill_crm_ticket_sla_scan` | — | `project_id` | `window_s`, `limit` | Mark SLA breaches idempotently and return breached and due-soon tickets |
| `freewill_crm_macro_apply` | **money-gated** | `project_id`, `ticket_id`, `macro_id` | — | Render a support macro for a ticket and apply its field changes; returns text and sends nothing |
| `freewill_crm_ticket_csat` | — | `project_id` | `ticket_id`, `score`, `comment`, `summary`, `assignee_id`, `since_s`, `until_s` | Record the single 1..5 CSAT rating on a solved/closed ticket, or summarize CSAT when summary=true |
| `freewill_crm_ticket_feedback` | — | `project_id`, `ticket_id` | `title` | Convert a ticket into a revenue-weighted roadmap feedback item and link it |
| `freewill_crm_ingest_message` | — | `project_id`, `contact_id`, `channel`, `direction`, `body_text` | `external_thread_id`, `external_id` | Ingest inbound or outbound channel message, update 24h thread window, and append timeline |
| `freewill_crm_kb_upsert` | — | `project_id`, `slug`, `title` | `body_md`, `category`, `tags_json`, `status` | Create or update a markdown Help Center article by project_id and slug (draft\|published\|archived) |
| `freewill_crm_kb_search` | — | `project_id` | `query`, `q`, `limit` | Search published Help Center articles for a project with token-scored snippets |
| `freewill_crm_kb_draft_answer` | **money-gated** | `project_id`, `ticket_id` | `queue_decision` | Draft a grounded Help Center answer for a support ticket with Four-Stops billing/refund human gate; never auto-sends |
| `freewill_support_ingest` | **money-gated** | `project_id`, `summary` | `id`, `category`, `severity`, `created_ms`, `money_gated`, `auto_heal_allowed` | Ingest a getzeny.support ticket enforcing Four-Stops billing lock and Work Board tracking |

### 1.4 Marketing & Outbound Webhooks

Creating segments and campaigns, delivery feedback, referrals and the CAPI outbox are HTTP-only today. See [HTTP-only CRM routes](#http-only-crm-routes).

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `freewill_crm_eval_segment` | — | `project_id` | `segment_id`, `stage_filter`, `tag_filter`, `channel_filter`, `min_ltv_cents` | Evaluate a saved or ad-hoc customer segment with parameterized SQL respecting consents and suppressions |
| `freewill_crm_queue_campaign` | **money-gated** | `project_id`, `campaign_id` | `is_cold_outbound` | Queue a campaign send with Four-Stops approval gate for bulk (>1) or cold outbound broadcasts |
| `freewill_crm_queue_content` | **money-gated** | `project_id`, `channel`, `title` | `body`, `scheduled_s` | Queue outbound channel content into pending_approval with Four-Stops gate |
| `freewill_crm_webhook_register` | — | `project_id`, `url` | `event_types`, `secret`, `include_pii` | Register a signed outbound CRM webhook endpoint with SSRF validation and PII-redacted default payloads |
| `freewill_crm_webhook_list` | — | `project_id` | — | List registered CRM webhook endpoints for a project with signing secrets redacted |
| `freewill_crm_webhook_deliveries` | — | `project_id` | `status`, `limit` | List CRM webhook deliveries optionally filtered by status (pending\|retry_wait\|delivered\|dead_letter) |
| `freewill_crm_webhook_replay` | — | `project_id`, `delivery_id` | — | Replay a dead-letter or failed CRM webhook delivery preserving its exact idempotency_key |

### 1.5 Decision evidence

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `freewill_crm_top_feedback` | — | `project_id` | `limit` | Rank customer feature requests by summed voter LTV cents |

## 2. Decisions

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `freewill_propose_decision` | — | `title`, `context` | `project_id`, `app_id`, `format`, `bucket`, `proposer_agent`, `template_id`, `recommended_option_id`, `expected_impact`, `approval_id`, `options` | Propose a structured decision card (CHOICE requires 2-3 options, recommendation, and context) |
| `freewill_decisions_feed` | — | — | `app`, `project_id`, `bucket`, `limit`, `include_suppressed` | Return the ranked For-You founder decision feed with 4-bucket balance, template quality, and Shadow CEO stats |
| `freewill_decide` | **money-gated** | `chosen_option_id` | `decision_id`, `id`, `founder_why`, `approval_token`, `decided_by`, `spawn_task`, `auto_decide` | Decide an open decision, save taste rule, resolve linked Four-Stops approval, and atomically spawn work board task |
| `freewill_vote_decision` | — | `vote` | `decision_id`, `id`, `reason` | Upvote (1) or downvote (-1) a decision question with a reason chip to tune or suppress noisy templates |
| `freewill_skip_decision` | — | — | `decision_id`, `id` | Skip an open decision card (increments skip_count and applies skip decay) |
| `freewill_ask_decision` | — | `title` | `project_id`, `app_id`, `question`, `context`, `bucket`, `proposer_agent` | Create a founder ASK card and automatically spawn a linked research,decision-options task |
| `freewill_decision_lineage` | — | — | `decision_id`, `id` | Return end-to-bottom lineage: decision, options, votes, taste_rule, tasks, commit_receipts, otel_summary, experiments, financial_return_cents |
| `freewill_record_commit_receipt` | — | `sha`, `project_id` | `task_id`, `decision_id`, `agent`, `verified_json`, `latency_ms`, `revenue_delta_cents` | Record a landed clot commit receipt linked to a task and decision with verified proof and revenue delta |

Decision tools take `id` as an alias for `decision_id`. A `CHOICE` card needs 2–3 options plus a recommendation and context. To ground a card in customer evidence, pass ranked items from `freewill_crm_top_feedback` and revenue figures as the card's `context` and `expected_impact`. Nothing creates decisions from CRM data automatically.

## 3. Engine

The engine is the ops layer underneath the CRM. It covers durable loops, the work board, OTel, experiments, Gen 3 escalation and health.

`workflow_trigger` has no money gate of its own. When the target workflow was registered with `money_gated: true`, though, the call needs `approval_token` inside `payload_json`. Each token can be used once, and over MCP the server must have `FREEWILL_APPROVAL_TOKEN` set.

### 3.1 Pulse and durable loops

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `freewill_pulse` | — | — | — | Return the PII-free ops snapshot for 6 of the 8 doctor subsystems (loops, board, OTel, experiments, Gen 3, health); excludes Decisions and CRM |
| `workflow_register` | — | `name` | `project_id`, `trigger_kind`, `cron_interval_ms`, `webhook_path`, `step_spec`, `max_retries`, `money_gated` | Create a durable cron, webhook, or manual workflow |
| `workflow_list` | — | — | `project_id` | List registered workflows optionally filtered by project_id |
| `workflow_trigger` | — | `id` | `idempotency_key`, `payload_json` | Trigger a workflow run with optional idempotency_key |
| `workflow_tick` | — | — | `now_ms` | Execute all due cron workflows and retries unless kill switch is active |
| `workflow_pause` | — | `id`, `paused` | — | Pause or resume a workflow |
| `workflow_kill_switch` | — | `active` | `scope`, `reason` | Engage or disengage global or project execution kill switch |
| `workflow_dlq_replay` | — | `id` | — | Replay an un-replayed dead-letter queue entry |

### 3.2 Work board

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `board_task_create` | — | `title` | `project_id`, `parent_id`, `owner`, `priority`, `tags_csv`, `surface`, `why` | Create a work board task with tags, surface, and priority |
| `board_task_list` | — | — | `project_id`, `status`, `owner`, `tag`, `query`, `limit` | Search and filter work board tasks by project, status, tag, or query |
| `board_task_claim` | — | `id`, `owner` | `ttl_ms` | Atomically claim an open task and acquire its surface collision lock |
| `board_task_done` | — | `id` | `owner`, `proof_sha`, `result`, `unchecked` | Complete a board task with proof SHA and release its surface lock |
| `board_locks_list` | — | — | `project_id` | List active non-expired surface collision locks |

### 3.3 OTel telemetry

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `otel_ingest_jsonl` | — | `jsonl` | `project_id` | Ingest freewill.otel.v1 or standard OTel span, metric, and error JSONL |
| `otel_rollups` | — | `project_id` | `service` | Query p50, p95, p99, and avg span latency rollups per service |
| `otel_errors` | — | `project_id` | `spikes_only` | List fingerprinted error groups ordered by spike alerts and recency |

### 3.4 Experiments and axioms

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `experiment_create` | — | `name`, `surface` | `project_id`, `metric`, `alpha`, `min_per_arm`, `max_visitors`, `control_weight`, `treatment_weight` | Create a sequential A/B experiment with configurable traffic weights |
| `experiment_bucket` | — | `experiment_id` | `project_id`, `surface`, `unit_id`, `user_id`, `control_weight`, `treatment_weight`, `salt` | Deterministically bucket a unit via SHA-256 52-bit hashing |
| `experiment_obs` | — | `experiment_id`, `arm` | `project_id`, `assigned`, `visitors`, `conversions`, `revenue_cents` | Record arm assignments, visitors, conversions, and revenue cents |
| `experiment_evaluate` | — | `id` | `elapsed_days`, `guardrail_breached` | Run SRM check and Beta-Binomial/O'Brien-Fleming sequential stopping |
| `axiom_create` | — | `domain`, `statement` | `project_id`, `expected_lift_usd`, `apps_applicable`, `test_token_cost` | Create a Bayesian product axiom candidate |
| `axiom_evidence` | — | `axiom_id`, `tier` | `evidence_id`, `app_id`, `note` | Record E1-E3, I1-I3, or DISPROOF evidence on a Bayesian axiom |
| `axiom_list` | — | `project_id` | `domain`, `exclude_disproven` | List ranked Bayesian axioms with confidence and playbook status |

### 3.5 Gen 3 governors and Four-Stops approvals

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `gen3_report_finding` | — | `title` | `project_id`, `system_id`, `severity`, `blocks_sales`, `four_stops_action`, `heal_action`, `triaged_noise`, `detail` | Route a finding through Gen 3 ladder with Four-Stops money lock |
| `gen3_meta_review` | — | `finding_id` | `project_id`, `q0_eliminate`, `q1_better_check`, `q2_context_score`, `q3_self_heal`, `q4_propagate` | Record Q0..Q4 Meta-Review answers for a finding |
| `approval_decide` | **money-gated** | `id`, `decision` | `approval_token`, `decided_by` | Approve or reject a Four-Stops request (approval requires token) |
| `approvals_list` | — | `project_id` | `only_pending` | List pending or historical Four-Stops approvals for a project |

### 3.6 Health probes and rollbacks

| Tool | Gate | Required | Optional | What it does |
|---|---|---|---|---|
| `health_probe_register` | — | `name`, `target` | `project_id`, `kind`, `slo_latency_ms`, `fail_threshold`, `money_gated`, `rollback_cmd` | Register an HTTP or process health probe with SLO budget |
| `health_probe_run` | — | `id` | — | Execute a health probe, update hysteresis, and trigger non-money rollback |
| `health_incidents_list` | — | — | `project_id`, `status`, `only_open` | List open or resolved health incidents |

## HTTP-only CRM Routes

These CRM operations have no MCP tool yet. Call them over HTTP. Paths are relative to `/api/crm/`. All `POST /api/crm/*` routes require a valid JSON object body (invalid JSON returns `400` with `error_code: "invalid_json"`).

| Area | Routes |
|---|---|
| Contacts | `POST /contacts/stage`, `POST /contacts/enrich`, `GET /timeline`, `GET /consents/check` |
| Accounts & fields | `GET /accounts/by-contact`, `GET /fields/defs`, `GET /fields` |
| Marketing | `POST /segments`, `POST /campaigns`, `POST /campaigns/approve`, `POST /campaigns/feedback`, `POST /referrals`, `POST /referrals/redeem`, `POST /capi`, `POST /attributions` |
| Feedback | `POST /feedback`, `POST /feedback/vote` |
| Sales | `POST /pipelines` (custom pipelines) |
| Support | `POST /tickets/approve`, `GET /macros`, `POST /macros`, `GET /sla/policies`, `POST /sla/policies` |

Unlinking and unassigning are not in this list because they also work over MCP: pass `unlink: true` to `freewill_crm_account_link` or `unassign: true` to `freewill_crm_owner_assign`. A gated ticket solve can also be approved over MCP with `approval_decide`, then finished with `freewill_crm_ticket_update`. The full route list is in [Architecture](ARCHITECTURE.md#crm-http-routes).
