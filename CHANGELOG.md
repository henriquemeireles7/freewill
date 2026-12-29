# Changelog

All notable changes to `freewill` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- Standardized repository licensing to `Apache-2.0` across `LICENSE` and documentation.
- Upgraded `README.md` with clear Layer 2 positioning (headless engine underneath `decidy` and `spine`), an above-the-fold 60-second quickstart, and a read-only-first AI Agent / MCP quickstart.
- Removed stale version stamp from `assets/mission-control-demo.svg` and scrubbed personal paths from architecture evaluation docs.

### Added
- Standard open-source community and contributor files (`AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, and `.github/ISSUE_TEMPLATE/`).
- Runnable disposable quickstart script and MCP client config template under `examples/quickstart/`.

## [0.1.0] - 2026-12-27

### Added
- Single-binary Blood `0.0.23` headless CRM + Decisions + Ops engine with embedded `bsqlite` WAL storage and strict `crm.db` / `freewill.db` PII isolation.
- Five CRM pillars: Client Records (GDPR/LGPD export & atomic forget), Sales pipelines & weighted forecast, Customer Support tickets with dual SLA clocks, Marketing segments & Four-Stops gated campaigns, and LTV-ranked Decisions feedback.
- Decisions Engine (`propose`, `decide`, `vote`, `skip`, `ask`, For-You feed, taste rules, commit-receipt lineage, and Four-Stops Ramp drift/self-approval guardrails).
- Six ops subsystems: Durable Loops with kill switch & DLQ, Work Board, OTel JSONL ingest & p50/p95/p99 rollups, SHA-256 A/B experiments & Bayesian axioms, Gen 3 escalation ladder, and Health probes.
- 73-tool MCP server over stdio (`freewill mcp`) and scoped bearer-token HTTP (`POST /mcp`), plus embedded zero-CDN Mission Control UI.
