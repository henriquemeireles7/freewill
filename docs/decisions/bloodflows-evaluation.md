# Architectural & Empirical Evaluation: `bloodflows` Adoption in `freewill`

- **Card:** `freewill:cl-ef6c` (follow-up to `docs/research/2026-12-29-plumbing-bloodflows-state-machines.md` after `bloodflows:cl-3425` landed)
- **Date:** 2026-12-29
- **Evaluated revisions:**
  - `freewill` HEAD `9dd4088` (`bloodkit.*@c21e5bb`, `clot.lib@3f3bc989`)
  - `bloodflows` HEAD `ded58ef` (`cl-3425` headless split landed in `a51553fb6919`; `bloodkit.sqlite@ab6fe7ee`, `clot.lib@3f3bc989`)
  - `bloodkit` HEAD `58a57d88`

---

## 1. Executive Verdict

| Subsystem | Local Surface | Verdict | Primary Reason |
| --- | --- | --- | --- |
| **1. Workflow Runs** (`src/loops.blood`) | `WorkflowRunStatus` (31 LOC), `fw_workflows`, `fw_workflow_runs`, `fw_dead_letters`, `fw_control` | **`KEEP LOCAL`** *(optional future `PARTIAL ADOPT` of `bloodflows.core` `parse_cron` for 5-field cron, or `adapters` only if multi-step stateful workflows are added)* | Single-step fixed-ms/webhook job runner with per-workflow dynamic `max_retries`, sub-minute intervals, global/project kill switch, and HMAC single-use Four-Stops tokens; `bloodflows.adapters` adds 43 migrations & 6 tables without retiring `fw_workflows`/`fw_control`/`fw_dead_letters`, and is blocked on `bloodkit.sqlite` pin alignment + `bloodflows:cl-405b`. |
| **2. Support Ticket Status Machine** (`src/crm_support.blood`) | `TicketStatus` + `can_transition_ticket` (43 LOC), dual SLA clocks & pause/resume (`apply_ticket_status`), cross-DB Four-Stops solve approval (`update_ticket`) | **`KEEP LOCAL`** | `bloodflows.blueprints.support_ticket` has an incompatible 8-state model and static single-clock timeouts; `bloodflows.core` cannot express dual per-priority dynamic SLA clocks, rejects customer emails in metadata (`422 PiiOrSecretDetected`), and dual-writing `workflow_*` tables in `crm.db` bloats `crm_gdpr_forget` (`P-07`) and adds ~238 us/op WAL overhead. |
| **3. Sales Deal Status Machine** (`src/crm_sales.blood`) | `DealStatus` (22 LOC), 1-line `Won <-> Lost` guard (`:544`), tenant-defined `fw_pipeline_stages` (3..20 stages), SQL forecast categories (`src/crm_sales_api.blood`) | **`KEEP LOCAL`** | Zero matching blueprint; tenant-defined runtime pipelines (3..20 arbitrary stages) mismatch statically compiled `WorkflowSpec`s (up to 380 generated transitions per move to replace a 1-line check), and moving state out of `fw_deals` degrades single-pass SQL forecast aggregations and GDPR anonymization (`P-07`). |

**Net recommendation:** Keep all three existing status machines local. Do **not** pull `bloodflows.adapters` into `freewill` for these three surfaces. Revisit `bloodflows.core` (`caps: []`, already pin-compatible today) only if `freewill` adds 5-field UTC cron expressions (`parse_cron`) or multi-step durable workflows/waitpoints (which would also require `bloodflows:cl-405b` and aligned `bloodkit.*` pins).

---

## 2. Layer-Wall & Dependency Verification (L2 -> L2)

### 2.1 Layer-Wall Check (`P-03` & `scripts/check-layer-wall.sh`)
- `scripts/check-layer-wall.sh` blocks only upward/commercial/app-level siblings:
  `FORBIDDEN_DEPS="bloodspine|getzeny|eddy|stucky|yaptocash|scaly|decisions|bloodbot"`.
  `bloodflows` is **not** forbidden; running `sh scripts/check-layer-wall.sh` passes (`layer-wall: OK`).
- `Shared/AGENTS.md` §2 explicitly designates `bloodflows` as a Layer 2 shared OSS kit ("usable by both OSS repos and commercial apps").
- `clot fleet deps --repo bloodflows --json` confirms L2 -> L2 imports produce `layer_violations: []` (e.g., `bloodflows` imports L2 `bloodui.core`/`bloodui.themes` in `packages/ui` with zero violations).
- Acyclicity verified: `grep -rn "freewill" /home/user/OpenBot/Shared/repos/bloodflows/packages/` returns **0 matches**.
- **Layer-wall verdict:** **ALLOWED** (acyclic L2 -> L2 import; zero script or fleet violations).

