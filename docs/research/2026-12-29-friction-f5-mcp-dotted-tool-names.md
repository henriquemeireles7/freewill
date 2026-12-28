# Research: Friction F5 — Mixed dotted MCP tool names and silent serve startup

_Opened 2026-12-29. Phase 1b live-use friction #5 (from `docs/audit/2026-12-28.md`), carded as `cl-eac0` (plus startup log `cl-2583`)._

## Ask

How many MCP tools in `freewill` currently expose dotted `freewill.*` names (which strict MCP clients reject), and does `serve` emit any startup readiness line?

## Principles and goals touched

- `C-04` (prove it like a customer would)
- `G-04` (dotted MCP tool names in `tools/list`: 43 -> 0)

## Hypothesis

Over half of `freewill`'s MCP tools use dotted `freewill.*` names while the rest use bare snake_case names, creating an inconsistent 30.8 KB `tools/list` surface that breaks strict `[A-Za-z0-9_-]` MCP clients.

## Prediction

Counting `add_mcp_tool(` registrations across non-test `src/*.blood` will show 73 total tools with 43 dotted `freewill.*` and 30 bare names, matching the 2026-12-28 audit.

## Method

Run `awk` over non-test `src/*.blood` to count `add_mcp_tool(mut tools, ...)` registrations split by dotted vs bare names, and inspect `run_http_server_with_crm` in `src/http.blood`.

## Evidence

```text
$ awk 'FILENAME !~ /_tests\.blood$/ && /add_mcp_tool\(mut tools,/{total++; if($0 ~ /"freewill\./) dotted++; else bare++} END{printf "total=%d dotted=%d bare=%d\n", total, dotted, bare}' src/*.blood
total=73 dotted=43 bare=30

$ grep -n 'add_mcp_tool(mut tools, "freewill\.' src/*.blood | cut -d: -f1 | sort | uniq -c
      7 src/crm_accounts_api.blood
     11 src/crm_api.blood
      8 src/crm_sales_api.blood
      8 src/crm_support_api.blood
      8 src/decisions_api.blood
      1 src/mcp.blood
```

## Verdict

VERIFIED — Exactly 43 of 73 MCP tools (58.9%) use dotted `freewill.*` names while 30 use bare snake_case (`workflow_register`, `board_claim`, etc.). Additionally, `freewill serve` prints no startup line showing listening address, DB paths, or auth mode (`cl-2583`).

## Decision

Do it — tracked by open P2 card `cl-eac0` (publish dot-free `freewill_*` names in `tools/list`, keep dotted aliases accepted for one release with a parity test) and P4 card `cl-2583` (emit one structured startup line on stderr in `serve`).

## Lesson encoded

Encoded `G-04` in `docs/goals.md` to track dotted MCP tool names down from 43 to 0.
