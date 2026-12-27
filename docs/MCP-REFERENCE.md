# MCP Tool Reference

`freewill mcp` runs a newline-delimited JSON-RPC 2.0 Model Context Protocol server over `stdin`/`stdout`. Every tool operates against the configured WAL `bsqlite` database (`FREEWILL_DB`) and enforces `project_id` isolation and Four-Stops money locks.

## Transport Envelope

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"freewill_pulse","arguments":{}}}
```

---

## 0. System & Pulse

### `freewill_pulse`
Returns a consolidated snapshot of all six subsystems (`PulseSummary`).
- **Input:** `{}`
- **Output:**
```json
{
  "ok": true,
  "version": "0.1.0",
  "kill_switch_active": false,
  "workflows_active": 4,
  "dlq_open": 0,
  "board_open": 3,
  "board_in_progress": 1,
  "active_locks": 1,
  "otel_spans": 1420,
  "otel_errors_open": 0,
  "experiments_active": 2,
  "axioms_playbook": 1,
  "gen3_healed_zero": 7,
  "approvals_pending": 0,
  "probes_unhealthy": 0,
  "incidents_open": 0
}
```

---

## 1. Durable Loops

### `workflow_register`
Creates a durable cron or webhook workflow.
- **Input:**
```json
{"project_id":"demo","name":"nightly-rollup","trigger_kind":"cron","cron_interval_ms":60000,"webhook_path":"","step_spec":"rollup:otel","max_retries":3,"money_gated":false}
```
- **Output:** `{"ok":true,"id":"wf_a1b2c3d4"}`

### `workflow_list`
Lists workflows filtered optionally by `project_id`.
- **Input:** `{"project_id":"demo"}`
- **Output:** `{"ok":true,"workflows":[{"id":"wf_a1b2c3d4","name":"nightly-rollup","paused":false,"run_count":2}]}`

### `workflow_trigger`
Enqueues and runs a workflow with an optional `idempotency_key`.
- **Input:** `{"id":"wf_a1b2c3d4","idempotency_key":"manual-001","payload_json":"{}"}`
- **Output:** `{"ok":true,"run_id":"run_01","status":"succeeded"}`

### `workflow_tick`
Executes all due, non-paused cron workflows unless the global kill switch is engaged.
- **Input:** `{"project_id":"demo"}`
- **Output:** `{"ok":true,"triggered":1,"skipped_kill_switch":false}`

### `workflow_pause`
Pauses or resumes a workflow.
- **Input:** `{"id":"wf_a1b2c3d4","paused":true}`
- **Output:** `{"ok":true,"id":"wf_a1b2c3d4","paused":true}`

### `workflow_kill_switch`
Engages or disengages the global execution kill switch.
- **Input:** `{"active":true,"reason":"incident-triage"}`
- **Output:** `{"ok":true,"kill_switch_active":true,"reason":"incident-triage"}`

### `workflow_dlq_replay`
Replays an open dead-letter run by DLQ ID.
- **Input:** `{"id":"dlq_01"}`
- **Output:** `{"ok":true,"dlq_id":"dlq_01","replayed":true}`

---

## 2. Work Board

### `board_task_create`
Creates a task (and optional parent or DAG dependency edges).
- **Input:**
```json
{"project_id":"demo","title":"Index p95 span query","priority":80,"tags_csv":"perf,otel","surface":"src/otel.blood","why":"Keep dashboard under 50ms"}
```
- **Output:** `{"ok":true,"id":"tsk_01"}`

### `board_task_list`
Searches and filters tasks in `<50ms` by `project_id`, `status`, `tag`, or free-text `query`.
- **Input:** `{"project_id":"demo","status":"open","tag":"perf"}`
- **Output:** `{"ok":true,"tasks":[{"id":"tsk_01","title":"Index p95 span query","status":"open","priority":80}]}`

### `board_task_claim`
Atomically claims an open task and acquires its surface collision lock if `surface` is set.
- **Input:** `{"id":"tsk_01","owner":"agent-alpha","ttl_ms":300000}`
- **Output:** `{"ok":true,"id":"tsk_01","status":"in_progress","lock_acquired":true}`

### `board_task_done`
Marks a task `done`, records its `proof_sha` and `result`, and releases any held surface lock.
- **Input:** `{"id":"tsk_01","proof_sha":"a1b2c3d4e5f6","result":"p95 reduced to 11ms"}`
- **Output:** `{"ok":true,"id":"tsk_01","status":"done"}`

### `board_locks_list`
Lists non-expired surface collision locks.
- **Input:** `{"project_id":"demo"}`
- **Output:** `{"ok":true,"locks":[{"surface_key":"demo:src/otel.blood","task_id":"tsk_01","owner":"agent-alpha"}]}`

---

## 3. OTel Telemetry

### `otel_ingest_jsonl`
Ingests newline-delimited span, metric, and error events with automatic secret redaction.
- **Input:**
```json
{"jsonl":"{\"kind\":\"span\",\"project_id\":\"demo\",\"service\":\"api\",\"name\":\"GET /health\",\"duration_ms\":9.2,\"status\":\"ok\"}"}
```
- **Output:** `{"ok":true,"spans":1,"metrics":0,"errors":0}`

### `otel_rollups`
Computes avg, p50, p95, and p99 span latencies per service and operation.
- **Input:** `{"project_id":"demo","service":"api"}`
- **Output:** `{"ok":true,"rollups":[{"service":"api","name":"GET /health","count":42,"avg_ms":10.4,"p50_ms":9.2,"p95_ms":18.7,"p99_ms":24.1}]}`

### `otel_errors`
Lists grouped error fingerprints ordered by spike alert status and recency.
- **Input:** `{"project_id":"demo"}`
- **Output:** `{"ok":true,"errors":[{"service":"api","error_type":"TimeoutError","count":12,"recent_15m":9,"spike_alert":true}]}`

---

## 4. Experiments & Bayesian Axioms

### `experiment_create`
Creates an A/B experiment with configurable traffic weights and sequential stopping bounds.
- **Input:**
```json
{"project_id":"demo","name":"Checkout Copy v2","surface":"checkout","metric":"conversion","control_weight":50,"treatment_weight":50,"min_per_arm":100}
```
- **Output:** `{"ok":true,"id":"exp_01"}`

### `experiment_bucket`
Deterministically buckets a subject using SHA-256 52-bit hashing.
- **Input:** `{"project_id":"demo","experiment_id":"exp_01","surface":"checkout","user_id":"subject-42"}`
- **Output:** `{"ok":true,"arm":"treatment","roll":0.6412}`

### `experiment_evaluate`
Checks Sample Ratio Mismatch (SRM) and runs Beta-Binomial / O'Brien-Fleming sequential stopping.
- **Input:** `{"id":"exp_01"}`
- **Output:** `{"ok":true,"status":"running","srm_detected":false,"decision":"continue"}`

### `axiom_list`
Returns ranked Bayesian axioms with external prior cap (`<= 0.55`), posterior confidence, and `playbook_2apps` promotion state.
- **Input:** `{"project_id":"demo"}`
- **Output:** `{"ok":true,"axioms":[{"id":"ax_01","domain":"checkout","prior":0.55,"confidence":0.84,"proven_apps":2,"status":"playbook_2apps"}]}`

---

## 5. Gen 3 Governors & Four-Stops Approvals

### `gen3_report_finding`
Ingests an operational finding and routes it through `$0` check -> `$0` heal -> small triage -> strong wake, suppressing auto-heal if `four_stops_action` is present.
- **Input:**
```json
{"project_id":"demo","system_id":"billing","title":"Refund webhook retry storm","severity":1,"four_stops_action":"refund"}
```
- **Output:** `{"ok":true,"id":"fnd_01","tier_used":"suppressed_four_stops","approval_id":"apr_01"}`

### `gen3_meta_review`
Records Q0..Q4 Meta-Review answers for a woken finding.
- **Input:** `{"finding_id":"fnd_01","project_id":"demo","q0_eliminate":"dedup webhook key","q1_better_check":"alert at 3 retries","q2_context_score":5,"q3_self_heal":"none (money gated)","q4_propagate":true}`
- **Output:** `{"ok":true,"outcome_state":"meta_reviewed"}`

### `approval_decide`
Approves or rejects a pending Four-Stops money-gated request. Approval requires a non-empty human `approval_token`.
- **Input:** `{"id":"apr_01","decision":"approved","approval_token":"human-review-ticket-104","decided_by":"operator"}`
- **Output:** `{"ok":true,"id":"apr_01","status":"approved"}`

---

## 6. Health Probes & Rollbacks

### `health_probe_register`
Registers an HTTP or process health probe with SLO latency budget and optional non-money rollback command.
- **Input:**
```json
{"project_id":"demo","name":"api-ready","kind":"http","target":"http://127.0.0.1:8080/health","slo_latency_ms":250,"fail_threshold":2,"money_gated":false,"rollback_cmd":"systemctl reload api"}
```
- **Output:** `{"ok":true,"id":"prb_01"}`

### `health_probe_run`
Executes a health probe, updates failure hysteresis, opens incidents on SLO breach, and runs non-money rollback hooks (or blocks rollback if `money_gated` is true).
- **Input:** `{"id":"prb_01"}`
- **Output:** `{"ok":true,"id":"prb_01","status":"healthy","latency_ms":14}`

### `health_incidents_list`
Lists open or resolved health incidents and rollback audit entries.
- **Input:** `{"project_id":"demo","status":"open"}`
- **Output:** `{"ok":true,"incidents":[]}`
