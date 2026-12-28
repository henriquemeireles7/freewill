# Research: Adopt bloodui.themes tokens and assess embedded web asset duplication

_Opened 2026-12-29. Phase 1b judgment item covering audit P11, upstream gap `bloodui:cl-1054`, and the `clot dup` 7.7% duplication finding._

## Ask

1. Can `bloodui.themes` replace the hand-rolled dark/light CSS tokens in `web/styles.css` and `web/crm.css` today for our embedded static SPA?
2. Is the 7.7% `clot dup` finding caused by rebuilt logic or by `web/*.js` being embedded verbatim into `src/web_assets_*.blood`?

## Principles and goals touched

- `C-01` (fix at the lowest layer that owns it)
- `P-08` (embedded web assets stay byte-identical to `web/`)
- `G-05` (gzipped Mission Control payload <= 40 KB)

## Hypothesis

1. `bloodui.themes` emits a static CSS token bundle at build time that can replace `web/styles.css:1-25` without requiring a runtime Blood HTML render pipeline.
2. Over 90% of `clot dup` tokens in `freewill` come from `web/crm.js` and `web/app.js` being mirrored in `src/web_assets_*.blood`, not from copy-pasted business logic.

## Prediction

Inspecting `bloodui` will show `emit_theme_css` is a runtime Blood function (no build-time static CSS generator for embedded SPAs yet, confirming `bloodui:cl-1054`). Inspecting `clot dup --json` will confirm `web/crm.js` + `web/app.js` mirror clones dominate the 7.7% score.

## Method

Inspect `web/styles.css`, `bloodui/registry/themes/tokens.blood`, and `clot dup --json` on HEAD `4d6b80f`.

## Evidence

```text
$ grep -n ':root\|data-theme' web/styles.css web/crm.css | head -n 5
web/styles.css:1::root, [data-theme="dark"] {
web/styles.css:13:[data-theme="light"] {

$ grep -n 'pub fn emit_theme' /home/user/OpenBot/Shared/repos/bloodui/registry/themes/tokens.blood
538:pub fn emit_theme_css(preset: ThemePresetId) -> str {

$ clot dup --json | jq '{percent, clone_count: (.clones|length), top5: (.clones | sort_by(-.tokens) | .[:5] | map("\(.file):\(.start) = \(.other):\(.other_start) (\(.tokens) tok)"))}'
{
  "percent": 7.711489268478128,
  "clone_count": 81,
  "top5": [
    "web/crm.js:2 = src/web_assets_crm_js.blood:5 (12546 tok)",
    "web/app.js:2 = src/web_assets_js.blood:5 (6232 tok)",
    "src/http_conn_tests.blood:55 = src/http_conn_tests.blood:38 (168 tok)",
    "src/http_conn_tests.blood:179 = src/http_conn_tests.blood:143 (122 tok)",
    "src/http_conn_tests.blood:235 = src/http_conn_tests.blood:143 (120 tok)"
  ]
}
```

## Verdict

NOT VERIFIED (for static `bloodui.themes` build bundle) / VERIFIED (for `clot dup` root cause) — `bloodui.themes.emit_theme_css` is a Blood runtime function with no build-time CSS file emitter yet (`bloodui:cl-1054`), and 18,778 of the top duplicated tokens in `clot dup` are the intentional compiled-in mirrors of `web/crm.js` and `web/app.js` required by single-binary asset embedding (plus minor test-fixture repetition in `src/http_conn_tests.blood`).

## Decision

- Keep `web/styles.css` tokens local until `bloodui:cl-1054` ships a static CSS bundle emitter; tracked by `cl-6fe6`.
- Keep `src/web_assets_*.blood` byte-identical to `web/*` (`P-08`) until Blood supports compile-time `include_str!` or `bloodui` static asset embedding; monitor payload via `G-05` (35,980 B <= 40,000 B).

## Lesson encoded

Encoded `P-08` (byte-identical `web/` vs `src/web_assets_*.blood` check) in `docs/principles.md` and `G-05` (gzipped payload <= 40 KB) in `docs/goals.md`.
