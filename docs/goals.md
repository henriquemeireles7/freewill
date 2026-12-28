# Project goals (freewill)

How we know `freewill` (Layer 2: headless CRM, decision brain, and ops engine) is doing its job for customers and agents.
Checked by `bun /home/user/OpenBot/Shared/getzeny/foundation/foundation.ts goals lint` and measured by `goals measure`.
Every measure runs fast (<2 s) from any clean worktree and prints a number on its last line (0 `UNKNOWN`, per `C-03`).
All rows are initial proposals for founder confirmation; never lower a target to turn a goal green (`C-02`).

north-star: G-01

| id | subsystem | goal | measure | unit | better | target |
|---|---|---|---|---|---|---|
| G-01 | whole repo | Static, secret, and layer-wall gate findings | `sh -c 'c=$(clot check . --strict --json \| jq -e ".findings\|length") && s=$(clot secrets --json \| jq -e ".findings\|length") && if sh scripts/check-layer-wall.sh >/dev/null 2>&1; then w=0; else w=1; fi && echo $((c + s + w))'` | findings | down | 0 |
| G-02 | crm tenant isolation | CRM HTTP/MCP write paths silently defaulting project_id to freewill | `awk '/d_str\([^,]+,[[:space:]]*"project_id",[[:space:]]*"freewill"\)/{c++} END{print c+0}' src/crm*_api.blood` | sites | down | 0 |
| G-03 | crm & ops storage | Non-test exec("COMMIT") sites without rollback-on-commit-failure guard | `awk 'FILENAME !~ /_tests\.blood$/ && /exec\("COMMIT"\)\?/{c++} END{print c+0}' src/*.blood` | sites | down | 0 |
| G-04 | mcp agent surface | Dotted MCP tool names (freewill.*) in tools/list | `awk 'FILENAME !~ /_tests\.blood$/ && /add_mcp_tool\(mut tools, "freewill\./{c++} END{print c+0}' src/*.blood` | tools | down | 0 |
| G-05 | mission control ui | Gzipped total payload of embedded Mission Control assets | `cat web/index.html web/styles.css web/app.js web/crm.css web/crm.js \| gzip -6 -c \| wc -c` | bytes | down | 40000 |
| G-06 | shared stack deps | Shared-stack dependency commits behind upstream main | `out=$(clot fleet deps --repo freewill --max-behind 0 --json); printf '%s' "$out" \| jq -e '[.pins[].commits_behind] \| add // 0'` | commits | down | 0 |
| G-07 | cli & shared adoption | Local compatibility shims (TEMP) awaiting upstream shared packages | `awk '/TEMP\(/{c++} END{print c+0}' src/*.blood` | shims | down | 0 |
| G-08 | verification suite | Automated test cases guarding CRM, GDPR, MCP, HTTP, and ops | `awk '/^test /{c++} END{print c+0}' src/*_tests.blood` | tests | up | 160 |

## Baselines and target rationale (measured on main 4d6b80f, 2026-12-29)

- **G-01 (baseline 0, target 0):** Zero secrets, zero `clot check --strict` errors, zero layer-wall violations; north star for safe shipping.
- **G-02 (baseline 6, target 0):** Six CRM API helpers silently default missing `project_id` to `"freewill"` (audit F3, card `cl-1671`). Target 0 prevents cross-tenant writes.
- **G-03 (baseline 21, target 0):** Twenty-one non-test `exec("COMMIT")?` sites can leave the shared SQLite connection in an open transaction on commit failure (`cl-8934`, `cl-d034`).
- **G-04 (baseline 43, target 0):** 43 of 73 MCP tools use dotted `freewill.*` names that strict MCP clients reject (audit F5, card `cl-eac0`).
- **G-05 (baseline 35980 B, target <=40000 B):** Core UI (`index+styles+app`) is 19,471 B gzipped and full UI with lazy-loaded CRM assets is 35,980 B gzipped (`cl-7b49`); cap at 40 KB prevents UI bloat.
- **G-06 (baseline 27 commits, target 0):** `bloodkit` x9 are at 0 commits behind; `clot.lib` is 27 commits behind `main` due to `bloodkit` diamond pin (`bloodkit:cl-eaa0`).
- **G-07 (baseline 2 shims, target 0):** Two tracked `TEMP(...)` shims (`cli_help.blood` -> `clot:cl-1397`, `util.blood` -> `freewill:cl-48e0`) should reach 0 once upstream lands and one-release fallback expires.
- **G-08 (baseline 171 tests, target >=160):** `clot.json` enforces `min_tests: 60`; pre-adopt baseline on `0cae434` was 160 tests, now 171 after `cl-1360` and `cl-e3ca`.
