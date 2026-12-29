#!/usr/bin/env sh
# Disposable 60-second quickstart for freewill (HTTP + MCP, auto-cleaned temp DBs).
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
BIN="${FREEWILL_BIN:-$SCRIPT_DIR/../../build/freewill}"
PORT="${FREEWILL_PORT:-18787}"

if [ ! -x "$BIN" ]; then
    echo "freewill binary not found at $BIN" >&2
    echo "Build it first from the repo root: blood build -o build/freewill" >&2
    exit 1
fi

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/freewill-quickstart.XXXXXX")"
FW_PID=""
cleanup() {
    if [ -n "$FW_PID" ]; then
        kill "$FW_PID" 2>/dev/null || true
        wait "$FW_PID" 2>/dev/null || true
    fi
    rm -rf "$TMP_DIR"
}
trap cleanup EXIT INT TERM

echo "=== 1. Health check (doctor --json) ==="
"$BIN" doctor --json

echo "=== 2. Read-only MCP discovery (tools/list) ==="
printf '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}\n' \
    | FREEWILL_DB="$TMP_DIR/freewill.db" "$BIN" mcp | head -c 320
echo ""

echo "=== 3. Start freewill serve on 127.0.0.1:$PORT ==="
FREEWILL_DB="$TMP_DIR/freewill.db" "$BIN" serve --host 127.0.0.1 --port "$PORT" >/dev/null 2>&1 &
FW_PID="$!"

i=0
while [ "$i" -lt 30 ]; do
    if curl -fsS "http://127.0.0.1:$PORT/api/pulse" >/dev/null 2>&1; then
        break
    fi
    i=$((i + 1))
    sleep 0.1
done

echo "=== 4. Propose a sample decision ==="
curl -fsS -X POST "http://127.0.0.1:$PORT/api/decisions/propose" \
    -H 'Content-Type: application/json' \
    -d '{"project_id":"demo","title":"Ship onboarding checklist","context":"Newcomers want a 60s runnable guide","proposed_by":"quickstart-agent","options":[{"label":"A","title":"Ship interactive checklist"},{"label":"B","title":"Keep README only"}],"recommended_option_id":"A"}'
echo ""

echo "=== 5. List decisions feed ==="
curl -fsS "http://127.0.0.1:$PORT/api/decisions/feed?project_id=demo"
echo ""