### 2.2 Headless Verification (`bloodflows:cl-3425`)
- `bloodflows:cl-3425` landed in `a51553fb6919` (`refactor: move bloodui renderers to bloodflows.ui; adapters is headless`).
- `grep -rn "bloodui" /home/user/OpenBot/Shared/repos/bloodflows/packages/adapters/` returns **0 matches**.
- Headless consumers no longer pull `bloodui.core` or `bloodui.themes`.

### 2.3 Capability, Transitive Dependency & Pin Compatibility Matrix

| Package | Caps | Direct Deps | `clot.lib` Pin | `bloodkit.sqlite` Pin | Compatible with `freewill@9dd4088` Today? |
| --- | --- | --- | --- | --- | --- |
| `freewill` | `[.Fs, .Env, .Stdio, .Clock, .Process, .Net, .Random, .Scheduler]` | `bsqlite`, `clot.lib`, `bloodkit.*` (x9) | `3f3bc989` | `c21e5bb1` (10 behind `58a57d88`) | baseline |
| `bloodflows.core` | `[]` (zero I/O) | `clot.lib` | `3f3bc989` | *(none)* | **YES** — exact `clot.lib` match, 0 new caps, 0 new grants |
| `bloodflows.blueprints` | `[]` (zero I/O) | `bloodflows.core` | `3f3bc989` (transitive) | *(none)* | **YES** — exact match, 0 new caps, 0 new grants |
| `bloodflows.adapters` | `[.Fs, .Clock, .Random, .Stdio]` | `bloodflows.core`, `bsqlite`, `bloodkit.sqlite` | `3f3bc989` (transitive) | `ab6fe7ee` (5 ahead of `c21e5bb1`; 5 behind `58a57d88`) | **NO (diamond conflict)** — `blood pkg lock` conflicts on `bloodkit.sqlite` (`c21e5bb1` vs `ab6fe7ee`); also needs 2 grants (`via: ["bloodflows.adapters", "bloodkit.sqlite"]` and `via: ["bloodflows.adapters", "bsqlite"]`) |

### 2.4 Host Connection Ownership Blocker (`bloodflows:cl-405b`)
- Every `freewill` ops and CRM helper borrows `mut db: bsqlite.Database` (`src/loops.blood`, `src/crm_support.blood`, `src/crm_sales.blood`).
- `bloodflows.adapters`'s `SqliteWorkflowStore.from_connection(move db)` (`packages/adapters/src/sqlite_store.blood:19-60`) **takes ownership** of `bsqlite.Database`, and `install_workflow_schema(mut db)` (`packages/adapters/src/attached.blood:7`) is `priv`.
- Attached-transaction helpers (`sqlite_create_in_tx_attached`, `sqlite_transition_in_tx_attached`, `sqlite_hold_in_tx_attached` in `attached.blood:47-84`) require `mut store: SqliteWorkflowStore`, not borrowed `mut db`.
- Upstream already tracks this exact gap in **`bloodflows:cl-405b`** (`in_progress`, `adapters: expose borrowed mut db attached-tx and install_workflow_schema helpers for host apps`, filed `from-findy`). Adopting `bloodflows.adapters` before `cl-405b` lands would require either opening a second WAL connection per DB or mirroring SQL glue locally.

---

## 3. Cross-Cutting Architectural Constraints (`P-01`, `P-04`, `P-07`)

1. **PII Isolation (`P-01`) vs `bloodflows.core` PII Rejection (`packages/core/src/validate.blood:483-539`):**
   - `freewill.db` (ops) must stay PII-free; `crm.db` (CRM) holds customer PII in a separate SQLite file (`src/crm_store.blood:31-46`).
   - `bloodflows.core.assert_safe_note` and `assert_safe_metadata` call `contains_pii_or_secret()`, which hard-rejects (`422 PiiOrSecretDetected`) emails, SSNs, 16-digit cards, tokens, and `password=/secret=/token=` markers.
   - For **`freewill.db` (`src/loops.blood`)**: good defense-in-depth, but note semantic difference — `loops.blood` currently **redacts** secrets in payloads (`"[REDACTED]"`, `src/loops_tests.blood:44-47`) rather than failing `422`.
   - For **`crm.db` (`crm_support`, `crm_sales`)**: customer ticket subjects, replies, deal titles, and lost reasons legitimately contain customer emails or personal details inside `crm.db`. Passing CRM text into `bloodflows` notes/metadata would reject valid CRM operations; `bloodflows` could therefore store **only IDs and state names**, leaving `fw_tickets`/`fw_deals` as the canonical tables (creating dual-write complexity).
