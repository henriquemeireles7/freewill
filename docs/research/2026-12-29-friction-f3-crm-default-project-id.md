# Research: Friction F3 — CRM HTTP and MCP writes silently default missing project_id to "freewill"

_Opened 2026-12-29. Phase 1b live-use friction #3 (from `docs/audit/2026-12-28.md`), carded as `cl-1671`._

## Ask

Do CRM HTTP and MCP write handlers silently route requests with no `project_id` into project `"freewill"` instead of failing closed?

## Principles and goals touched

- `P-02` (never silently default `project_id` on CRM writes)
- `G-02` (CRM HTTP/MCP write paths silently defaulting `project_id` to `"freewill"`: 6 -> 0)

## Hypothesis

CRM API dispatchers in `src/crm*_api.blood` use `d_str(..., "project_id", "freewill")`, causing a write like `POST /api/crm/contacts -d '{"full_name":"x"}'` to succeed with HTTP 200 and silently pollute project `"freewill"`.

## Prediction

Scanning `src/crm*_api.blood` will find 6 `d_str(..., "project_id", "freewill")` sites across `crm_api.blood`, `crm_accounts_api.blood`, `crm_sales_api.blood`, and `crm_support_api.blood`, causing both `P-02` (BROKEN) and `G-02` (MISSED, 6 vs 0) to fail until `cl-1671` lands.

## Method

Grep `src/crm*_api.blood` for `"project_id", "freewill"` defaults at HEAD `4d6b80f` and cross-check the live repro from `docs/audit/2026-12-28.md`.

## Evidence

```text
$ grep -En 'd_str\([^,]+,[[:space:]]*"project_id",[[:space:]]*"freewill"\)' src/crm*_api.blood
src/crm_accounts_api.blood:602:    let proj = d_str(a, "project_id", "freewill")
src/crm_api.blood:48:    d_str(c, "project_id", "freewill")
src/crm_api.blood:344:    let proj = d_str(args, "project_id", "freewill")
src/crm_api.blood:402:    let proj = d_str(args, "project_id", "freewill")
src/crm_sales_api.blood:344:    let proj = d_str(args, "project_id", "freewill")
src/crm_support_api.blood:672:    let proj = d_str(args, "project_id", "freewill")

# Live repro recorded in docs/audit/2026-12-28.md (F3):
# $ curl -X POST :8787/api/crm/contacts -d '{"full_name":"x"}'
# -> 200 OK with {"project_id":"freewill", ...}
```

## Verdict

VERIFIED — All 6 CRM API entry points silently fall back to `"freewill"` when `project_id` is omitted, creating silent cross-tenant data corruption whenever a consumer app forgets `X-Freewill-Project` or `project_id`.

## Decision

Do it — shipped in `cb26ed5` (`cl-1671`, adopt-infra Ship #3): all 45 CRM HTTP POST write endpoints and 24 stdio MCP CRM write tools now require an explicit valid `project_id` (`400 project_required` + hint when omitted), turning `P-02` from BROKEN to HOLDS and `G-02` from 6 to 0.

## Lesson encoded

Encoded `P-02` in `docs/principles.md` and `G-02` in `docs/goals.md` so no future CRM endpoint can reintroduce a `"freewill"` default silently.
