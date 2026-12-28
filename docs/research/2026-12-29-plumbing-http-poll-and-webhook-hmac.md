# Research: Replace local HTTP poll server and webhook HMAC verify with bloodkit.http

_Opened 2026-12-29. Phase 1b judgment item covering audit P4, P5, P8 and upstream gaps `bloodkit:cl-0c44`, `bloodkit:cl-3e9b`._

## Ask

Can `bloodkit.http` replace `src/http_poll.blood` (610 lines), the request-parse wrapper in `src/http.blood`, and `verify_webhook_signature` (`src/http.blood:338`) today with no behaviour change?

## Principles and goals touched

- `C-01` (fix at the lowest layer that owns it)
- `C-08` (use what we have before building)
- `G-01` (gate hygiene)

## Hypothesis

`bloodkit.http.serve_loop` and `bloodkit.http` security helpers can directly replace `src/http_poll.blood` (610 lines) and `src/http.blood:338` (`verify_webhook_signature`) without losing DB context, idle workflow ticks, binary response bodies, or webhook replay protection.

## Prediction

If `bloodkit.http` already accepts a stateful handler context, an idle tick callback, and webhook HMAC verification, we will find those public functions in `bloodkit/packages/http/src/*.blood` and can swap immediately. If `serve_loop` takes only a stateless `(HttpRequest) -> HttpResponse` and no webhook HMAC function exists, the hypothesis is NOT VERIFIED and the swap must wait on upstream cards.

## Method

Inspect line counts and public signatures in `src/http_poll.blood`, `src/http.blood`, and `/home/user/OpenBot/Shared/repos/bloodkit/packages/http/src/server.blood` + `security.blood` at HEAD `4d6b80f` (with `bloodkit` pinned to `bdfc321`).

## Evidence

```text
$ wc -l src/http_poll.blood src/http.blood
  610 src/http_poll.blood
  546 src/http.blood
 1156 total

$ grep -n 'pub fn verify_webhook_signature\|pub fn run_http_server' src/http.blood
src/http.blood:338:pub fn verify_webhook_signature(secret: str, sig_header: str, ts_header: str, body: str, now: i64) -> bool {
src/http.blood:513:pub fn run_http_server_with_crm(
src/http.blood:536:pub fn run_http_server(

$ sed -n '260,275p' /home/user/OpenBot/Shared/repos/bloodkit/packages/http/src/server.blood
/// Non-blocking std.sys.Poll TCP server loop with HTTP/1.1 Keep-Alive connection reuse.
/// Pass `max_requests == 0` to run indefinitely, or `> 0` for bounded serving/testing.
pub fn serve_loop(
    listener: std.os.Fd,
    cfg: ServerConfig,
    max_requests: u64,
    handler: (HttpRequest) -> HttpResponse,
) -> u64 needs { std.sys.Net, std.sys.Clock, std.sys.Poll } {
    serve_poll_loop_inner(listener, cfg, max_requests, handler)
}

$ grep -n 'pub fn ' /home/user/OpenBot/Shared/repos/bloodkit/packages/http/src/*.blood | grep -Ei 'hmac|webhook' || echo "none"
none
```

## Verdict

NOT VERIFIED — `bloodkit.http.serve_loop` accepts only a stateless `(HttpRequest) -> HttpResponse` with no handler context for `db`/`crm_db`, no `on_idle` tick hook, and no webhook HMAC + timestamp-skew verifier in `bloodkit.http`.

## Decision

Keep local code until upstream lands; tracked by local cards `cl-a1bb` (blocked on `bloodkit:cl-0c44`) and `cl-6791` (blocked on `bloodkit:cl-3e9b`). Every Layer-2 server with a DB handle (`scaly`, `findy`, `getzeny`, `freewill`) benefits once `bloodkit.http` adds stateful context + webhook HMAC verification.

## Lesson encoded

none — upstream gaps are already carded on `bloodkit` (`cl-0c44`, `cl-3e9b`) under `C-01`.