2. **GDPR/LGPD Atomic Forget (`P-07`):**
   - `src/crm_gdpr_forget.blood:160-218` atomically erases or anonymizes 18+ tables in `crm.db` with a count-bound receipt.
   - `bloodflows.adapters` installs 6 tables (`workflow_instances`, `workflow_events`, `workflow_idempotency`, `workflow_outbox`, `workflow_incidents`, `workflow_schedules`) across 43 migrations (`packages/adapters/src/lib.blood:10-200`), and `workflow_events` is append-only (only bulk-archivable by terminal age via `archive_closed_events`, not per-contact erasure).
   - Putting CRM tickets/deals into `bloodflows.adapters` inside `crm.db` would require wiring per-contact deletion/scrubbing across `workflow_instances`, `workflow_events`, `workflow_idempotency`, and `workflow_outbox` inside `crm_gdpr_forget` and `crm_gdpr_export`.
3. **Four-Stops Money Lock (`P-04`):**
   - `bloodflows.core` enforces `policy.money_gated && tr.requires_money_approval` via a caller-supplied `req.money_approved: bool` (`packages/core/src/engine.blood:350-359`) and blocks clock steps from bypassing money gates (`engine.blood:210`).
   - `freewill`'s Four-Stops lock is **per-record dynamic + cryptographically token-bound across two DBs**:
     - `src/loops.blood:262-265, 360-369`: auto-flags `money_gated` from workflow name/webhook/step signal and consumes a single-use approval token via `consume_standalone_approval_token_strict` against `fw_approvals`.
     - `src/crm_support.blood:564-565, 689-730`: auto-flags `money_gated` on `billing`/`refund` categories or subject signals; transitioning `-> Solved` without an approved `fw_approvals` row in `ops_db` creates a pending approval in `freewill.db`, links `approval_id` on `fw_tickets` in `crm.db`, and returns `ok: false, reason: "four_stops_approval_required"` until `approve_ticket_solve` validates the token against `ops_db`.
   - `bloodflows`'s boolean `money_approved` flag cannot replace `fw_approvals`, single-use token validation, or `src/mcp_remote.blood`'s human-only blocklist.

---

## 4. Subsystem-by-Subsystem Analysis

### 4.1 Workflow Runs (`src/loops.blood` — 588 LOC) -> **`KEEP LOCAL`**

**Current local implementation:**
- **State machine (`src/loops.blood:84-114`, 31 LOC):** 4-state `WorkflowRunStatus` (`Queued | RetryWait | Succeeded | DeadLetter`) with one transition rule (`Queued|RetryWait -> Succeeded|RetryWait|DeadLetter`; terminal `Succeeded|DeadLetter`).
- **Execution & scheduling (`:138-159, :239-280, :435-504`):** Runtime-registered `fw_workflows` supporting `cron` (arbitrary fixed `cron_interval_ms`, including sub-minute intervals like `5000 ms` in `src/loops_tests.blood:110`), `webhook` (`webhook_path` lookup), and `manual` triggers; inline `step_spec` (`ok:/fail:/noop`); per-workflow `max_retries` (`1..20`); exponential backoff `1000i64 << attempt` (capped at `2^20`); `fw_dead_letters` single-replay DLQ with rollback on trigger failure (`:530-564`); global and per-project `fw_control` kill switch (`:202-233`).
- **Storage (`src/store.blood:250-303`):** 4 lean tables (`fw_control`, `fw_workflows`, `fw_workflow_runs`, `fw_dead_letters`), 4 indexes, `idempotency_key UNIQUE` on `fw_workflow_runs`.

