# Architecture

`freewill` is built as a single native Blood `0.0.23` binary with embedded SQLite (`bsqlite`) and embedded Mission Control web assets. No external broker, database server, or Node/Python runtime is required.

## High-Level Topology

```
                  +--------------------------------------------------+
  Browser UI ---> | HTTP/1.1 Server (std.sys.Poll)                   |
  OTel JSONL ---> |   /            -> Embedded Mission Control UI    |
  Webhooks   ---> |   /api/*       -> 6 Subsystem REST Endpoints     |
                  |   /v1/otel/*   -> Span / Metric / Error Ingest   |
                  +------------------------+-------------------------+
                                           |
  MCP Agent  ---> | Stdio JSON-RPC 2.0     |   CLI (doctor/pulse/tick)
                  +------------------------+-------------------------+
                                           v
                  +--------------------------------------------------+
                  | Six Domain Engines (namespace freewill)          |
                  |  1. loops   2. board   3. otel                   |
                  |  4. experiments/axioms 5. gen3   6. health       |
                  +------------------------+-------------------------+
                                           v
                  +--------------------------------------------------+
                  | Pure-Blood bsqlite Store (WAL + 5000ms timeout)  |
                  +--------------------------------------------------+
```

## Storage & Tenant Isolation

All state lives in a single SQLite file opened with `PRAGMA journal_mode=WAL`, a 5000ms busy timeout, and bounded exponential retry backoff (`STORE_BUSY_TRIES = 40`).

Every multi-tenant table keys rows by `project_id`, validated against `^[a-z0-9][a-z0-9._-]{0,63}$` so cross-tenant queries and lock keys remain strictly isolated.

### Schema Overview (21 Tables)

| Subsystem | Tables | Key Indexes / Mechanics |
|---|---|---|
| **Control & Loops** | `fw_control`, `fw_workflows`, `fw_workflow_runs`, `fw_dead_letters` | Global kill switch (`scope = 'global'`), unique `idempotency_key`, exponential retry scheduling, DLQ replay flag. |
| **Work Board** | `fw_tasks`, `fw_task_deps`, `fw_surface_locks` | Priority + status composite index for `<50ms` queries, DAG cycle validation on insert, TTL-scoped surface collision locks. |
| **OTel Telemetry** | `fw_otel_spans`, `fw_otel_metrics`, `fw_otel_errors` | Service/time indexes for p50/p95/p99 rollups, SHA-256 error fingerprinting, 15-minute spike alert flag. |
| **Experiments & Axioms** | `fw_experiments`, `fw_exp_observations`, `fw_axioms`, `fw_axiom_evidence` | Exact 52-bit SHA-256 bucketing, explicit-assignment SRM checks, sequential stopping state, multi-app Bayesian evidence log. |
| **Gen 3 Governors** | `fw_gen3_findings`, `fw_gen3_ledger`, `fw_gen3_meta_reviews`, `fw_approvals` | Fingerprint deduplication, `$0` heal verification ledger, Q0..Q4 Meta-Review audit rows, human approval token gate. |
| **Health & SLOs** | `fw_health_probes`, `fw_health_incidents`, `fw_rollbacks` | Consecutive failure hysteresis (`fail_threshold`), SLO latency budget, money-gated rollback suppression log. |

## Gen 3 Escalation Ladder

Every operational anomaly moves strictly from cheapest deterministic verification to human-supervised reasoning:

1. **Tier 0 (`l0` — `$0` Check):** Pure deterministic probe, schema check, or telemetry fingerprint evaluation. Zero model tokens consumed.
2. **Tier 0 Heal (`l0_heal` — `$0` Verified Self-Heal):** If a known non-money remediation exists and passes post-action verification, the finding resolves as `healed_at_zero` and logs proof in `fw_gen3_ledger`.
3. **Tier 1 (`small_ai_triage`):** Compact classification and dedup when deterministic healing cannot resolve the anomaly.
4. **Tier 2 (`strong_ai_wake` + Q0..Q4 Meta-Review):** Wakes a high-capability agent with a bounded, redacted `context_packet_json` and records Q0..Q4 meta-review answers (`q0_eliminate`, `q1_better_check`, `q2_context_score`, `q3_self_heal`, `q4_propagate`) so repeat incidents drop back to `$0`.

## Four-Stops Money Lock Invariants

The **Four-Stops** boundary is non-negotiable across workflows, health rollbacks, and Gen 3 escalation:

- **Invariant 1:** Any workflow, probe, or finding touching billing, refunds, payouts, live prices, ad spend limits, or locked security gates carries `money_gated = 1` (or a non-empty `four_stops_action`).
- **Invariant 2:** `auto_heal_allowed` is unconditionally `false` for money-gated items. Health rollback hooks log `status = 'blocked'` and Gen 3 records `tier_used = 'suppressed_four_stops'`.
- **Invariant 3:** Execution resumes only after an operator records an explicit approval token in `fw_approvals` via `POST /api/approvals/decide`.
- **Invariant 4:** `sanitize_text` redacts API keys, bearer tokens, JWTs, PEM blocks, and email addresses prior to persistence.

## Embedded Mission Control Assets

`web/index.html`, `web/styles.css`, and `web/app.js` are embedded directly into `src/web_assets_*.blood` and exposed via `get_web_asset(path)` and `list_web_asset_paths()`. Unit tests verify byte-for-byte parity between `web/` and the compiled Blood raw-string modules so the standalone binary serves an identical, offline-capable UI.
