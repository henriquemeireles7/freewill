# Research: Unblock clot.lib pin drift (diamond dependency via bloodkit)

_Opened 2026-12-29. Phase 1b judgment item covering pin drift (`clot.lib v0.11.0`, 27 commits behind `main`) and upstream gaps `bloodkit:cl-eaa0`, `bloodkit:cl-2179`, `clot:cl-1397`._

## Ask

Can `freewill` bump `clot.lib` from `v0.11.0` (`1eaa23e`) to `clot` `main` (`de86f58`) today without hitting a `blood pkg lock` diamond-dependency failure?

## Principles and goals touched

- `C-01` (fix at the lowest layer that owns it)
- `G-06` (shared-stack dependency commits behind upstream `main`: 27 -> 0)

## Hypothesis

Updating `clot.lib` in `freewill/package.blood` alone will resolve cleanly with `blood pkg lock` and reduce `G-06` from 27 commits behind to 0.

## Prediction

If `bloodkit` packages still pin `clot.lib` at `tag: "v0.11.0"`, `blood pkg lock` will reject two distinct hashes for `clot.lib` ("pinned twice with different hash") and `freewill` cannot move until `bloodkit` bumps first (`bloodkit:cl-eaa0`).

## Method

Run `clot fleet deps --repo freewill --max-behind 0 --json` and inspect `bloodkit/packages/*/package.blood` for `clot.lib` pins.

## Evidence

```text
$ clot fleet deps --repo freewill --max-behind 0 --json | jq '.pins[] | select(.stale) | {dep_name, upstream, pinned_commit, upstream_sha, commits_behind}'
{
  "dep_name": "clot.lib",
  "upstream": "clot",
  "pinned_commit": "1eaa23ef8d2c0f6683fe4d8c956dd15130d10e4e",
  "upstream_sha": "de86f58bc9ddb5c7aabb150ea0cfa61d598ea287",
  "commits_behind": 27
}

$ grep -rn 'clot\.lib' /home/user/OpenBot/Shared/repos/bloodkit/packages/*/package.blood
/home/user/OpenBot/Shared/repos/bloodkit/packages/crawl/package.blood:14:        Dep { name: "clot.lib", source: .Git { url: "https://github.com/henriquemeireles7/clot.git", path: "lib", tag: "v0.11.0" }, caps: [] }
/home/user/OpenBot/Shared/repos/bloodkit/packages/extract/package.blood:9:        Dep { name: "clot.lib", source: .Git { url: "https://github.com/henriquemeireles7/clot.git", path: "lib", tag: "v0.11.0" }, caps: [] }
/home/user/OpenBot/Shared/repos/bloodkit/packages/search/package.blood:9:        Dep { name: "clot.lib", source: .Git { url: "https://github.com/henriquemeireles7/clot.git", path: "lib", tag: "v0.11.0" }, caps: [] }
```

## Verdict

NOT VERIFIED — `bloodkit.search` (a direct dependency of `freewill`) still pins `clot.lib` at `tag: "v0.11.0"`. As recorded in `edc4e0d` (`cl-1360`), `blood pkg lock` rejects mismatched hashes for one package name, so `freewill` cannot bump `clot.lib` ahead of `bloodkit`. Meanwhile all 9 `bloodkit.*` pins are at `0` commits behind `main` (`bdfc321`), awaiting a release tag (`bloodkit:cl-2179`).

## Decision

Keep `clot.lib` at `v0.11.0` until `bloodkit:cl-eaa0` bumps `bloodkit`'s `clot.lib` pin (and `bloodkit:cl-2179` tags a release). Track progress automatically via `G-06` (`docs/goals.md`).

## Lesson encoded

Encoded `G-06` in `docs/goals.md` to track total shared-stack commits behind `main` (`27` -> `0`).
