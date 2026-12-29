<!-- standalone-oss-split: henriquemeireles7/freewill (Apache-2.0) from getzenyOS -->
<div align="center">

<img src="assets/freewill-logo.svg" alt="freewill" width="220">

<p><strong>Single-binary headless decision ledger, For-You ranking, PII-isolated CRM, OTel telemetry, and Four-Stops money locks—over CLI, HTTP, and MCP.</strong></p>

<p>
  <a href="LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-18191b"></a>
  <img alt="Blood 0.0.23" src="https://img.shields.io/badge/Blood-0.0.23-dc1f3a">
  <img alt="Layer 2" src="https://img.shields.io/badge/layer-2%20engine-18191b">
  <img alt="Zero Telemetry" src="https://img.shields.io/badge/telemetry-zero-0f766e">
</p>

<p>
  <a href="#quickstart">Quickstart</a> ·
  <a href="#examples">Examples</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="docs/INTEGRATIONS.md">Integrations</a> ·
  <a href="schemas/doctor.schema.json">Schemas</a> ·
  <a href="#agent-skill">Agent Skill</a> ·
  <a href="#contributing">Contributing</a>
</p>

<img src="assets/demo-animated.svg" alt="freewill animated Decision Stage and Four-Stops demo" width="840">

</div>

> [!NOTE]
> **Status & Trust:** Pre-1.0 (`v0.1.0`) compiled [Blood `0.0.23`](https://blood-lang.org) binary with embedded `bsqlite`, **zero external telemetry**, and zero external CDN or message broker.
> `freewill` is the Layer 2 headless engine underneath `decidy` and [`spine`](https://github.com/henriquemeireles7/spine); run it standalone via CLI, HTTP, or MCP with strict `crm.db` / `freewill.db` PII isolation.

## Quickstart

Build once and run a disposable loopback trial (zero writes to `$HOME`), or execute [`examples/quickstart/quickstart.sh`](examples/quickstart/README.md):

```sh
git clone https://github.com/henriquemeireles7/freewill.git && cd freewill
blood check && blood build -o build/freewill

# 1. Read-only in-memory self-check (zero disk writes)
./build/freewill doctor --json

# 2. Disposable HTTP server + Mission Control UI on loopback
TMP_DIR=$(mktemp -d)
FREEWILL_DB="$TMP_DIR/freewill.db" ./build/freewill serve --host 127.0.0.1 --port 8787 &
FW_PID=$!
curl -fsS http://127.0.0.1:8787/api/pulse
kill "$FW_PID" && rm -rf "$TMP_DIR"
```

## Examples

### 1. Propose & Rank a Decision (`propose_decision` → For-You Feed)

Propose a structured choice with concrete options and read it back ranked across the For-You buckets (`FEATURES`, `QUALITY`, `SPEED_SAFETY`, `APPROVALS`):

```sh
curl -fsS -X POST http://127.0.0.1:8787/api/decisions/propose \
  -H 'Content-Type: application/json' \
  -d '{"project_id":"demo","title":"Ship onboarding checklist","context":"Newcomers want a 60s guide","proposed_by":"agent","options":[{"label":"A","title":"Interactive checklist"},{"label":"B","title":"README only"}],"recommended_option_id":"A"}'

curl -fsS "http://127.0.0.1:8787/api/decisions/feed?project_id=demo"
# => {"ok":true,"items":[{"id":"dec_...","bucket":"FEATURES","title":"Ship onboarding checklist","recommended_option_id":"A","status":"open"}]}
```

### 2. Four-Stops Money Lock (Fail-Closed Approval Gate)

Money-touching actions (bulk/cold sends, content publishing, billing/refund tickets, live prices) carry `money_gated: true` and `auto_heal_allowed: false`—they queue in `fw_approvals` and refuse execution until a human unlocks them:

```sh
# Calling a money-gated tool over stdio MCP opens a Four-Stops approval instead of executing:
printf '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"freewill_crm_queue_campaign","arguments":{"project_id":"demo","name":"Launch blast","channel":"email","cold_outbound":true}}}\n' \
  | FREEWILL_DB="$TMP_DIR/freewill.db" ./build/freewill mcp
# => {"ok":false,"reason":"four_stops_approval_required","approval_id":"apr_..."}

# Human operator approves explicitly (remote POST /mcp never accepts approval decisions):
curl -fsS -X POST http://127.0.0.1:8787/api/approvals/decide \
  -H 'Content-Type: application/json' -H "Authorization: Bearer $FREEWILL_API_TOKEN" \
  -d '{"approval_id":"apr_...","decision":"approved","decided_by":"founder"}'
```

### 3. Read-Only MCP Discovery & Scoped Remote `POST /mcp`

Always inspect `tools/list` read-only first, then issue least-privilege tokens for hosted assistants:

```sh
# Local stdio MCP discovery (read-only, 83 canonical dot-free tools)
printf '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\n' \
  | FREEWILL_DB="$TMP_DIR/freewill.db" ./build/freewill mcp

# Scoped bearer token for hosted assistants over POST /mcp (SHA-256 digest stored only)
FREEWILL_DB="$TMP_DIR/freewill.db" ./build/freewill mcp-token create \
  --label claude --scopes crm:read,ops:read --projects demo --ttl-days 30
```

## Architecture

- **Strict PII boundary (`crm.db` vs `freewill.db`):** Customer PII lives only in `crm.db` (created beside `freewill.db`, override with `FREEWILL_CRM_DB` / `--crm-db`). `freewill.db` holds decisions, durable loops, work board, OTel rollups, experiments, and approvals and stays PII-free (`sanitize_text` redacts API keys, bearer tokens, JWTs, PEM blocks, and email addresses).
- **Zero-dependency single binary:** Built on Layer 0 [`clot.lib`](https://github.com/henriquemeireles7/clot) and Layer 1 [`bloodkit`](https://github.com/henriquemeireles7/bloodkit) with embedded `bsqlite` WAL storage and zero external CDN assets.
- **Dual-transport 83-tool MCP server:** Identical JSON-RPC 2.0 dispatcher over local stdio (`freewill mcp`) and scoped bearer-token HTTP (`POST /mcp`).

![freewill Mission Control](assets/mission-control-demo.svg)

*Mission Control preview with synthetic demo data showing the kill switch, Four-Stops approvals queue, engine KPIs, and OTel latency rollups.*

### Five CRM Pillars (`crm.db`)

| Pillar | Capabilities |
|---|---|
| **1. Client Records** | Normalized identities (email, phone, WhatsApp, Instagram, Stripe, Lastlink), lifecycle stages (`lead` → `advocate`), companies with business-domain auto-linking, typed custom fields, SHA-256 consent ledger, suppression, per-contact timeline, and GDPR/LGPD export + atomic forget with audit receipts |
| **2. Sales** | Ordered pipelines with stage probabilities, deals with owners/stage history/required lost reasons, lead inbox with one-step lead-to-deal conversion, stale-deal tracking, weighted forecast, idempotent Stripe/Lastlink revenue events updating contact & account LTV atomically |
| **3. Customer Support** | Tickets with dual SLA timers and breach scans, allow-listed macros, CSAT, ticket-to-feedback, two-way inbox threads on contact timeline, and `freewill_support_ingest` routing billing tickets through Four-Stops |
| **4. Marketing** | Consent/suppression-aware segments, Four-Stops-gated bulk/cold campaigns with bounce/complaint circuit breaker, self-referral-protected referrals, gated content queue, and dry-run Meta/Google CAPI outbox |
| **5. Decisions** | `freewill_crm_top_feedback` ranks feature requests by summed voter LTV so agents feed verified revenue evidence directly into `freewill_propose_decision` |

### Decisions & Six Ops Subsystems (`freewill.db`)

`freewill doctor --json` verifies `"subsystems":8` (CRM, Decisions, plus six ops engines):

| Subsystem | Scope |
|---|---|
| **Decisions Engine** | `propose` → `decide` / `vote` / `skip` / `ask`, For-You 4-bucket ranking (`FEATURES`, `QUALITY`, `SPEED_SAFETY`, `APPROVALS`), taste rules, and commit-to-revenue lineage |
| **Durable Loops** | Cron & webhook workflows, idempotent retries, dead-letter queue (DLQ) with replay, pause/resume, and global kill switch |
| **Work Board** | Tasks, sub-task DAGs with cycle checks, atomic claim/done with proof SHAs, and surface collision locks |
| **OTel Telemetry** | Span, metric, and error ingest over JSONL, p50/p95/p99 rollups, error fingerprints, and spike alerts |
| **A/B Experiments** | 52-bit SHA-256 bucketing, SRM checks, Beta-Binomial / O'Brien-Fleming stopping, and Bayesian axiom promotion |
| **Gen 3 Escalation** | `$0` check → `$0` verified non-money self-heal → small AI triage → strong AI wake + Q0..Q4 meta-review |
| **Health Probes** | HTTP & process probes, failure hysteresis, SLO incidents, and non-money auto-rollback |

> [!IMPORTANT]
> **Four-Stops Money Lock:** Nine MCP tools are money-gated in code (`money_gated: true`, `auto_heal_allowed: false`): `freewill_crm_queue_campaign`, `freewill_crm_queue_content`, `freewill_crm_ticket_open`, `freewill_crm_ticket_update`, `freewill_crm_macro_apply`, `freewill_crm_kb_draft_answer`, `freewill_decide`, `approval_decide`, and `freewill_support_ingest`. Approvals over stdio MCP require `FREEWILL_APPROVAL_TOKEN`; remote `POST /mcp` never accepts approval decisions. See [`docs/MCP-REFERENCE.md`](docs/MCP-REFERENCE.md).

### Configuration

| Variable / Flag | Purpose |
|---|---|
| `FREEWILL_DB` / `--db` | Path to ops database (default `$HOME/.freewill/freewill.db`) |
| `FREEWILL_CRM_DB` / `--crm-db` | Path to CRM PII database (default `crm.db` beside `freewill.db`) |
| `FREEWILL_API_TOKEN` | Bearer token for `/api/*`, `/v1/*`, `/webhooks/*`, and non-`GET` routes (required off loopback) |
| `FREEWILL_APPROVAL_TOKEN` | Server secret for Four-Stops approval tokens over stdio MCP |
| `FREEWILL_WEBHOOK_SECRET` | Enables `X-Freewill-Signature` / `X-Freewill-Timestamp` HMAC verification |
| `FREEWILL_ALLOWED_HOSTS` | Extra allowed `Host` headers behind a reverse proxy or tunnel |
| `FREEWILL_MCP_ALLOWED_ORIGINS` | Extra exact `Origin` values allowed on `POST /mcp` (loopback always allowed) |
| `FREEWILL_MCP_RATE_PER_MIN` | Per-token rate limit on `POST /mcp` (default `120`) |
| `NO_COLOR` | Non-empty suppresses ANSI color sequences on stdout (https://no-color.org/) |

### Shell Completions

```sh
# Bash, Zsh, or Fish completions generated from the live command table
eval "$(./build/freewill completions bash)"
./build/freewill completions zsh > ~/.zsh/completions/_freewill
./build/freewill completions fish > ~/.config/fish/completions/freewill.fish
```

## Agent Skill

`freewill` ships a dedicated agent skill at [`skills/freewill/SKILL.md`](skills/freewill/SKILL.md), wired from [`AGENTS.md`](AGENTS.md) and [`CLAUDE.md`](CLAUDE.md), plus a ready-to-paste client config at [`examples/quickstart/mcp-client.json`](examples/quickstart/mcp-client.json).

**One-line paste prompt for Claude Code, Codex, Gemini, or Cursor (read-only first):**

> Read `skills/freewill/SKILL.md` and `AGENTS.md`, run `./build/freewill doctor --json` and a read-only stdio MCP `tools/list` against a disposable `mktemp -d` DB before issuing any write tool, and respect the `crm.db` PII wall and Four-Stops money lock.

## Platform & Prerequisites

| Requirement | Supported / Version | Notes |
|---|---|---|
| OS & Arch | Linux (`x86_64`, `aarch64`), macOS (`arm64`) | Single compiled binary; zero Node, Python, Docker, or external DB daemon |
| Blood toolchain | `0.0.23` ([`blood-toolchain.toml`](blood-toolchain.toml)) | Verify with `blood --version` |
| C toolchain | Clang 16+ | Used by Blood native codegen and embedded `bsqlite` |
| Local gate (optional) | [`clot`](https://github.com/henriquemeireles7/clot) | Sub-100 ms anti-cheat lint + secret scan |

## Troubleshooting & FAQ

- **Why does `freewill serve` reject non-loopback binds?** Binding beyond `127.0.0.1` requires `FREEWILL_API_TOKEN` so admin/mutation endpoints fail closed by default.
- **Why did a campaign or billing ticket tool return `four_stops_approval_required`?** That action is money-gated by Four-Stops; approve the returned `approval_id` as a human via Mission Control or `/api/approvals/decide`.
- **Where does customer data live?** Exclusively in `crm.db` (separate from `freewill.db`), so you can inspect, back up, or GDPR-forget customer PII without touching ops telemetry.
- **Why does `POST /mcp` reject `FREEWILL_API_TOKEN`?** `/mcp` only accepts scoped `fwm_` tokens minted by `freewill mcp-token create` so hosted assistants stay confined to explicit scopes and projects.

## Repository Map

| Path | Purpose |
|---|---|
| [`package.blood`](package.blood) | Package manifest pinning Blood `0.0.23`, `clot.lib`, and `bloodkit.*` dependencies |
| `src/` | Native Blood source for CRM, Decisions, Ops subsystems, HTTP server, and 83-tool MCP dispatcher |
| `web/` | Embedded zero-CDN Mission Control UI assets (`index.html`, `app.js`, `crm.js`, CSS) |
| [`examples/`](examples/README.md) | Disposable 60-second quickstart script and MCP client config template |
| [`docs/QUICKSTART.md`](docs/QUICKSTART.md) | Full build, HTTP, stdio MCP, hosted `POST /mcp`, and OTel guide |
| [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md) | Copy-paste setup for `spine`, Claude Code, Codex, Cursor, GitHub Actions, `clot`, and `bloodbot` |
| [`schemas/doctor.schema.json`](schemas/doctor.schema.json) | Draft 2020-12 JSON Schema for `freewill doctor --json` |
| [`schemas/decision.schema.json`](schemas/decision.schema.json) | Draft 2020-12 JSON Schema for `propose_decision` responses & `DecisionRecord` |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | `crm.db` / `freewill.db` split, CRM routes, decision engine, and ops internals |
| [`docs/MCP-REFERENCE.md`](docs/MCP-REFERENCE.md) | Complete 83-tool MCP reference, remote scopes, and Four-Stops annotations |
| [`docs/RIVALS.md`](docs/RIVALS.md) | Competitor teardown and CRM-first roadmap |
| [`skills/freewill/SKILL.md`](skills/freewill/SKILL.md) | Reusable AI agent skill (read-only discovery, Four-Stops, PII boundary) |
| [`scripts/check-layer-wall.sh`](scripts/check-layer-wall.sh) | Mechanical Layer 2 dependency-wall check |
| [`AGENTS.md`](AGENTS.md) / [`CLAUDE.md`](CLAUDE.md) | Agent contract and build/verify commands |

## Blood Ecosystem (`Apache-2.0`)

| Repository | Layer | Role |
|---|---|---|
| [`clot`](https://github.com/henriquemeireles7/clot) | Layer 0 | Sub-100 ms local CI gate, anti-cheat linter, secret scanner, issue board, and merge queue |
| [`bloodkit`](https://github.com/henriquemeireles7/bloodkit) | Layer 1 | 18 hardened native Blood runtime libraries (`http`, `sqlite`, `mcp`, `vault`, `resilience`, `otel_sink`, `proc`, `browser`, `visual`, and more) |
| [`bloodbot`](https://github.com/henriquemeireles7/bloodbot) | Layer 2 | Subscription-native internal agent cockpit, Kanban board, and distributed worker pool |
| [**`freewill`**](https://github.com/henriquemeireles7/freewill) | Layer 2 | Headless decision ledger, For-You ranking, CRM, Four-Stops money locks, and OTel telemetry |
| [`openvein`](https://github.com/henriquemeireles7/openvein) | Layer 2 | Pure-Blood LLM router and minimalist Pi agent loop for commercial apps and local models |
| [`hollyblood`](https://github.com/henriquemeireles7/hollyblood) | Layer 2 | 100% headless video editing, BYO-key AI media generation, and 3D motion graphics engine |
| [`bloodui`](https://github.com/henriquemeireles7/bloodui) | Layer 2 | Headless and styled UI primitives, WCAG 2.2 AA themes, and static Website/Blog/Docs kit |
| [`bloodflows`](https://github.com/henriquemeireles7/bloodflows) | Layer 2 | Headless transactional workflow engine, 30 reusable business blueprints, and SQLite/UI adapters |
| [`bloodserver`](https://github.com/henriquemeireles7/bloodserver) | Layer 2 | Self-hosted fleet control plane: distributed compute balancer, SSH deployer, and storage cleaner |
| [`spine`](https://github.com/henriquemeireles7/spine) | Layer 3 | Opinionated, single-binary full-stack Blood framework composing Layers 0–2 |

## Contributing

Contributions, benchmarks, and bug reports are welcome—read [`CONTRIBUTING.md`](CONTRIBUTING.md), our [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), and [`SECURITY.md`](SECURITY.md) before opening a pull request.

## License

[Apache-2.0](LICENSE)
