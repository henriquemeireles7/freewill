# Research: Adopt bloodflows for workflow runs and CRM deal/ticket state machines

_Opened 2026-12-29. Phase 1b judgment item covering audit P10 and upstream gap `bloodflows:cl-3425`._

## Ask

Can `freewill` import `bloodflows.adapters` today to replace ad-hoc state machines in `src/loops.blood`, `src/crm_support.blood`, `src/crm_sales.blood`, and `src/board.blood` without violating `freewill`'s headless dependency boundary?

## Principles and goals touched

- `C-01` (fix at the lowest layer that owns it)
- `C-08` (use what we have before building)
- `P-03` (Layer-2 OSS wall stays pure)

## Hypothesis

`bloodflows.adapters` provides a pure-headless SQLite workflow adapter that `freewill` can import without pulling in UI packages (`bloodui.core` / `bloodui.themes`) or stale `bloodkit.sqlite` pins.

## Prediction

If `bloodflows/packages/adapters/package.blood` depends only on `bloodflows.core`, `bsqlite`, and `bloodkit.sqlite` (at current rev), we can wire a parity test immediately. If it pulls in `bloodui.core`/`bloodui.themes` or pins an older `bloodkit.sqlite` commit, the hypothesis is NOT VERIFIED and blocked on `bloodflows:cl-3425`.

## Method

Inspect `/home/user/OpenBot/Shared/repos/bloodflows/packages/adapters/package.blood` and compare its `bloodkit.sqlite` pin against `freewill/package.blood`.

## Evidence

```text
$ cat /home/user/OpenBot/Shared/repos/bloodflows/packages/adapters/package.blood
Package {
    name: "bloodflows.adapters"
    version: "0.1.0"
    caps: [.Fs, .Clock, .Random, .Stdio]
    test_caps: [.Fs, .Env, .Stdio, .Clock, .Random]
    deps: [
        Dep { name: "bloodui.core", source: .Git { url: "https://github.com/henriquemeireles7/bloodui.git", rev: "3cc5bb87a02f8604bd02046450d277276181dd93", path: "packages/core" }, caps: [] }
        Dep { name: "bloodui.themes", source: .Git { url: "https://github.com/henriquemeireles7/bloodui.git", rev: "3cc5bb87a02f8604bd02046450d277276181dd93", path: "packages/themes" }, caps: [] }
        Dep { name: "bloodflows.core", caps: [] }
        Dep { name: "bsqlite", source: .Blood, caps: [.Clock, .Fs, .Stdio] }
        Dep {
            name: "bloodkit.sqlite"
            source: .Git { url: "https://github.com/henriquemeireles7/bloodkit.git", rev: "0c7c73eb8c4acfab7fc627aad76f694039f5b3ea", path: "packages/sqlite" }
            caps: [.Fs, .Clock, .Random, .Stdio]
        }
    ]
}

$ grep 'bloodkit\.sqlite' package.blood
        Dep { name: "bloodkit.sqlite", source: .Git { url: "https://github.com/henriquemeireles7/bloodkit.git", rev: "bdfc321bf08595da533dcf9f30ae104cf1a39535", path: "packages/sqlite" }, caps: [.Fs, .Clock, .Random, .Stdio] }
```

## Verdict

NOT VERIFIED — `bloodflows.adapters` bundles both `bloodui.core` and `bloodui.themes` into the same package as SQLite persistence, AND pins `bloodkit.sqlite` at `0c7c73e` vs `freewill`'s `bdfc321` (which also triggers a `blood pkg lock` diamond conflict).

## Decision

Keep local state machines in `loops.blood`, `crm_support.blood`, `crm_sales.blood`, and `board.blood` until `bloodflows:cl-3425` splits the headless SQLite adapter from the UI adapter and bumps its `bloodkit.sqlite` pin. Tracked locally by `cl-ef6c`.

## Lesson encoded

none — upstream split is carded as `bloodflows:cl-3425` (helps every headless repo).
