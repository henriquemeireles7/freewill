<!-- standalone-oss-split: henriquemeireles7/freewill (Apache-2.0) from getzenyOS -->
# freewill

> **Where to start:** `freewill` is the Layer 2 headless decision ledger, CRM, and telemetry engine underneath **`decidy`** and **`spine`**. Run it standalone over CLI, HTTP, or MCP—all in one native [Blood](https://blood-lang.org) (`0.0.23`) binary with embedded `bsqlite` and zero external broker or CDN.

`v0.1.0` · `Blood 0.0.23` · [`Apache-2.0`](LICENSE) · `single binary` · `MCP + HTTP`

## 60-Second Quickstart

Requires the Blood `0.0.23` toolchain (`blood --version`). Or run the disposable end-to-end script in [`examples/quickstart/`](examples/quickstart/README.md):

```sh
git clone https://github.com/henriquemeireles7/freewill.git && cd freewill
blood check && blood build -o build/freewill

# 1. Verify runtime health in-memory (zero files written)
./build/freewill doctor --json

# 2. Serve Mission Control + HTTP API against a disposable temp DB
TMP_DIR=$(mktemp -d)
FREEWILL_DB="$TMP_DIR/freewill.db" ./build/freewill serve --host 127.0.0.1 --port 8787 &
FW_PID=$!

# 3. Propose and list a sample decision
curl -s -X POST http://127.0.0.1:8787/api/decisions/propose -H 'Content-Type: application/json' \
  -d '{"project_id":"demo","title":"Ship onboarding checklist","context":"Newcomers ask for a 60s guide","proposed_by":"quickstart-agent","options":[{"label":"A","title":"Ship interactive checklist"},{"label":"B","title":"Keep README only"}],"recommended_option_id":"A"}'
curl -s "http://127.0.0.1:8787/api/decisions/feed?project_id=demo"

kill "$FW_PID" && rm -rf "$TMP_DIR"
```

`crm.db` is created beside `freewill.db` unless you set `FREEWILL_CRM_DB` or `--crm-db`. Customer PII stays isolated in `crm.db`; `freewill.db` holds ops, decisions, telemetry, and approvals and stays PII-free.

## AI Agent / MCP Quickstart (Read-Only First)

Connect Claude Code, Codex, Gemini, or Cursor over stdio (see [`examples/quickstart/mcp-client.json`](examples/quickstart/mcp-client.json) and [`AGENTS.md`](AGENTS.md)):

```json
{
  "mcpServers": {
    "freewill": {
      "command": "/path/to/freewill/build/freewill",
      "args": ["mcp"],
      "env": { "FREEWILL_DB": "/tmp/freewill-demo/freewill.db" }
    }
  }
}
```

Start with **read-only discovery** before issuing any write or money-gated tool call:

```sh
printf '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\n' \
  | FREEWILL_DB=/tmp/freewill-demo/freewill.db ./build/freewill mcp
```

Hosted assistants that cannot launch a local process can call `POST /mcp` on `freewill serve` with a scoped bearer token from `freewill mcp-token create` (`crm:read`, `crm:write`, `ops:read`, `ops:write`). See [Connect a Hosted Assistant over HTTP](docs/QUICKSTART.md#connect-a-hosted-assistant-over-http) and the [MCP Reference](docs/MCP-REFERENCE.md#remote-transport-post-mcp).

## Core Architecture

- **PII-isolated storage:** Customer PII lives only in `crm.db`. The ops database `freewill.db` holds decisions, workflows, tasks, telemetry, and approvals and stays PII-free.
- **Decisions on top of CRM:** Agents bring revenue-weighted feedback (`freewill_crm_top_feedback`) into `freewill_propose_decision`, ranked across a For-You feed, A/B experiments, and Gen 3 governors.
- **Zero-dependency ops engine:** Durable loops, work board, OTel rollups, health probes, and the Four-Stops money lock in one compiled binary.

![freewill Mission Control](assets/mission-control-demo.svg)

*Mission Control preview with synthetic demo data showing the kill switch, Four-Stops approvals queue, engine KPIs, and OTel latency rollups.*

## The Five CRM Pillars

| Pillar | Available now on `main` | In progress |
|---|---|---|
| **1. Client Records** | Contacts with normalized identities (email, phone, WhatsApp, Instagram, Stripe, Lastlink), lifecycle stages (`lead`, `trial`, `paid`, `at_risk`, `churned`, `advocate`), tags and enrichment. Companies/accounts with contact links and auto-linking by business email domain (free-mail domains are skipped). Owners, typed custom fields, a consent ledger with SHA-256 proof, automatic suppression, a per-contact timeline, and GDPR/LGPD export (full timeline, deal and ticket custom fields) and forget with audit receipts. | — |
| **2. Sales** | Pipelines with ordered stages and win probabilities: a default pipeline per project, or custom ones. Deals with owners, next steps and stage history, and win/loss with a required lost reason. Winning a deal promotes its contact to `paid` when the lifecycle rules allow it. A lead inbox with one-step lead-to-deal conversion, stale-deal tracking, and a weighted forecast by close month and owner with win rate and sales cycle. Idempotent Stripe and Lastlink revenue events that update contact LTV atomically and can be linked to a deal. Account LTV rollups, attribution records, and the account lifecycle (`prospect` / `customer` / `churned`). | — |
| **3. Customer Support** | Tickets with status, priority, assignee and tags, SLA timers with breach scans, macros with allow-listed placeholders, CSAT, and ticket-to-feedback. Replies and macros are recorded on the thread but never sent. Solving a billing or refund ticket needs a Four-Stops approval. Two-way inbox threads (email, WhatsApp, IG DM, SMS, in-app) on the contact timeline. `freewill.support.ingest` routes an incoming ticket through Gen 3 onto the work board, and billing tickets there are always Four-Stops locked. | — |
| **4. Marketing** | Segments that respect consent and suppression. Campaigns that are **Four-Stops gated** when they go to more than one recipient or are cold outbound, with a bounce/complaint spam circuit breaker. Referrals that reject self-referral. A gated content queue. A Meta/Google CAPI outbox, which only queues events as dry runs today. | — |
| **5. Decisions** | `freewill.crm_top_feedback` ranks feature requests by the summed LTV of the people who voted for them. Agents carry that evidence and the revenue records into `freewill.propose_decision`. | — |

Every pillar is exposed as MCP tools in the [MCP reference](docs/MCP-REFERENCE.md) and under `/api/crm/*` in [Architecture](docs/ARCHITECTURE.md#crm-http-routes).

## Decisions on Top

- **Decisions Engine:** `propose` → `decide` / `vote` / `skip` / `ask`. Keeps taste rules, links each decision to a Four-Stops approval, and can spawn a work board task. Lineage connects each decision to tasks, commit receipts, OTel, experiments, and financial return.
- **For-You feed:** Decisions ranked across four buckets (`FEATURES`, `QUALITY`, `SPEED_SAFETY`, `APPROVALS`), with template-quality and skip decay.
- **Experiments:** Deterministic SHA-256 bucketing, SRM checks, and sequential stopping. A Bayesian axiom registry promotes an axiom to `playbook_2apps` once proven in two apps.
- **Gen 3 governors:** Each issue climbs a fixed ladder: `$0` check → `$0` verified self-heal (non-money only) → small AI triage → strong AI wake followed by Q0..Q4 meta-review.

## The Engine Underneath

`freewill doctor --json` reports `"subsystems":8` (CRM, Decisions, plus six engine subsystems):

| Engine subsystem | What it does |
|---|---|
| Durable loops | Cron and webhook workflows, idempotent retries, dead-letter queue (DLQ) with replay, pause/resume, and a global kill switch |
| Work board | Tasks, sub-task DAGs with cycle checks, tag filters, atomic claim/done with proof SHAs, and surface collision locks |
| OTel | Span, metric and error ingest over JSONL, p50/p95/p99 rollups, error fingerprints and spike alerts |
| A/B experiments | 52-bit SHA-256 bucketing, SRM checks, Beta-Binomial / O'Brien-Fleming stopping |
| Gen 3 escalation | The escalation ladder above, plus the Four-Stops money lock |
| Health | HTTP and process probes, failure hysteresis, SLO incidents, and non-money auto-rollback |

On top sit an **MCP server** (73 tools over stdio `freewill mcp` and HTTP `POST /mcp`) and the embedded **Mission Control** UI.

## Four-Stops Money Lock

> [!IMPORTANT]
> Money-gated actions carry `money_gated: true` and `auto_heal_allowed: false`. That covers payments, refunds, live prices, payouts, ad spend, bulk or cold campaign sends, content publishing, and solving billing or refund tickets. No loop, probe, or Gen 3 tier can auto-heal or auto-roll-back them. They wait in `fw_approvals` until a human approves them with a token.

Eight MCP tools are money-gated in code: `freewill.crm_queue_campaign`, `freewill.crm_queue_content`, `freewill.crm_ticket_open`, `freewill.crm_ticket_update`, `freewill.crm_macro_apply`, `freewill.decide`, `approval_decide`, and `freewill.support.ingest`. Approving over MCP requires `FREEWILL_APPROVAL_TOKEN` to be set. Remote HTTP MCP never accepts approval decisions; those remain human-only over stdio MCP or HTTP. Before free text is written to `freewill.db`, `sanitize_text` redacts API keys, bearer tokens, JWTs, PEM blocks, and email addresses.

## Configuration

| Variable / flag | Purpose |
|---|---|
| `FREEWILL_DB` / `--db` | Path to the ops database (default `$HOME/.freewill/freewill.db`). |
| `FREEWILL_CRM_DB` / `--crm-db` | Path to the CRM database (default `crm.db` beside `freewill.db`, or `<name>.crm.db`). |
| `FREEWILL_API_TOKEN` | Bearer token for `/api/*`, `/v1/*`, `/webhooks/*`, and non-`GET` requests. Required when binding non-loopback hosts. |
| `FREEWILL_ALLOWED_HOSTS` | Extra `Host` values accepted by the HTTP guard. |
| `FREEWILL_WEBHOOK_SECRET` | Enables `X-Freewill-Signature` and `X-Freewill-Timestamp` verification on `/webhooks/*`. |
| `FREEWILL_APPROVAL_TOKEN` | Server secret for approval tokens (required for approvals over stdio MCP). |
| `FREEWILL_MCP_ALLOWED_ORIGINS` | Extra exact `Origin` values accepted by `POST /mcp` (comma-separated; loopback is always accepted). |
| `FREEWILL_MCP_RATE_PER_MIN` | Requests per minute for each remote MCP token (default `120`). |

## Documentation

- [Quickstart](docs/QUICKSTART.md): build, serve, MCP, OTel, workflows, experiments.
- [Architecture](docs/ARCHITECTURE.md): the `crm.db` / `freewill.db` split, pillar modules, decision layer, and engine.
- [MCP Reference](docs/MCP-REFERENCE.md): all 73 MCP tools, remote `POST /mcp` transport, and money gates.
- [Rivals](docs/RIVALS.md): competitor teardown and CRM-first roadmap.
- [Agent Contract](AGENTS.md): contributor/agent invariants, build/test commands, and safety gates.

## The Blood Stack

| Project | Role | License |
|---|---|---|
| [`clot`](https://github.com/henriquemeireles7/clot) | Layer 0 sub-100 ms local CI gate, anti-cheat linter, secret scanner, merge queue & `clot issue` board | Apache-2.0 |
| [`bloodkit`](https://github.com/henriquemeireles7/bloodkit) | Layer 1 shared native runtime & I/O libraries (`http`, `sqlite`, `mcp`, `proc`, `vault`, `otel_sink`, `browser`, `visual`, `resilience`) | Apache-2.0 |
| [**`freewill`**](https://github.com/henriquemeireles7/freewill) | Layer 2 headless CRM + decision brain, durable loops, OTel, A/B experiments & Four-Stops governor | Apache-2.0 |
| `bloodbot` | Layer 2 subscription-native AI agent cockpit, Kanban board & distributed worker pool | Apache-2.0 |
| `spine` | Layer 3 full-stack Blood application framework composing `bloodkit`, `bloodui`, `bloodflows`, and `freewill` | Apache-2.0 |
| `decidy` | Layer 4 decision & taste application powered by `spine` and headless `freewill` | AGPL-3.0 |

## License

[Apache-2.0](LICENSE)
