# Examples

Runnable, disposable examples demonstrating `freewill` over CLI, HTTP, and MCP without touching `$HOME`.

| Example | Files | What It Demonstrates | Run |
|---|---|---|---|
| [`quickstart/`](quickstart/README.md) | [`quickstart.sh`](quickstart/quickstart.sh), [`mcp-client.json`](quickstart/mcp-client.json) | `doctor --json`, read-only stdio MCP `tools/list`, disposable loopback `serve`, `POST /api/decisions/propose`, and `GET /api/decisions/feed` | `blood build -o build/freewill && sh examples/quickstart/quickstart.sh` |

## Prerequisites

- Blood toolchain pinned in [`blood-toolchain.toml`](../blood-toolchain.toml) (`0.0.23`)
- Clang 16+ and `curl`

All examples create temporary SQLite WAL databases inside `mktemp -d` and remove them cleanly on exit.
