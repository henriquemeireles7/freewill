# Quickstart Guide

This guide takes you from a fresh clone to a running `freewill` binary serving Mission Control, stdio MCP tools, OTel ingestion, durable workflows, and A/B experiments.

## 1. Build from Source

Verify your Blood toolchain and compile the single binary:

```sh
blood --version          # expects 0.0.23
blood check
blood test
blood build -o build/freewill
```

Run the built-in self-check (validates in-memory `bsqlite`, SHA-256 determinism, redaction rules, and Four-Stops lock):

```sh
./build/freewill doctor --json
```

Expected output includes `"ok":true`, `"sqlite_ok":true`, and `"four_stops_locked":true`.

## 2. Start the HTTP Server & Mission Control UI

Point `FREEWILL_DB` at any writable SQLite path (WAL mode and a 5000ms busy timeout are configured automatically):

```sh
FREEWILL_DB=/tmp/freewill-demo.db ./build/freewill serve --host 127.0.0.1 --port 8787
# Shorthand equivalent: --addr 127.0.0.1:8787
```

Connection limits are read at startup: `FREEWILL_MAX_CONNS` (1-4096, default 128; when full the oldest idle connection is evicted) and `FREEWILL_WRITE_TIMEOUT_MS` (100-600000, default 10000; a client that stops reading a response is disconnected after this long). Out-of-range values fall back to the defaults.

Verify the live pulse endpoint:

```sh
curl -s http://127.0.0.1:8787/api/pulse
```

Open `http://127.0.0.1:8787/` in your browser. Mission Control is embedded directly in the binary (zero external CDN requests) and includes:
- Dark/light theme switch persisted in `localStorage`.
- Global Kill Switch toggle (`POST /api/workflows/kill-switch`).
- Pending Four-Stops approval queue (`POST /api/approvals/decide`).
- Dedicated tabs for Durable Loops, Work Board, OTel Telemetry, Experiments & Axioms, and Gen 3 & Health.

## 3. Connect a Stdio MCP Client

Configure any MCP-compatible coding agent or orchestrator to launch `freewill mcp` over stdio:

```json
{
  "mcpServers": {
    "freewill": {
      "command": "/path/to/build/freewill",
      "args": ["mcp"],
      "env": {
        "FREEWILL_DB": "/path/to/freewill.db"
      }
    }
  }
}
```

Test a JSON-RPC `tools/list` request directly from the shell:

```sh
printf '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\n' \
  | FREEWILL_DB=/tmp/freewill-demo.db ./build/freewill mcp
```

### Connect a Hosted Assistant over HTTP

Hosted assistants such as Claude.ai and ChatGPT connectors cannot launch a local process. Connect them to `POST /mcp` with a scoped token instead:

```sh
# Prints the token once; only its SHA-256 digest is stored.
FREEWILL_DB=/tmp/freewill-demo.db ./build/freewill mcp-token create \
  --label claude --scopes crm:read --projects eddy --ttl-days 30

# Behind a tunnel or proxy, allow its hostname and the assistant's origin.
FREEWILL_DB=/tmp/freewill-demo.db FREEWILL_ALLOWED_HOSTS=crm.example.com \
FREEWILL_MCP_ALLOWED_ORIGINS=https://claude.ai \
  ./build/freewill serve --host 127.0.0.1 --port 8787

curl -s http://127.0.0.1:8787/mcp -H "Authorization: Bearer $FREEWILL_MCP_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Point the connector at `https://<your-host>/mcp` and enter the token as its bearer token.
- `tools/list` shows only the tools the token's scopes allow.
- Every call must pass one of the token's projects as `project_id`.
- The account, sales and support CRM tools are not mapped to a scope yet, so the endpoint denies them. Use stdio MCP or `/api/crm/*` for them until cl-7c2e lands.
- To revoke a token, run `freewill mcp-token revoke <id>`.

The connector must accept a static bearer token, because OAuth sign-in is not supported yet. For scopes, limits and status codes, see [MCP-REFERENCE.md](MCP-REFERENCE.md#remote-transport-post-mcp).

## 4. Ingest OTel Spans & Errors (JSONL)

Send newline-delimited JSON spans, metrics, or errors to `/v1/otel/jsonl`:

```sh
curl -s -X POST http://127.0.0.1:8787/v1/otel/jsonl \
  -H 'Content-Type: application/x-ndjson' \
  --data-binary $'{"kind":"span","project_id":"demo","service":"api","name":"GET /items","duration_ms":18.4,"status":"ok"}\n{"kind":"error","project_id":"demo","service":"api","error_type":"TimeoutError","message":"upstream deadline exceeded"}'
```

Query p50/p95/p99 rollups and grouped errors:

```sh
curl -s "http://127.0.0.1:8787/api/otel/rollups?project_id=demo"
curl -s "http://127.0.0.1:8787/api/otel/errors?project_id=demo"
```

## 5. Run Your First Durable Workflow

Register a non-money workflow, trigger it manually, or tick due schedules:

```sh
curl -s -X POST http://127.0.0.1:8787/api/workflows \
  -H 'Content-Type: application/json' \
  -d '{"project_id":"demo","name":"health-sweep","trigger_kind":"cron","cron_interval_ms":60000,"step_spec":"probe:all","max_retries":3,"money_gated":false}'

curl -s -X POST http://127.0.0.1:8787/api/workflows/tick -H 'Content-Type: application/json' -d '{}'
```

## 6. Run a Deterministic Experiment Bucket Check

Assign subjects deterministically via SHA-256 52-bit hashing (identical inputs always produce the identical arm across every host):

```sh
curl -s -X POST http://127.0.0.1:8787/api/experiments/bucket \
  -H 'Content-Type: application/json' \
  -d '{"project_id":"demo","experiment_id":"exp_onboarding","surface":"signup","user_id":"user-42"}'
```

## 7. Next Steps
- Review [ARCHITECTURE.md](ARCHITECTURE.md) for the schema layout and Four-Stops safety boundaries.
- See [MCP-REFERENCE.md](MCP-REFERENCE.md) for every MCP tool signature and payload.
