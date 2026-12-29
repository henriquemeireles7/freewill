# Agent Contract (`freewill`)

Instructions for coding agents (Claude Code, Codex, Gemini, Cursor, OpenCode) working in this repository. For human contributor guidelines and fork PR workflow, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Build & Verify Commands

Toolchain: Blood version pinned in [`blood-toolchain.toml`](blood-toolchain.toml) + Clang 16+.

```sh
blood check
blood test
blood build -o build/freewill
./build/freewill doctor --json
sh scripts/check-layer-wall.sh
```

## Non-Negotiable Invariants

1. **Strict PII isolation (`crm.db` vs `freewill.db`).** Customer PII belongs only in `crm.db`. Never write unredacted emails, tokens, keys, or customer PII into `freewill.db` (keep `sanitize_text` enforced on ops/telemetry/approvals).
2. **Four-Stops money lock (fail closed).** Money-gated tools must remain `money_gated: true` and `auto_heal_allowed: false`. Never allow self-approval or remote HTTP `POST /mcp` approval bypasses.
3. **Read-only discovery first.** Agents driving `freewill` over CLI or MCP should run `doctor --json`, `tools/list`, or read-only feed/pulse queries before issuing write mutations.
4. **Layer 2 boundary.** Import only Layer 0–2 kits (`clot.lib`, `bloodkit.*`, `bsqlite`); never import `spine`, `bloodbot`, or Layer 4 commercial apps (`decidy`, `eddy`, etc.).
5. **Never weaken checks or leak paths/secrets.** Do not skip tests, relax security assertions, or commit `.env`, `.db`, keys, or workstation-specific home paths. Use `mktemp -d` or `:memory:` in tests and examples.

## Pull Requests & Commits

- Use Conventional Commits (`feat:`, `fix:`, `perf:`, `refactor:`, `docs:`, `test:`, `chore:`).
- Add a focused regression test for every bug fix and verify `./build/freewill doctor --json` reports `"ok":true`.
- Keep HTTP/MCP JSON contracts deterministic and backwards-compatible with [`docs/MCP-REFERENCE.md`](docs/MCP-REFERENCE.md).
