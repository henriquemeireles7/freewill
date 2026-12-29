## Summary

<!-- Describe what this change does and why. Link any related issue. -->

## Subsystem Scope

- [ ] CRM Pillars (`crm.db` — Contacts, Accounts, Sales, Support, Marketing, GDPR)
- [ ] Decisions Engine & For-You Feed (`freewill.db`)
- [ ] Engine Subsystems (Durable Loops, Work Board, OTel, Experiments, Gen 3, Health)
- [ ] MCP Server (stdio / HTTP `POST /mcp`) or Mission Control UI
- [ ] Docs / examples / repo hygiene only

## Invariant & Verification Checklist

- [ ] `blood check && blood test` passes locally
- [ ] `blood build -o build/freewill && ./build/freewill doctor --json` returns `"ok":true`
- [ ] `sh scripts/check-layer-wall.sh` passes (Layer 2 boundary intact)
- [ ] PII boundary preserved: zero unredacted customer PII written to `freewill.db`
- [ ] Four-Stops money lock preserved: money-gated tools stay `money_gated: true` & `auto_heal_allowed: false`
- [ ] Regression test added and zero secrets, `.db` files, or personal paths committed