**Empirical comparison with `bloodflows`:**
- **Execution-model mismatch:** `bloodflows` models compile-time `WorkflowSpec` multi-step entity lifecycles (roles, actors, optimistic `rev` CAS, outbox delivery). `loops.blood` is an n8n/Temporal-style job runner for runtime-registered single-step cron/webhook loops.
- **Cron resolution mismatch:** `bloodflows.core.parse_cron` (`packages/core/src/schedule.blood:1-200`) supports 5-field UTC cron at **minute resolution (`60_000 ms` minimum)**, not sub-minute `cron_interval_ms`.
- **Missing local primitives:** `bloodflows` has no global/project kill switch (`fw_control`) and fixes `policy.max_retries` per compiled `WorkflowSpec` rather than per registered workflow (`1..20`).
- **Schema & latency cost:** Adopting `bloodflows.adapters` for `fw_workflow_runs` would add **43 migrations**, **6 tables + 3 views + 2 triggers**, JSON map codecs on every read/write, and `~238.1 us/op` WAL transaction overhead (`bloodflows/docs/benchmarks.md:54`) — while still keeping `fw_workflows`, `fw_control`, `fw_dead_letters`, `execute_workflow_step`, and Four-Stops token consumption locally to replace **31 LOC** of enum transitions.
- **Migration ROI:** **Strongly negative today.**
- **Re-evaluation trigger (positive-ROI seam):**
  1. If `freewill` adds standard **5-field UTC `cron_expr`** support to `fw_workflows`, import `bloodflows.core` (`caps: []`, zero pin conflict today) and call `bloodflows.core.parse_cron` + `next_fire_after` instead of hand-rolling a cron parser.
  2. If `freewill` expands `fw_workflows` into **multi-step stateful workflows with human approvals, waitpoints, or durable outbox delivery**, adopt `bloodflows.core` + `bloodflows.adapters` once `bloodflows:cl-405b` lands and `bloodkit.*` pins align.

### 4.2 Support Ticket Status Machine (`src/crm_support.blood` — 730 LOC) -> **`KEEP LOCAL`**

**Current local implementation:**
- **State machine (`src/crm_support.blood:8-50`, 43 LOC):** 6-state `TicketStatus` (`New | Open | Pending | OnHold | Solved | Closed`) with explicit `can_transition_ticket` (`:40-50`): self-transitions allowed; `New` cannot jump directly to `Closed`; `Open <-> Pending <-> OnHold -> Solved`; `Solved -> Open | Closed` (inbound reply auto-reopens `solved`/`pending` in `src/crm_support_api.blood:334-335`); `Closed` is terminal.
- **Dual SLA clocks & pause/resume (`:86-97, :432-463`):** Per-project, per-priority policies (`fw_sla_policies`: `low|normal|high|urgent`) drive two separate deadlines (`first_response_due_s`, `resolution_due_s`). Entering `pending` or `on_hold` sets `paused_since_s`; leaving shifts `resolution_due_s += max(0, now_s - paused_since_s)` without touching `first_response_due_s`. Changing priority recomputes both deadlines while preserving accumulated `paused_s`.
- **Indexed queue & thread uniqueness (`:202-260`):** `idx_crm_tickets_thread_active` enforces one active (`status != 'closed'`) ticket per thread in SQLite; `idx_crm_tickets_queue` and `idx_crm_tickets_status_sla_{fr,res}` serve queue listing and SLA breach scans directly in SQL.
- **Cross-DB Four-Stops solve lock (`:689-730`):** Writes pending approval to `ops_db` (`freewill.db`), stores `approval_id` on `fw_tickets` (`crm.db`), and completes the transition only after `decide_approval` verifies the token.

**Empirical comparison with `bloodflows`:**
- **Blueprint mismatch (`packages/blueprints/src/content.blood:224-265`):** `bloodflows.blueprints.support_ticket` defines 8 different states (`opened, triaged, waiting_on_team, waiting_on_customer, escalated, resolved, reopened, closed`), hardcoded static deadlines (`24h escalate`, `7d auto_close`, `3d close`), `money_gated: false`, and no `on_hold` or per-priority SLA table. Using it would break `freewill`'s HTTP/MCP/UI ticket contract (`new|open|pending|on_hold|solved|closed`).
- **Engine timer & hold mismatch:** `bloodflows.core` has a single `due_at: Option<i64>` with static compiled `WorkflowDeadlineSpec.after_ms` (`packages/core/src/lib.blood:259`), so it cannot represent two dynamic per-priority SLA timers that recompute on priority change. Its `HoldRequest` (`engine.blood:539-578`) is restricted to billing/admin roles and freezes the current state in place rather than transitioning into `pending`/`on_hold`.
- **Pure-core overhead:** Even using `bloodflows.core` without `adapters` would replace an 11-line exhaustively type-checked `match` (`can_transition_ticket`) with ~120+ LOC of `WorkflowSpec` definition, compilation, and per-request synthetic `WorkflowInstance` / `TransitionRequest` construction.
- **Dual-write & GDPR cost:** Using `bloodflows.adapters` alongside `fw_tickets` duplicates state across two tables in `crm.db`, adds `~238 us/op` WAL overhead, risks drift with `idx_crm_tickets_thread_active`, and expands `crm_gdpr_forget` (`P-07`) across 4 extra workflow tables.
- **Migration ROI:** **Strongly negative.**

