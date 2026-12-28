# freewill

`v0.1.0` · `Blood 0.0.23` · `BSL 1.1 → AGPLv3` · `Zero-CDN Embedded UI`

**Headless autonomous MCP orchestrator, telemetry collector, experimentation engine, and closed-loop health governor compiled into a single Blood binary.**

`freewill` replaces six fragmented ops tools with one zero-dependency native executable backed by pure-Blood WAL `bsqlite` storage, an embedded dark/light **Mission Control** operator dashboard, and a full stdio **Model Context Protocol (MCP)** server.

## Quickstart (`v0.1.0`)

Requires Blood toolchain `0.0.23` (`blood --version`).

```sh
git clone https://github.com/henriquemeireles7/freewill.git && cd freewill
blood check && blood test && blood build -o build/freewill
./build/freewill doctor --json
FREEWILL_DB=./freewill.db ./build/freewill serve --host 127.0.0.1 --port 8787
# Or attach as a stdio MCP server:
# FREEWILL_DB=./freewill.db ./build/freewill mcp
```

Open `http://127.0.0.1:8787/` for the embedded Mission Control dashboard (zero external CDN requests, dark/light theme toggle, desktop and mobile responsive). Run `./build/freewill ui-assets` to inspect embedded assets.

![freewill Mission Control Operator Dashboard](assets/mission-control-demo.svg)

*Mission Control preview (synthetic demo data): Global Kill Switch, Pending Four-Stops Approvals queue, six subsystem KPIs, and OTel p50/p95/p99 latency rollups served directly from the compiled binary.*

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

> [!IMPORTANT]
> **Engine-Enforced Four-Stops Money Lock (`money_gated: true`, `auto_heal_allowed: false`)**
>
> - **Hard boundary on money:** Payments, refunds, live pricing, payouts, ad spend caps, and locked gate mutations **cannot** be auto-healed or auto-rolled-back by any loop, health probe, or Gen 3 tier.
> - **Explicit human approval:** Every money-gated finding pauses in `fw_approvals` (`status = 'pending'`) until an operator submits an approval token via `POST /api/approvals/decide` or the Mission Control UI.
> - **Automatic redaction:** Credentials, bearer tokens, PEM blocks, and email addresses are stripped before telemetry or audit logs hit SQLite.

## Connect an MCP Client

Wire `freewill mcp` into Claude Code, Codex, Gemini, or any stdio MCP client:

```json
{
  "mcpServers": {
    "freewill": {
      "command": "/path/to/build/freewill",
      "args": ["mcp"],
      "env": {
        "FREEWILL_DB": "/path/to/freewill.db"
      }
    }
  }
}
```

Verify the server from your terminal with a `tools/list` call:

```sh
printf '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\n' \
  | FREEWILL_DB=./freewill.db ./build/freewill mcp
```

## Verify Live Pulse & OTel Ingest

Once `freewill serve` is running on `127.0.0.1:8787`, verify pulse telemetry and OTel JSONL ingestion:

```sh
curl -s http://127.0.0.1:8787/api/pulse
curl -s -X POST http://127.0.0.1:8787/v1/otel/jsonl \
  -H 'Content-Type: application/x-ndjson' \
  --data-binary '{"kind":"span","project_id":"demo","service":"api","name":"GET /items","duration_ms":18.4,"status":"ok"}'
curl -s "http://127.0.0.1:8787/api/otel/rollups?project_id=demo"
```

## Documentation

- [Quickstart Guide](docs/QUICKSTART.md) — build, launch Mission Control, connect MCP clients, ingest OTel JSONL, and run your first loop and experiment.
- [Architecture](docs/ARCHITECTURE.md) — single-binary Blood layout, WAL `bsqlite` schema, Gen 3 escalation ladder, and Four-Stops invariants.
- [MCP Reference](docs/MCP-REFERENCE.md) — complete JSON-RPC 2.0 tool catalog across all 6 subsystems with request/response examples.

## The Blood Stack

Compiled native [Blood](https://blood-lang.org) (`0.0.23`) tools for autonomous engineering—zero Electron, zero Node/Python runtime bloat, embedded `bsqlite`.

| Project | Role | Access / License |
|---|---|---|
| [`clot`](https://github.com/henriquemeireles7/clot) | Sub-100 ms local CI gate, anti-cheat linter, warm worktree pool, merge queue & `clot issue` board | Public OSS · MIT |
| [`bloodkit`](https://github.com/henriquemeireles7/bloodkit) | Shared native runtime & I/O libraries (`http`, `sqlite`, `mcp`, `proc`, `vault`, `otel_sink`, `browser`, `visual`, `resilience`) | Public OSS · MIT |
| [`bloodbot`](https://github.com/henriquemeireles7/bloodbot) | Subscription-native AI Agent OS (Claude, Codex, Gemini, OpenCode) with Mission Control & MCP bridge | Public OSS · MIT |
| [**`freewill`**](https://github.com/henriquemeireles7/freewill) | Headless autonomous MCP orchestrator, OTel collector, sequential A/B engine & Four-Stops governor | Public · BSL 1.1 → AGPLv3 |
| [`bloodspine`](https://github.com/henriquemeireles7/bloodspine) | Production Blood app spine (`packages/*`), live deploy pack (`ops/`), and `starter-app` scaffolder | Public OSS · *(confirm license)* |
| [`decisions`](https://github.com/henriquemeireles7/decisions) | Standalone Blood + macOS Decision & Taste cockpit powered by headless `freewill` | Private · Commercial |

## License

Dual-path Business Source License 1.1 (**BSL 1.1**) converting to **GNU AGPLv3** after 4 years. See [LICENSE](LICENSE) for details.
