# freewill Frozen Module Contract

All source modules live in `src/` under `namespace freewill`.
Parallel subagents must use isolated `clot wt open --name <slug>` worktrees and never collide on `src/main.blood` or `src/types.blood`.

## Core Invariants
1. **Four-Stops Money Lock (`money_gated: true`, `auto_heal_allowed: false`):** Payments, refunds, ad budgets, and live prices are strictly non-auto-healable and require explicit human approval tokens.
2. **Gen 3 Escalation Ladder:** `$0` deterministic check -> `$0` verified self-heal (non-money only) -> small AI triage -> strong AI wake with structured context packet + Q0..Q4 Meta-Review.
3. **Storage:** Pure-Blood `bsqlite` (WAL mode, busy timeout) with strict `project_id` tenant isolation.
4. **Zero Secrets:** Never log or commit API keys, tokens, cookies, or PII.
