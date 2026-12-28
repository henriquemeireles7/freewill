# freewill

`v0.1.0` · `Blood 0.0.23` · `BSL 1.1 → AGPLv3` · `single binary` · `MCP + HTTP`

**A headless CRM that agents can use.** freewill is the single system of record for every customer, lead, client, sales conversation, support conversation, payment and feedback item across the getzeny apps. Agents and the founder read and write the same records over MCP or HTTP, so their decisions rest on real customer data.

- **The customer data and the ops data are kept apart.** Customer PII lives only in `crm.db`. The ops database `freewill.db` holds workflows, tasks, telemetry and approvals, and it stays PII-free.
- **Decisions sit on top of the CRM.** Agents bring revenue-weighted evidence from the CRM into a decisions engine with a ranked For-You feed, experiments and Gen 3 governors.
- **An ops engine sits underneath.** It provides durable workflows, a work board, OTel, health probes and the Four-Stops money lock. It is all one native [Blood](https://blood-lang.org) binary with embedded `bsqlite`, and needs no server, broker or CDN.

## The Five CRM Pillars

| Pillar | Available now on `main` | In progress |
|---|---|---|
| **1. Client Records** | Contacts with normalized identities (email, phone, WhatsApp, Instagram, Stripe, Lastlink), lifecycle stages (`lead`, `trial`, `paid`, `at_risk`, `churned`, `advocate`), tags and enrichment. Companies/accounts with contact links and auto-linking by business email domain (free-mail domains are skipped). Owners, typed custom fields, a consent ledger with SHA-256 proof, automatic suppression, a per-contact timeline, and GDPR/LGPD export and forget with audit receipts. | GDPR export of account links, owners, custom fields, deals and tickets ([cl-ea1b](#status-and-roadmap)). Remote MCP scopes for the account, owner and custom-field tools ([cl-7c2e](#status-and-roadmap)). |
| **2. Sales** | Pipelines with ordered stages and win probabilities: a default pipeline per project, or custom ones. Deals with owners, next steps and stage history, and win/loss with a required lost reason. Winning a deal promotes its contact to `paid` when the lifecycle rules allow it. A lead inbox with one-step lead-to-deal conversion, stale-deal tracking, and a weighted forecast by close month and owner with win rate and sales cycle. Idempotent Stripe and Lastlink revenue events that update contact LTV atomically and can be linked to a deal. Account LTV rollups, attribution records, and the account lifecycle (`prospect` / `customer` / `churned`). | Remote MCP scopes for the sales tools ([cl-7c2e](#status-and-roadmap)) |
| **3. Customer Support** | Tickets with status, priority, assignee and tags, SLA timers with breach scans, macros with allow-listed placeholders, CSAT, and ticket-to-feedback. Replies and macros are recorded on the thread but never sent. Solving a billing or refund ticket needs a Four-Stops approval. Two-way inbox threads (email, WhatsApp, IG DM, SMS, in-app) on the contact timeline. `freewill.support.ingest` routes an incoming ticket through Gen 3 onto the work board, and billing tickets there are always Four-Stops locked. | Remote MCP scopes for the support tools ([cl-7c2e](#status-and-roadmap)) |
| **4. Marketing** | Segments that respect consent and suppression. Campaigns that are **Four-Stops gated** when they go to more than one recipient or are cold outbound, with a bounce/complaint spam circuit breaker. Referrals that reject self-referral. A gated content queue. A Meta/Google CAPI outbox, which only queues events as dry runs today. | — |
| **5. Decisions** | `freewill.crm_top_feedback` ranks feature requests by the summed LTV of the people who voted for them. Agents carry that evidence and the revenue records into `freewill.propose_decision`. | — |

Every pillar is exposed as MCP tools, listed in the [MCP reference](docs/MCP-REFERENCE.md), and under `/api/crm/*`, described in [Architecture](docs/ARCHITECTURE.md#crm-http-routes).

## Decisions on Top

- **Decisions Engine:** `propose` → `decide` / `vote` / `skip` / `ask`. It also keeps taste rules, links each decision to a Four-Stops approval, and can create a work board task from a decision. Lineage runs from each decision to its tasks, commit receipts, OTel, experiments and financial return.
- **For-You feed:** decisions ranked across four buckets (`FEATURES`, `QUALITY`, `SPEED_SAFETY`, `APPROVALS`), with template-quality and skip decay.
- **Experiments:** deterministic SHA-256 bucketing, SRM checks and sequential stopping. A Bayesian axiom registry promotes an axiom to `playbook_2apps` once it is proven in two apps.
- **Gen 3 governors:** each issue climbs a fixed ladder. First a `$0` check, then a `$0` verified self-heal (non-money issues only), then a small AI triage, and last a strong AI wake that is followed by a Q0..Q4 meta-review.

## The Engine Underneath

`freewill doctor` reports `"subsystems":8`. Those are the CRM, Decisions, and six engine subsystems:

| Engine subsystem | What it does |
|---|---|
| Durable loops | Cron and webhook workflows, idempotent retries, a dead-letter queue (DLQ) with replay, pause/resume, and a global kill switch |
| Work board | Tasks, sub-task DAGs with cycle checks, tag filters, atomic claim/done with proof SHAs, and surface collision locks |
| OTel | Span, metric and error ingest over JSONL, p50/p95/p99 rollups, error fingerprints and spike alerts |
| A/B experiments | 52-bit SHA-256 bucketing, SRM checks, Beta-Binomial / O'Brien-Fleming stopping |
| Gen 3 escalation | The ladder above, plus the Four-Stops money lock |
| Health | HTTP and process probes, failure hysteresis, SLO incidents, and non-money auto-rollback |

On top of these sit an **MCP server** with 73 tools and the embedded **Mission Control** UI. The MCP server runs over stdio (`freewill mcp`) and over HTTP at `POST /mcp` on `freewill serve`, where scoped bearer tokens limit which tools each caller sees.

## Four-Stops Money Lock

> [!IMPORTANT]
> Money-gated actions carry `money_gated: true` and `auto_heal_allowed: false`. That covers payments, refunds, live prices, payouts, ad spend, bulk or cold campaign sends, content publishing and solving billing or refund tickets. No loop, probe or Gen 3 tier can auto-heal or auto-roll-back them. They wait in `fw_approvals` until a human approves them with a token.

Eight MCP tools are money-gated in code: `freewill.crm_queue_campaign`, `freewill.crm_queue_content`, `freewill.crm_ticket_open`, `freewill.crm_ticket_update`, `freewill.crm_macro_apply`, `freewill.decide`, `approval_decide`, and `freewill.support.ingest`. `tools/list` also flags `freewill.crm_lookup_contact` and `freewill.crm_record_revenue`, because bloodkit's text matcher sees "Stripe" in their descriptions, but neither of them waits for an approval. Approving over MCP requires the server to have `FREEWILL_APPROVAL_TOKEN` set. Remote MCP never accepts approval decisions: those stay with a human over stdio MCP or HTTP. Before free text is written to `freewill.db` (telemetry, tasks, findings, approvals), `sanitize_text` redacts API keys, bearer tokens, JWTs, PEM blocks and email addresses.

## Quickstart

Requires the Blood toolchain `0.0.23` (`blood --version`).

```sh
git clone https://github.com/henriquemeireles7/freewill.git && cd freewill
blood check && blood test && blood build -o build/freewill
./build/freewill doctor          # "ok":true, "crm_sqlite_ok":true, "subsystems":8
FREEWILL_DB=./freewill.db ./build/freewill serve --host 127.0.0.1 --port 8787
```

`crm.db` is created next to `freewill.db` unless you set `FREEWILL_CRM_DB` or `--crm-db`. To create a contact and look it up again:

```sh
curl -s -X POST http://127.0.0.1:8787/api/crm/contacts -H 'Content-Type: application/json' \
  -d '{"project_id":"demo","full_name":"Ada Example","email":"ada@example.com","tags_csv":"beta"}'
curl -s "http://127.0.0.1:8787/api/crm/contacts?project_id=demo&kind=email&value=ada@example.com"
```

To connect an MCP client such as Claude Code, Codex or Gemini over stdio:

```json
{
  "mcpServers": {
    "freewill": {
      "command": "/path/to/build/freewill",
      "args": ["mcp"],
      "env": { "FREEWILL_DB": "/path/to/freewill.db" }
    }
  }
}
```

Hosted assistants that cannot start a local process can call `POST /mcp` on `freewill serve` with a token from `freewill mcp-token create`. Each token carries scopes (`crm:read`, `crm:write`, `ops:read`, `ops:write`) and a project list. See [Connect a Hosted Assistant over HTTP](docs/QUICKSTART.md#connect-a-hosted-assistant-over-http) and the [remote transport reference](docs/MCP-REFERENCE.md#remote-transport-post-mcp). The account, sales and support tools are not mapped to a scope yet, so remote MCP denies them until [cl-7c2e](#status-and-roadmap) lands.

The [Quickstart guide](docs/QUICKSTART.md) also covers OTel ingest, workflows and experiments.

![freewill Mission Control](assets/mission-control-demo.svg)

*Mission Control preview with synthetic demo data. It shows the kill switch, the Four-Stops approvals queue, the engine KPIs and the OTel latency rollups. CRM screens are still [in progress](#status-and-roadmap).*

## Configuration

| Variable / flag | Purpose |
|---|---|
| `FREEWILL_DB` / `--db` | Path to the ops database. The default is `$HOME/.freewill/freewill.db`. |
| `FREEWILL_CRM_DB` / `--crm-db` | Path to the CRM database. The default is `crm.db` beside `freewill.db`, or `<name>.crm.db` when the ops file has another name. |
| `FREEWILL_API_TOKEN` | Bearer token for `/api/*`, `/v1/*`, `/webhooks/*` and every non-`GET` request. `serve` will not bind a non-loopback host unless this is set. |
| `FREEWILL_ALLOWED_HOSTS` | Extra `Host` values that the HTTP guard accepts |
| `FREEWILL_WEBHOOK_SECRET` | When set, `/webhooks/*` requires a valid `X-Freewill-Signature` and `X-Freewill-Timestamp` |
| `FREEWILL_APPROVAL_TOKEN` | Server secret for approval tokens. Approvals over MCP require it. |
| `FREEWILL_MCP_ALLOWED_ORIGINS` | Extra exact `Origin` values that `POST /mcp` accepts (comma-separated). Loopback origins are always accepted. |
| `FREEWILL_MCP_RATE_PER_MIN` | Requests per minute for each remote MCP token. The default is 120. |

## Status and Roadmap

| Item | Status |
|---|---|
| Client Records (contacts, identities, consent, accounts, owners, custom fields, GDPR/LGPD) | On `main` |
| Marketing (segments, gated campaigns, referrals, CAPI dry-run outbox, content queue) | On `main` |
| Decisions engine, For-You feed, experiments, Gen 3, ops engine | On `main` |
| Sales pipeline (leads, deals, stages, win/loss, forecast) | On `main` (cl-d2d3) |
| Support tickets (status, priority, assignee, SLA, macros, CSAT) | On `main` (cl-5d61) |
| Remote MCP over HTTP (`POST /mcp`) with scoped bearer tokens | On `main` (cl-11b2) |
| Remote MCP scopes for the account, sales and support tools (denied remotely until then) | In progress (cl-7c2e) |
| GDPR export of account links, owners, custom fields, deals and tickets | In progress (cl-ea1b) |
| CRM screens in Mission Control | In progress (cl-5dd4) |

[docs/RIVALS.md](docs/RIVALS.md) compares freewill against 16 rivals, including HubSpot, Attio, Pipedrive and Zendesk, and lists the verified gaps behind this roadmap.

## Documentation

- [Quickstart](docs/QUICKSTART.md): build, serve, MCP, OTel, workflows, experiments.
- [Architecture](docs/ARCHITECTURE.md): the `crm.db` / `freewill.db` split, the pillar modules, the decision layer and the engine.
- [MCP Reference](docs/MCP-REFERENCE.md): all 73 MCP tools, grouped CRM first, plus the remote `POST /mcp` transport, with their money gates.
- [Rivals](docs/RIVALS.md): the competitor teardown and the CRM-first roadmap.

## The Blood Stack

| Project | Role | Access / License |
|---|---|---|
| [`clot`](https://github.com/henriquemeireles7/clot) | Sub-100 ms local CI gate, anti-cheat linter, warm worktree pool, merge queue & `clot issue` board | Public OSS · MIT |
| [`bloodkit`](https://github.com/henriquemeireles7/bloodkit) | Shared native runtime & I/O libraries (`http`, `sqlite`, `mcp`, `proc`, `vault`, `otel_sink`, `browser`, `visual`, `resilience`) | Public OSS · MIT |
| [`bloodbot`](https://github.com/henriquemeireles7/bloodbot) | Subscription-native AI Agent OS (Claude, Codex, Gemini, OpenCode) with Mission Control & MCP bridge | Public OSS · MIT |
| [**`freewill`**](https://github.com/henriquemeireles7/freewill) | Headless CRM + decision brain, with durable loops, OTel, A/B and the Four-Stops governor underneath | Public · BSL 1.1 → AGPLv3 |
| [`bloodspine`](https://github.com/henriquemeireles7/bloodspine) | Production Blood app spine (`packages/*`), live deploy pack (`ops/`), and `starter-app` scaffolder | Public OSS · *(confirm license)* |
| [`decisions`](https://github.com/henriquemeireles7/decisions) | Standalone Blood + macOS Decision & Taste cockpit powered by headless `freewill` | Private · Commercial |

## License

Business Source License 1.1 (**BSL 1.1**), converting to **GNU AGPLv3** after 4 years. See [LICENSE](LICENSE).