### 4.3 Sales Deal Status Machine (`src/crm_sales.blood` — 793 LOC) -> **`KEEP LOCAL`**

**Current local implementation:**
- **Coarse status + transition invariant (`src/crm_sales.blood:13-34, :542-546`):** 3-state `DealStatus` (`Open | Won | Lost`, 22 LOC) with a single transition guard: `if from_st != .Open && to_st != .Open { fail 409 }` (closed deals must be reopened to an `open` stage before changing outcome) plus mandatory non-empty `lost_reason` on `.Lost`.
- **Dynamic tenant pipelines (`:120-185, :264-355, :505-573`):** Projects define arbitrary custom pipelines of 3..20 stages in `fw_pipeline_stages` (`key`, `name`, `position`, `win_probability_pct`, `kind: open|won|lost`; validated for `>= 1 open`, `== 1 won`, `>= 1 lost`). Stage moves run inside one `BEGIN IMMEDIATE` transaction with optimistic CAS (`WHERE project_id = ?7 AND id = ?8 AND stage_key = ?9`, `:516`), append `fw_deal_stage_history`, promote `fw_contacts.lifecycle_stage -> 'paid'` on win, and enqueue `deal.won` webhooks.
- **SQL forecast categories (`src/crm_sales_api.blood:9-192`):** Computes `closed_won`, `commit (>=75%)`, `best_case (40..74%)`, `pipeline (1..39%)`, and `omitted (<=0% or lost)` across owners and close months in two indexed SQL aggregate queries over `fw_deals` + `fw_revenue_events` (500-deal benchmark in `src/crm_scoring_tests.blood:364`).
- **GDPR anonymization (`src/crm_sales.blood:780-793`):** Scrubs `title`, `next_step`, `lost_reason`, and `contact_id` while keeping won deal amounts and stage history intact for historical forecast accuracy.

**Empirical comparison with `bloodflows`:**
- **No matching blueprint:** None of the 30 `bloodflows.blueprints` models a CRM deal pipeline (`negotiation` in `delivery.blood:465-545` is a 2-party offer/counter-offer workflow with `proposed/counter_offered/final_offer/agreed/withdrawn/expired` and `allow_self_approval: false`).
- **Static spec vs dynamic tenant stages:** `bloodflows.core.compile_workflow(spec)` compiles a fixed state graph. Modeling arbitrary DB-defined 3..20 stage tenant pipelines in `bloodflows` would require dynamically synthesizing a complete-graph `WorkflowSpec` (up to `20 * 19 = 380` transitions) and recompiling on every deal move — purely to enforce a 1-line `from_st != .Open && to_st != .Open` check.
- **SQL forecast & GDPR cost:** Storing deal state in `bloodflows.adapters` (`workflow_instances`) either breaks direct SQL forecast aggregation over `fw_deals` or forces dual-writes plus extra GDPR scrub logic in `crm_gdpr_forget` (`P-07`).
- **Migration ROI:** **Strongly negative.**

---

## 5. Action Plan & Follow-Up Tracking

1. **No adoption edits to `src/`** for `src/loops.blood`, `src/crm_support.blood`, or `src/crm_sales.blood`. All three stay local and require zero `TEMP(...)` shims (`P-05`, `G-07` unaffected).
2. **Existing upstream & fleet trackers (no duplicate cards filed):**
   - `bloodflows:cl-405b` (`in_progress`) already tracks borrowed `mut db` attached-tx helpers and `pub install_workflow_schema` for host apps.
   - `freewill` Goal `G-06` (`docs/goals.md`) already tracks bringing `bloodkit.*` pins (`c21e5bb` -> `58a57d88`) to 0 commits behind upstream.
3. **Future adoption gate (when `bloodflows` DOES become positive ROI in `freewill`):**
   - **Zero-blocker today:** Any new 5-field UTC cron expression parsing in `freewill` MUST import `bloodflows.core` (`caps: []`) and reuse `parse_cron` / `next_fire_after`.
   - **Post-`bloodflows:cl-405b` + aligned `bloodkit.*` pin:** Any new multi-step stateful workflow in `freewill` (e.g., multi-step CRM playbooks/automations, approval chains with waitpoints, or durable outbox orchestrations) MUST be built on `bloodflows.core` + `bloodflows.adapters` rather than extending `src/loops.blood`'s single-step runner.
