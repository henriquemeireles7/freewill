---
name: freewill
description: Use when building, testing, or driving freewill (Layer 2 headless decision ledger, For-You ranking, CRM, durable loops, OTel, A/B experiments, and Four-Stops money locks) over CLI, HTTP, or MCP.
---

# freewill Agent Skill

`freewill` is the Layer 2 headless decision ledger, CRM, and execution-telemetry engine compiled into a single native [Blood](https://blood-lang.org) (`0.0.23`) binary with embedded `bsqlite`.

## When to Use

- Use `freewill` directly over CLI, HTTP (`freewill serve`), stdio MCP (`freewill mcp`), or scoped HTTP MCP (`POST /mcp`) when an agent or service needs durable decisions, LTV-weighted CRM records, work-board locks, OTel rollups, A/B experiments, or Four-Stops money gates.
- Higher-layer apps (`decidy`, `spine`-based apps) compose `freewill` as their headless brain; `freewill` itself never imports Layer 3 (`spine`) or Layer 4 apps.

## Step 1: Read-Only Discovery First (Always)

Before mutating any database or calling write tools, verify the binary and inspect available MCP tools read-only:

```sh
blood check && blood test
blood build -o build/freewill

# 1. In-memory self-check (zero disk writes)
./build/freewill doctor --json

# 2. Read-only MCP tool discovery against a disposable DB
TMP_DIR=$(mktemp -d)
printf '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\n' \
  | FREEWILL_DB="$TMP_DIR/freewill.db" ./build/freewill mcp
rm -rf "$TMP_DIR"
```

Expected `doctor --json` fields: `"ok":true`, `"sqlite_ok":true`, `"four_stops_locked":true`, `"subsystems":8`.

## Step 2: Disposable `serve` + `propose_decision` / `feed`

Always run exploratory tests against a disposable `mktemp -d` directory on loopback (`127.0.0.1`) so `$HOME/.freewill` stays untouched:

```sh
TMP_DIR=$(mktemp -d)
FREEWILL_DB="$TMP_DIR/freewill.db" ./build/freewill serve --host 127.0.0.1 --port 18787 &
FW_PID=$!

curl -fsS -X POST http://127.0.0.1:18787/api/decisions/propose \
  -H 'Content-Type: application/json' \
  -d '{"project_id":"demo","title":"Ship onboarding checklist","context":"Users want a 60s guide","proposed_by":"agent","options":[{"label":"A","title":"Interactive checklist"},{"label":"B","title":"README only"}],"recommended_option_id":"A"}'

curl -fsS "http://127.0.0.1:18787/api/decisions/feed?project_id=demo"

kill "$FW_PID" && rm -rf "$TMP_DIR"
```

## Non-Negotiable Safety Invariants

1. **Four-Stops Money Lock (fail closed):**
   - Nine MCP tools are money-gated in code (`money_gated: true`, `auto_heal_allowed: false`): `freewill_crm_queue_campaign`, `freewill_crm_queue_content`, `freewill_crm_ticket_open`, `freewill_crm_ticket_update`, `freewill_crm_macro_apply`, `freewill_crm_kb_draft_answer`, `freewill_decide`, `approval_decide`, and `freewill_support_ingest`.
   - Money-gated actions queue an approval in `fw_approvals` and return `ok: false` with `four_stops_approval_required` and `approval_id`.
   - No loop, health probe, or Gen 3 tier may auto-heal, auto-approve, or self-approve money actions.
   - Approvals require `FREEWILL_APPROVAL_TOKEN` on stdio MCP or local human HTTP approval; remote `POST /mcp` **never** accepts approval decisions.
2. **Strict `crm.db` vs `freewill.db` PII Boundary:**
   - Customer PII (names, emails, phones, messages, deals, support tickets) lives **only** in `crm.db` (default beside `freewill.db`, override with `FREEWILL_CRM_DB` / `--crm-db`).
   - `freewill.db` stores decisions, workflows, work-board tasks, OTel rollups, experiments, and approvals and must stay PII-free (`sanitize_text` redacts API keys, bearer tokens, JWTs, PEM blocks, and emails).
3. **Scoped Remote MCP (`POST /mcp`):**
   - Create least-privilege tokens via `freewill mcp-token create --label <name> --scopes crm:read --projects <project_id> --ttl-days 30` (scopes: `crm:read`, `crm:write`, `ops:read`, `ops:write`).
   - All canonical tool names in `tools/list` are dot-free (`freewill_*`); every CRM write requires `project_id` matching `^[a-z0-9][a-z0-9._-]{0,63}$`.
4. **Layer 2 Wall:**
   - Run `sh scripts/check-layer-wall.sh` before finishing any code edit.

## Integrations, Schemas & Shell Completions

- Copy-paste setup (`spine`, Claude Code, Codex, Cursor, GitHub Actions, `clot`, `bloodbot`): [`docs/INTEGRATIONS.md`](../../docs/INTEGRATIONS.md)
- Checked-in JSON Schemas: [`schemas/doctor.schema.json`](../../schemas/doctor.schema.json) · [`schemas/decision.schema.json`](../../schemas/decision.schema.json)
- Shell completions & plain output: `freewill completions bash|zsh|fish` and `NO_COLOR=1`
