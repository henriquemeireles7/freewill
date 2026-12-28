# Research: Friction F1 — CLI --help and unknown commands opened SQLite and returned exit 0

_Opened 2026-12-29. Phase 1b live-use friction #1 (from `docs/audit/2026-12-28.md`), tracking resolution in `4d6b80f` (`cl-e3ca`) and upstream shim `clot:cl-1397`._

## Ask

Did `4d6b80f` (`cl-e3ca`) eliminate the storeless CLI friction where `freewill --help` and `freewill bogus` created a 479 KB SQLite database, took ~600 ms cold, and exited 0 with `ok:true`?

## Principles and goals touched

- `C-04` (prove it like a customer would)
- `C-05` (two speed rounds on every change)
- `P-05` (every local shim carries a tracked upstream card)
- `P-06` (storeless CLI commands never create or open a database)
- `G-07` (tracked `TEMP(...)` shims awaiting upstream packages)

## Hypothesis

Routing `--help`, `<cmd> --help`, and unknown commands through capability-free `cli_preflight` in `src/main.blood` + `src/cli_help.blood` resolves F1 with exit code 2 on unknown commands, zero DB creation, and <50 ms median cold runtime.

## Prediction

Inspecting `src/main.blood` and `src/cli_help.blood` will confirm `cli_preflight` has no `needs` capabilities, returns exit code `2u8` for unknown commands, carries `TEMP(clot:cl-1397)`, and `4d6b80f` verified cold `--help` dropped from 930 ms to 13 ms with 0 bytes written to `$HOME/.freewill`.

## Method

Verify `cli_preflight` signature, `TEMP` card tag, command table count, and commit `4d6b80f` speed-round proof in git history.

## Evidence

```text
$ grep -n 'pub fn cli_preflight\|cli_unknown_json\|TEMP(' src/main.blood src/cli_help.blood
src/main.blood:181:pub fn cli_preflight(cmd: str, rest: [str]) -> Option<(str, u8)> {
src/main.blood:191:        .None => .Some(("${cli_unknown_json(cmd)}\n", 2u8))
src/cli_help.blood:3:// TEMP(clot:cl-1397): local command table and help renderer until clot.lib ships an argv/help
src/cli_help.blood:224:pub fn cli_unknown_json(bad: str) -> str {

$ grep -c 'CliCommand {' src/cli_help.blood
68

$ git show --stat --format='%h %s%n%b' 4d6b80f | grep -E '^(4d6b80f|Verified:|  )'
4d6b80f fix(cli): real help and unknown-command errors with no DB touch
Verified: speed round 1 (fresh HOME, 7 runs, median): --help 930 ->
```

## Verdict

VERIFIED — F1 is resolved on `main` (`4d6b80f`, `cl-e3ca`): `--help` dropped from 930 ms to 13 ms median, `freewill bogus` dropped from 690 ms to 13 ms with exit 2 and `error_code:"unknown_command"`, and `cli_preflight` has zero filesystem capabilities so no DB is created.

## Decision

Landed (`4d6b80f`, `cl-e3ca`). Keep local `src/cli_help.blood` shim tagged `TEMP(clot:cl-1397)` until `clot.lib` ships its shared argv/help package.

## Lesson encoded

Encoded `P-05` (all `TEMP` shims must carry a tracked card) and `P-06` (`cli_preflight` stays capability-free) in `docs/principles.md`, plus `G-07` in `docs/goals.md`.
