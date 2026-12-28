# freewill Frozen Module Contract

All source modules live in `src/` under `namespace freewill`.
Every file must stay under 800 lines (`clot.json` `max_file_lines: 800`).
Parallel subagents must use isolated `clot wt open --name <slug>` worktrees and strictly edit ONLY their owned files.

## Module Ownership Map

| Module File(s) | Owner / Wave | Responsibility |
|---|---|---|
| `src/util.blood`, `src/types.blood`, `src/store.blood`, `src/store_tests.blood` | Foundation (Landed first) | Shared time/ID/SHA-256/JSON/redaction utils, core payloads, WAL `bsqlite` store & full schema |
| `src/hook_loops_health.blood`, `src/loops.blood`, `src/loops_tests.blood` | Wave 1: `loops-health` | Durable cron & webhook workflows, idempotent retries, DLQ replay, pause/resume, kill switch |
| `src/health.blood`, `src/health_tests.blood` | Wave 1: `loops-health` | HTTP/process health probes, SLO breach hysteresis, incidents, non-money auto-rollback hooks |
| `src/hook_board.blood`, `src/board.blood`, `src/board_tests.blood` | Wave 1: `work-board` | Tasks, sub-tasks, DAG cycle-checked deps, multi-tags, atomic claim/done, proof SHAs, surface collision locks, `<50ms` search |
| `src/hook_otel_exp_gen3.blood`, `src/otel.blood`, `src/otel_tests.blood` | Wave 1: `otel-exp-gen3` | OTel span/metric/error HTTP + JSONL ingestion, `project_id` isolation, p50/p95/p99 rollups, error grouping & spikes |
| `src/experiments.blood`, `src/experiments_tests.blood` | Wave 1: `otel-exp-gen3` | Deterministic SHA-256 bucketing, explicit-assignment SRM, Beta-Binomial/O'Brien-Fleming sequential stopping, Bayesian Axiom engine |
| `src/gen3.blood`, `src/gen3_tests.blood` | Wave 1: `otel-exp-gen3` | Gen 3 `$0` -> `$0` heal -> small triage -> strong wake + Q0..Q4 Meta-Review + Four-Stops money guardrails |
| `src/hook_ui.blood`, `web/*`, `src/web_assets.blood`, `docs/*`, `README.md` | Wave 1: `ui-docs` | Dark/light WCAG AA Mission Control web dashboard embedded in Blood + OSS Quickstart/Architecture/MCP docs |
| `src/decisions.blood`, `src/decisions_lineage.blood`, `src/decisions_feed.blood`, `src/decisions_api.blood`, `src/decisions_tests.blood` | Wave 3: `decisions-engine` | Decisions, Question Gatekeeper, Unified Four-Stops Approvals, For-You Feed (`<5ms`), Taste Rules, Shadow CEO agreement, Ask, Commit Receipts & End-to-Bottom Lineage (HTTP CORS + MCP) |
| `src/http.blood`, `src/server.blood`, `src/server_tests.blood` | Wave 2: Integration | Non-blocking `std.sys.Poll` HTTP/1.1 API + OTel/Webhook endpoints + embedded Mission Control UI |
| `src/mcp.blood`, `src/mcp_tests.blood`, `src/main.blood` | Wave 2: Integration | Stdio JSON-RPC 2.0 MCP server exposing all 6 subsystems + CLI (`doctor`, `serve`, `mcp`, `tick`, `bench`) |

## Core Invariants
1. **Four-Stops Money Lock (`money_gated: true`, `auto_heal_allowed: false`):** Payments, refunds, ad budgets, live prices, payouts, and locked gate edits are strictly non-auto-healable and require explicit human approval tokens.
2. **Gen 3 Escalation Ladder:** `$0` deterministic check -> `$0` verified self-heal (non-money only) -> small AI triage -> strong AI wake with structured context packet + Q0..Q4 Meta-Review.
3. **Storage:** Pure-Blood `bsqlite` (WAL mode, 5000ms busy timeout) with strict `project_id` tenant isolation.
4. **Zero Secrets:** Never log, store unredacted, or commit API keys, tokens, cookies, or PII.
5. **Decisions Engine & Question Gatekeeper:** `CHOICE` cards require 2-3 options, a matching `recommended_option_id`, and non-empty `context` (else structured `{violation, why, fix}`). `APPROVAL` / Four-Stops items receive `+100.0` P0 urgency, are always `locked_human: true`, can never be `auto_decided` or template-suppressed, and deciding atomically records a `fw_taste_rules` entry + spawns linked `fw_tasks` with `decision_id`.
