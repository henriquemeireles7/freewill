# Integrating `freewill`

Copy-paste recipes for wiring `freewill` (decision ledger, For-You ranking, PII-isolated CRM, OTel, and Four-Stops money locks) into [`spine`](https://github.com/henriquemeireles7/spine), Claude Code, Codex, Cursor, GitHub Actions, and sibling Blood repos (`clot`, `bloodbot`).

> **Schemas & Shell Completions:**
> - JSON Schemas: [`schemas/doctor.schema.json`](../schemas/doctor.schema.json) · [`schemas/decision.schema.json`](../schemas/decision.schema.json)
> - Shell Completions: `eval "$(freewill completions bash)"` · `freewill completions zsh` · `freewill completions fish`
> - ANSI-Free Output: set `NO_COLOR=1` in CI or scripts to strip any ANSI escapes.
> - Product docs: `https://freewill.getzeny.app`

---

## 1. `spine` (Layer 3 Full-Stack Framework)

Connect a `spine` app to a local or sidecar `freewill` instance over loopback HTTP or stdio MCP, keeping customer PII in `crm.db` and ops telemetry in `freewill.db`:

```sh
# Start freewill alongside your spine service (loopback)
FREEWILL_DB=./data/freewill.db \
FREEWILL_CRM_DB=./data/crm.db \
FREEWILL_API_TOKEN="$FREEWILL_API_TOKEN" \
  freewill serve --host 127.0.0.1 --port 8787 &

# Emit a structured decision proposal from your spine app or worker
curl -fsS -X POST http://127.0.0.1:8787/api/decisions/propose \
  -H "Authorization: Bearer $FREEWILL_API_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"project_id":"my_app","title":"Add annual billing discount","context":"Checkout exit survey top ask","proposed_by":"spine-worker","options":[{"label":"A","title":"20% annual discount"},{"label":"B","title":"Monthly only"}],"recommended_option_id":"A"}'
```

---

## 2. Claude Code (`CLAUDE.md`, `SKILL.md` & Stdio MCP)

Add `freewill` as a stdio MCP server in `.mcp.json` (read-only discovery first, isolated DB):

```json
{
  "mcpServers": {
    "freewill": {
      "command": "./build/freewill",
      "args": ["mcp"],
      "env": {
        "FREEWILL_DB": "/tmp/freewill-local/freewill.db",
        "NO_COLOR": "1"
      }
    }
  }
}
```

And add this contract to `CLAUDE.md`:

```markdown
## Decision & CRM Engine (`freewill`)
- Read `skills/freewill/SKILL.md` and run `./build/freewill doctor --json` before calling any write tool.
- Respect the Four-Stops money lock: money-gated tools (`freewill_crm_queue_campaign`, `freewill_decide`, `approval_decide`, billing tickets) queue in `fw_approvals` and require explicit human approval.
- Keep customer PII strictly inside `crm.db`; never store emails, phones, or tokens in `freewill.db`.
- Attach `Decision: dec_<id>` trailers to commits spawned from approved decisions.
```

---

## 3. Codex (`AGENTS.md`)

```markdown
## `freewill` Agent Workflow
1. Verify runtime health without touching `$HOME`: `NO_COLOR=1 ./build/freewill doctor --json` (matches `schemas/doctor.schema.json`).
2. Inspect available tools read-only via stdio MCP (`tools/list`) against a disposable `mktemp -d` DB.
3. Validate `propose_decision` responses against `schemas/decision.schema.json`.
4. Never bypass Four-Stops money locks or mint unscoped remote MCP tokens.
```

---

## 4. Cursor (`.cursor/mcp.json` & `.cursor/rules/freewill.mdc`)

`.cursor/mcp.json` (scoped remote `POST /mcp` using a least-privilege `fwm_` token):

```json
{
  "mcpServers": {
    "freewill": {
      "url": "http://127.0.0.1:8787/mcp",
      "headers": {
        "Authorization": "Bearer ${env:FREEWILL_MCP_TOKEN}"
      }
    }
  }
}
```

Mint the token read-only first:

```sh
freewill mcp-token create --label cursor --scopes crm:read,ops:read --projects demo --ttl-days 30
```

---

## 5. GitHub Actions (`.github/workflows/freewill-ci.yml`)

```yaml
name: freewill CI
on:
  push:
    branches: [main]
  pull_request:

jobs:
  verify:
    runs-on: ubuntu-latest
    env:
      NO_COLOR: "1"
    steps:
      - uses: actions/checkout@v4
      - name: Build, check, and test
        run: |
          blood check
          blood test
          blood build -o build/freewill
      - name: Smoke-test doctor & shell completions
        run: |
          ./build/freewill doctor --json
          ./build/freewill completions bash > /dev/null
          ./build/freewill completions zsh > /dev/null
          ./build/freewill completions fish > /dev/null
          sh scripts/check-layer-wall.sh
```

---

## 6. Sibling Blood Repos (`clot` & `bloodbot`)

- **With [`clot`](https://github.com/henriquemeireles7/clot) (Layer 0):**
  `freewill` embeds `clot.lib` (`caps: []`) for redaction/validation and pairs with `clot check . --strict && clot secrets .` to guarantee zero PII or credential leaks before merging.
- **With [`bloodbot`](https://github.com/henriquemeireles7/bloodbot) (Layer 2):**
  `bloodbot` agents propose architectural, taste, and release choices via `freewill_propose_decision`, read ranked priorities from the For-You feed, and carry `Decision: dec_<id>` trailers on every landed commit for commit-to-revenue lineage.
