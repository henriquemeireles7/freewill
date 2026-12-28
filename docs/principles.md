# Design principles (freewill)

Durable rules specific to `freewill` (Layer 2: headless CRM, decision brain, and ops engine). Adds to `/home/user/OpenBot/Shared/getzeny/foundation/principles.md` (`C-01`..`C-10`), never contradicts it.
Checked by `bun /home/user/OpenBot/Shared/getzeny/foundation/foundation.ts principles lint` and `principles check`.
All entries start `proposed`; only the founder promotes a principle to `active` or `retired`.

## P-01 · Customer PII stays in crm.db only
- status: proposed
- severity: high
- when: adding tables, queries, logs, or approvals that touch customer records or ops state
- rule: write customer PII only to `crm.db`; pass only IDs, counts, and sanitized titles into `freewill.db`
- why: keeps ops snapshots, pulses, and telemetry safe to share across agents without leaking customer data
- check: `! grep -En 'CREATE TABLE.*\b(fw_contacts|fw_identities|fw_consents|fw_suppressions|fw_messages|fw_deals|fw_tickets)\b' src/store.blood && ! grep -En 'open_crm_store' src/store.blood src/board.blood src/otel.blood src/loops.blood src/health.blood`
- trap: adding a contact email column to `fw_approvals` or reading `crm.db` inside `/api/pulse`
- source: commits 2b140da, 48fcd9a, docs/ARCHITECTURE.md

## P-02 · Never silently default project_id on CRM writes
- status: proposed
- severity: high
- when: adding or changing a CRM HTTP route or MCP write tool
- rule: require an explicit valid `project_id` on every CRM write; reject missing ones instead of defaulting to `"freewill"`
- why: silent defaults mix separate apps' customer records into one project and break tenant isolation
- check: `! grep -En 'd_str\([^,]+,[[:space:]]*"project_id",[[:space:]]*"freewill"\)' src/crm*_api.blood`
- trap: falling back to `"freewill"` for convenience in a CLI, HTTP route, or MCP helper
- source: audit F3 (docs/audit/2026-12-28.md), card cl-1671, commit 0a8e259

## P-03 · Layer-2 OSS wall stays pure
- status: proposed
- severity: high
- when: adding a dependency, import, or CI step in `freewill`
- rule: never import higher layers (`bloodspine`, `getzeny`, commercial apps, `bloodbot`) or add `.github/workflows/`
- why: `freewill` sits at Layer 2 below `bloodspine` and every app; upward imports create circular deps and leak private namespaces
- check: `sh scripts/check-layer-wall.sh >/dev/null`
- trap: referencing a `getzeny` helper or adding a GitHub Actions workflow instead of a `clot.json` step
- source: commit 0193c41, scripts/check-layer-wall.sh, Shared/AGENTS.md

## P-04 · Four-Stops money actions stay human-gated and never remote-approvable
- status: proposed
- severity: high
- when: adding an approval path, rollback hook, campaign send, ticket solve, or remote MCP tool
- rule: block auto-heal on money-gated items and refuse `approval_decide`/`freewill.decide` and `*_approve` over remote `POST /mcp`
- why: a compromised remote token or automated loop must never authorize refunds, payouts, live prices, or outbound blasts
- check: `grep -q 'tool == "freewill.decide" || tool.ends_with("_decide") || tool.contains("approve")' src/mcp_remote.blood && grep -q 'suppressed_four_stops' src/gen3.blood`
- trap: adding a new CRM approval tool without routing it through `mcp_remote.blood`'s human-only blocklist
- source: commits 70ba3ac, d7d82bd, f6bd699, e966222

## P-05 · Every local shim carries a tracked upstream card
- status: proposed
- severity: medium
- when: keeping a local helper or compatibility fallback while waiting on an upstream shared package
- rule: tag every local shim with `TEMP(<repo>:cl-<id>)` referencing an open card; never ship an uncarded shim
- why: uncarded shims quietly become permanent duplicate plumbing across the fleet
- check: `awk '/TEMP\(/ && !/TEMP\([a-z0-9_-]+:cl-[0-9a-f]{4,}\)/ { print FILENAME ":" FNR ":" $0; bad=1 } END { exit bad+0 }' src/*.blood`
- trap: writing `// TODO remove later` instead of opening the upstream card and tagging `TEMP(repo:cl-xxxx)`
- source: commits edc4e0d (cl-1360), 4d6b80f (cl-e3ca), ADOPT-INFRA-META-PROMPT.md

## P-06 · Storeless CLI commands never create or open a database
- status: proposed
- severity: medium
- when: adding or changing CLI dispatch, `--help`, `--version`, or unknown-command error paths
- rule: resolve help, version, and unknown commands in `cli_preflight` with zero filesystem capabilities before opening SQLite
- why: agents probing `--help` or mistyping a command must get a fast, clean exit without leaving orphan DBs behind
- check: `grep -q 'pub fn cli_preflight(' src/main.blood && ! grep -E 'pub fn cli_preflight.*needs' src/main.blood`
- trap: checking flags after `open_store_retry`, which silently creates `~/.freewill/freewill.db` and adds ~600 ms
- source: commit 4d6b80f (cl-e3ca), commit 3c3ad8a, audit F1 (2026-12-28)

## P-07 · GDPR forget erases project-scoped PII atomically with a count-bound receipt
- status: proposed
- severity: high
- when: adding any contact-linked `crm.db` table or changing GDPR export/forget
- rule: update `crm_gdpr_export` and `crm_gdpr_forget` together, scoped by `project_id`, inside one rollback-safe transaction
- why: partial erasures violate GDPR/LGPD and unscoped deletes corrupt another project's feedback or revenue rows
- check: `grep -q 'ROLLBACK' src/crm_growth.blood && grep -q 'gdpr_counts_proof_input' src/crm_growth.blood && grep -q 'ROLLBACK' src/crm_gdpr_export.blood`
- trap: adding a new CRM table (deals, tickets, revenue) without wiring it into forget, export, and a rollback proof test
- source: commits 1da5b00, 708deee, 48fcd9a (cl-0c08), card cl-b584

## P-08 · Embedded web assets stay byte-identical to web/
- status: proposed
- severity: medium
- when: editing `web/index.html`, `web/styles.css`, `web/app.js`, `web/crm.css`, or `web/crm.js`
- rule: update the matching `src/web_assets_*.blood` file byte-for-byte in the same commit
- why: the single binary serves compiled-in assets; drift between `web/` and `src/web_assets_*.blood` ships stale UI silently
- check: `python3 -c 'import pathlib,re,sys; ok=all((m:=re.search(r"r###\"(.*)\"###",pathlib.Path(s).read_text(),re.S)) and m.group(1)==pathlib.Path(w).read_text() for w,s in [("web/index.html","src/web_assets_html.blood"),("web/styles.css","src/web_assets_css.blood"),("web/app.js","src/web_assets_js.blood"),("web/crm.css","src/web_assets_crm_css.blood"),("web/crm.js","src/web_assets_crm_js.blood")]); sys.exit(0 if ok else 1)'`
- trap: editing `web/app.js` and testing against loose files instead of the compiled binary
- source: commits 65194b7, 0cae434 (cl-7b49)
