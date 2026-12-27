# freewill

**Headless autonomous MCP orchestrator, telemetry collector, experimentation engine, and closed-loop health governor compiled into a single Blood binary.**

`freewill` replaces six fragmented ops tools with one zero-dependency native executable backed by pure-Blood WAL `bsqlite` storage, an embedded dark/light **Mission Control** operator dashboard, and a full stdio **Model Context Protocol (MCP)** server.

## 6-Subsystem Capability Matrix

| Subsystem | Replaces | Capabilities |
|---|---|---|
| **1. Durable Loops** | n8n / Temporal | SQLite-backed cron and webhook workflows, idempotent retries, dead-letter queue (DLQ) replay, pause/resume, and instant global kill switch. |
| **2. Work Board** | Linear | Tasks, sub-task DAGs with cycle checking, multi-tag filters, atomic claim/done with proof SHAs, surface collision locks, `<50ms` query and pulse latency. |
| **3. OTel Telemetry** | PostHog / Sentry | Span, metric, and error ingestion over HTTP JSONL (`/v1/otel/jsonl`), strict `project_id` tenant isolation, p50/p95/p99 latency rollups, error grouping, and 15-minute spike alerts. |
| **4. Experiments & Axioms** | Statsig | Deterministic SHA-256 52-bit bucketing, Sample Ratio Mismatch (SRM) detection, Beta-Binomial / O'Brien-Fleming sequential stopping, and Bayesian Axiom registry (`<= 0.55` external prior cap, `playbook_2apps` promotion). |
| **5. Gen 3 Governors** | CrewAI / Escalation | `$0` deterministic check -> `$0` verified self-heal (non-money only) -> small AI triage -> strong AI wake with structured context packet + Q0..Q4 Meta-Review. |
| **6. Health & SLOs** | BetterStack | HTTP and process health probes, failure threshold hysteresis, SLO breach incidents, and non-money auto-rollback hooks with full audit ledger. |

## Four-Stops Safety Guarantee

`freewill` enforces a hard **Four-Stops Money Lock** (`money_gated: true`, `auto_heal_allowed: false`) at the engine layer:

- Payments, refunds, live pricing, payouts, ad spend caps, and locked gate mutations **cannot** be auto-healed or auto-rolled-back by any loop, probe, or Gen 3 tier.
- Any money-gated finding pauses in `fw_approvals` (`status = 'pending'`) and requires an explicit human approval token via `POST /api/approvals/decide` or the Mission Control UI.
- Built-in redaction strips credentials, bearer tokens, PEM blocks, and email addresses before persisting telemetry or audit logs.

## Quickstart

### Prerequisites
- Blood toolchain `0.0.23` (`blood --version`)

### Build & Self-Check
```sh
blood check
blood test
blood build -o build/freewill
./build/freewill doctor --json
```

### Run Mission Control Server
```sh
FREEWILL_DB=./freewill.db ./build/freewill serve --addr 127.0.0.1:8787
```
Open `http://127.0.0.1:8787/` in a browser for the embedded Mission Control dashboard (offline-ready, dark and light themes, desktop and mobile responsive).

### Run Stdio MCP Server
```sh
FREEWILL_DB=./freewill.db ./build/freewill mcp
```

### Inspect Embedded UI Assets
```sh
./build/freewill ui-assets
```

## Documentation
- [Quickstart Guide](docs/QUICKSTART.md) — build, launch Mission Control, connect MCP clients, ingest OTel JSONL, and run your first loop and experiment.
- [Architecture](docs/ARCHITECTURE.md) — single-binary Blood layout, WAL `bsqlite` schema, Gen 3 escalation ladder, and Four-Stops invariants.
- [MCP Reference](docs/MCP-REFERENCE.md) — complete JSON-RPC 2.0 tool catalog across all 6 subsystems with request/response examples.

## License

Dual-path Business Source License 1.1 (**BSL 1.1**) converting to **GNU AGPLv3** after 4 years. See [LICENSE](LICENSE) for details.
