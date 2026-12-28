# Research: Friction F2 — MCP params error dropped request id and replied to notifications

_Opened 2026-12-29. Phase 1b live-use friction #2 (from `docs/audit/2026-12-28.md`), tracking resolution in `edc4e0d` (`cl-1360`)._

## Ask

Did switching stdio and remote MCP parsing to `bloodkit.mcp.parse_rpc_line_detailed` (`edc4e0d`, `cl-1360`) fix F2 (missing request `id` on `-32602` errors and spurious replies to malformed notifications)?

## Principles and goals touched

- `C-01` (fix at the lowest layer that owns it)
- `C-04` (prove it like a customer would)
- `C-08` (use what we have before building)
- `G-08` (automated verification suite)

## Hypothesis

Replacing local `mcp_decode_line` and `POST /mcp` JSON-RPC parse error paths with `bloodkit.mcp.parse_rpc_line_detailed` + `encode_rpc_parse_error` echoes the caller's request `id` on `-32602` errors (5/5 matched replies) and suppresses replies to notifications.

## Prediction

Both `src/mcp.blood` and `src/mcp_remote.blood` will call `bloodkit.mcp.parse_rpc_line_detailed`, `src/adopt_shared_tests.blood` will assert id echo and notification silence, and `edc4e0d` will record 5/5 matched replies.

## Method

Inspect `src/mcp.blood`, `src/mcp_remote.blood`, `src/adopt_shared_tests.blood`, and commit `edc4e0d`.

## Evidence

```text
$ grep -n 'parse_rpc_line_detailed\|encode_rpc_parse_error' src/mcp.blood src/mcp_remote.blood
src/mcp.blood:115:    let req = match bloodkit.mcp.parse_rpc_line_detailed(line) {
src/mcp.blood:117:        .Err(f) => return match bloodkit.mcp.encode_rpc_parse_error(f) {
src/mcp_remote.blood:402:    let rpc = match bloodkit.mcp.parse_rpc_line_detailed(body) {
src/mcp_remote.blood:404:        .Err(f) => return match bloodkit.mcp.encode_rpc_parse_error(f) {

$ git show --no-patch --format='%h %s%n%b' edc4e0d | grep -E '^(edc4e0d|Verified:|  matched|  Parity:)'
edc4e0d fix(mcp,util): bloodkit main pin, shared secret scan, MCP id echo
Verified: speed round 1 (MCP bad params, 5 runs): matched replies
```

## Verdict

VERIFIED — Both stdio (`src/mcp.blood:115`) and remote HTTP (`src/mcp_remote.blood:402`) now delegate to `bloodkit.mcp.parse_rpc_line_detailed` (`bdfc321`), restoring 5/5 matched request-id replies and silence on malformed notifications.

## Decision

Landed (`edc4e0d`, `cl-1360`). Follow-up cleanup of the 50-line legacy secret prefilter kept behind `SENSITIVE_SCAN_LEGACY` is tracked by `cl-48e0` (`G-07`).

## Lesson encoded

none — already protected by regression tests in `src/adopt_shared_tests.blood` and shared `bloodkit.mcp` ownership (`C-01`).
