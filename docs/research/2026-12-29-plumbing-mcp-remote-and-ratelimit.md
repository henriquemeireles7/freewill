# Research: Replace remote MCP HTTP transport and fixed-window rate limiter with shared packages

_Opened 2026-12-29. Phase 1b judgment item covering audit P6, P7 and upstream gap `bloodkit:cl-4012`._

## Ask

Can `bloodkit.mcp` replace `src/mcp_remote.blood` (459 lines) and can `clot.lib.ratelimit.SlidingWindow` replace `mcp_rate_check` (`src/mcp_remote.blood:298`) today?

## Principles and goals touched

- `C-01` (fix at the lowest layer that owns it)
- `C-08` (use what we have before building)
- `P-04` (Four-Stops money actions stay human-gated and never remote-approvable)
- `G-06` (shared-stack dependency freshness)

## Hypothesis

1. `bloodkit.mcp` provides a Streamable-HTTP `POST /mcp` transport with token-scope auth and tool filtering that replaces `src/mcp_remote.blood`.
2. `clot.lib.ratelimit.SlidingWindow` already exists in our pinned `clot.lib` and can replace `mcp_rate_check`'s fixed 60-second window directly.

## Prediction

If `bloodkit/packages/mcp/src/` contains an HTTP transport module, part 1 is ready to swap; if it contains only stdio JSON-RPC and `money_gate`, part 1 is NOT VERIFIED. For part 2, `SlidingWindow` is expected to exist in `clot.lib` (`ratelimit.blood`), making `cl-a1ad` actionable immediately without an upstream card.

## Method

Inspect `src/mcp_remote.blood`, `bloodkit/packages/mcp/src/`, and `bloodgate/lib/src/ratelimit.blood` on the current workspace.

## Evidence

```text
$ wc -l src/mcp_remote.blood
459 src/mcp_remote.blood

$ grep -n 'mcp_rate_check\|parse_rpc_line_detailed' src/mcp_remote.blood
src/mcp_remote.blood:298:priv fn mcp_rate_check(mut st: McpRemoteState, token_id: str, now: i64) -> i64 {
src/mcp_remote.blood:402:    let rpc = match bloodkit.mcp.parse_rpc_line_detailed(body) {
src/mcp_remote.blood:437:    let retry_s = mcp_rate_check(mut st, auth.token_id, now)

$ ls /home/user/OpenBot/Shared/repos/bloodkit/packages/mcp/src/
cli_args.blood  lib.blood  mcp_tests.blood  money_gate.blood

$ grep -n 'pub struct SlidingWindow\|pub fn SlidingWindow\.' /home/user/OpenBot/Agents/agent-71280693-bc60-42fa-94e3-8ff689566ad4/bloodgate/lib/src/ratelimit.blood
45:pub struct SlidingWindow {
53:pub fn SlidingWindow.new(max_requests: u64, window_ms: u64) -> SlidingWindow {
85:pub fn SlidingWindow.count(w: SlidingWindow, now_ms: u64) -> u64 {
96:pub fn SlidingWindow.check_and_record(mut w: SlidingWindow, now_ms: u64) -> bool {
```

## Verdict

NOT VERIFIED (HTTP transport) / VERIFIED (rate limiter) — overall NOT VERIFIED for full replacement: `bloodkit.mcp` has no HTTP transport (only stdio `lib.blood`, `cli_args.blood`, `money_gate.blood`), whereas `clot.lib.ratelimit.SlidingWindow` is already available to replace `mcp_rate_check`. Note `src/mcp_remote.blood:402` already adopted `bloodkit.mcp.parse_rpc_line_detailed` in `edc4e0d` (`cl-1360`).

## Decision

- Keep remote HTTP transport local until `bloodkit:cl-4012` lands (tracked by `cl-a212`), preserving `P-04` human-only approval refusal.
- Swap `mcp_rate_check` to `clot.lib.ratelimit.SlidingWindow` under open card `cl-a1ad` (no upstream blocker).

## Lesson encoded

none — both tracks are already carded (`cl-a212` blocked on `bloodkit:cl-4012`; `cl-a1ad` ready).
