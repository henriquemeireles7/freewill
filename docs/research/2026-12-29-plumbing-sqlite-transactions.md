# Research: Replace hand-rolled SQLite transactions with shared bloodkit.sqlite tx helper

_Opened 2026-12-29. Phase 1b judgment item covering audit P9, P13, P14 and upstream gap `bloodkit:cl-ab86`._

## Ask

Can `bloodkit.sqlite` replace freewill's hand-rolled `BEGIN IMMEDIATE / COMMIT / ROLLBACK` blocks today, and should the thin `sql_*`/`row_*` and `authcrypto` aliases in `src/util.blood` be deleted?

## Principles and goals touched

- `C-01` (fix at the lowest layer that owns it)
- `C-08` (use what we have before building)
- `P-07` (atomic rollback-safe GDPR forget)
- `G-03` (non-test `exec("COMMIT")?` sites without rollback-on-commit-failure guard)

## Hypothesis

1. `bloodkit.sqlite` ships a `with_tx` helper that runs `BEGIN IMMEDIATE`, retries `SQLITE_BUSY`, and rolls back on both body and `COMMIT` failure, eliminating all 21 non-test `exec("COMMIT")?` sites in `src/*.blood`.
2. Thin one-line wrappers in `src/util.blood:53-76` (`authcrypto`) and `src/util.blood:347-390` (`sql_*`/`row_*`) contain duplicated logic worth removing.

## Prediction

If `bloodkit/packages/sqlite/src/` defines `with_tx`, we can migrate immediately. If it does not, part 1 is NOT VERIFIED and remains blocked on `bloodkit:cl-ab86`, while our 21 non-test `exec("COMMIT")?` sites stay exposed to open-transaction leaks on commit failure (`cl-8934`).

## Method

Count non-test `BEGIN IMMEDIATE` and `exec("COMMIT")?` sites in `src/*.blood`, search `bloodkit/packages/sqlite/src/` for `with_tx`, and inspect `src/util.blood:53-76`.

## Evidence

```text
$ grep -rn 'BEGIN IMMEDIATE' src/*.blood | grep -v '_tests\.blood' | wc -l
29

$ grep -rn 'exec("COMMIT")?' src/*.blood | grep -v '_tests\.blood' | cut -d: -f1 | sort | uniq -c
      5 src/crm_accounts.blood
      1 src/crm_contacts.blood
      2 src/crm_engage.blood
      2 src/crm_growth.blood
      4 src/crm_sales.blood
      2 src/crm_store.blood
      2 src/crm_support.blood
      1 src/crm_support_api.blood
      1 src/decisions.blood
      1 src/otel.blood

$ grep -rn 'with_tx' /home/user/OpenBot/Shared/repos/bloodkit/packages/sqlite/src/ || echo "none"
none

$ sed -n '58,76p' src/util.blood
pub fn sha256_hex(input: str) -> str {
    clot.lib.authcrypto.hash_token_sha256(input)
}
...
pub fn ct_eq(a: str, b: str) -> bool {
    clot.lib.authcrypto.ct_eq(a, b)
}
pub fn hmac_sha256_hex(secret: str, msg: str) -> str {
    clot.lib.authcrypto.hmac_sha256_hex(secret, msg)
}
```

## Verdict

NOT VERIFIED — `bloodkit.sqlite` has no `with_tx` helper yet, while `freewill` currently has 29 non-test `BEGIN IMMEDIATE` blocks and 21 non-test `exec("COMMIT")?` sites that do not roll back if `COMMIT` fails. The `src/util.blood` wrappers (`P13`/`P14`) are zero-logic one-line aliases directly delegating to `clot.lib.authcrypto` and `bsqlite`.

## Decision

- Track shared migration under `cl-d034` (blocked on `bloodkit:cl-ab86`, shared need with `scaly` and every `bsqlite` writer).
- Track immediate commit-failure rollback hardening under open P2 bug `cl-8934` (`G-03`: 21 -> 0).
- Mark `P13` (`sql_*`/`row_*`) and `P14` (`authcrypto` wrappers) as **keep local** — zero duplicated logic, pure call-site ergonomics.

## Lesson encoded

Encoded `G-03` in `docs/goals.md` to track non-test `exec("COMMIT")?` sites down from 21 to 0.
