# freewill 60-Second Quickstart

Runs an end-to-end local trial against a disposable temporary directory (auto-cleaned on exit, zero writes to `$HOME`):

1. Runs `freewill doctor --json` (in-memory SQLite, crypto, redaction, and Four-Stops self-check).
2. Runs a read-only MCP `tools/list` probe over stdio.
3. Starts `freewill serve` on loopback against a temp SQLite WAL database.
4. Proposes one sample decision via `POST /api/decisions/propose` and reads it back via `GET /api/decisions/feed`.

## Run

From the `freewill` repository root:

```sh
blood build -o build/freewill
cd examples/quickstart
sh quickstart.sh
```

Override the binary path or port with `FREEWILL_BIN=/path/to/freewill` and `FREEWILL_PORT=18787`.

## MCP Client Configuration

Copy [`mcp-client.json`](mcp-client.json) into your Claude Code, Codex, Gemini, or Cursor MCP configuration and update `command` to your compiled `freewill` binary path.
