# Phase 2: `sync-main` script, conservative GC, dependency drift detection and opt-in hook (2026-12-19)

> Ad-hoc tooling task authorized by Davin (not a numbered migration). Built on Computer 1, main checkout.
> Prerequisite: [Phase 1 handoff](2026-12-19-phase1-cleanup-and-deps-dryrun.md).
> **Status: code and tests done. Nothing was stamped, installed, synced, committed or pushed.** The approval gates in section 6 are open.
> Home paths are `<HOME>`; no infrastructure addresses appear here (non-negotiable 9).

## 1. What was added (all new files, zero npm dependencies)

| File                                        | Purpose                                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `scripts/agents/sync-main.mjs`              | CLI plus exported, testable helpers: `--sync`, `--gc`, `--deps`, `--check`, `--stamp-current`          |
| `scripts/agents/sync-main.test.mjs`         | `node:test` suite on throwaway repos in the OS temp dir (sync, GC, check, deps, installer)             |
| `scripts/agents/install-sync-main-hook.mjs` | Opt-in, per-computer `SessionStart` hook installer (`--show`, `--install`, `--remove`, `--home <dir>`) |

No change to `CLAUDE.md`, `MEMORY.md`, `package.json`, any lockfile or `overrides`; `~/.claude/settings.json` was **not** modified.

## 2. Usage

```powershell
node scripts/agents/sync-main.mjs                      # read-only dry-run: sync plan, GC plan, orphan dirs, deps status
node scripts/agents/sync-main.mjs --check [--json]     # fast SessionStart check; exit 0 always, silent when clean
node scripts/agents/sync-main.mjs --apply --sync       # fetch --prune, then merge --ff-only origin/main
node scripts/agents/sync-main.mjs --apply --gc         # remove merged+clean+unlocked worktrees, `branch -d` merged-and-gone branches, prune
node scripts/agents/sync-main.mjs --apply --deps       # reinstall / regenerate only what drifted, stamp per package
node scripts/agents/sync-main.mjs --apply              # all three, in that order; aborts at the first refused step
node scripts/agents/sync-main.mjs --stamp-current      # certify "node_modules match the lockfiles" (human decision)
```

Options: `--repo <path>` (tests), `--only a,b` (deps/stamp: package names), `--force` (stamp-current over drift).

### Safety rules implemented

- **Sync:** main checkout only (refuses in a linked worktree), branch `main`, no merge/rebase/cherry-pick/revert in progress, head-guard verdict not in `BEHIND/BRANCH/DIVERGED/UNCLEAR/UNKNOWN` (a checkout without head-guard installed is allowed and says so). Apply runs `git fetch --prune origin`, then compares `git diff --name-only HEAD..origin/main` with `git status` (tracked, staged and every untracked file). **Any collision stops the sync and lists the paths.** Advance is `git merge --ff-only origin/main` only; diverged stops. Never `stash`, `reset --hard` or `clean`. Dry-run does **not** fetch (uses `origin/main` as of the last fetch).
- **GC:** reads `git worktree list --porcelain` (so `.claude/worktrees`, Codex, Antigravity and ad-hoc paths are all covered). `git worktree remove <path>` (never `--force`) only for worktrees that exist, are not locked, have no modified or untracked files and whose `HEAD` is an ancestor of `origin/main`. Everything else is `NEEDS_REVIEW`. Branches: `git branch -d` (never `-D`) only when upstream is `gone`, the tip is an ancestor of `origin/main`, the branch is not `main`, not `backup/*` and not checked out in a remaining worktree. Gone-but-not-ancestor branches (possible squash merges) are `NEEDS_REVIEW`. Directories under `.claude/worktrees/` that git does not list are `ORPHAN_DIR (NEEDS_REVIEW)` and are never deleted. `git worktree prune` only drops records of worktree directories that no longer exist.
- **Deps:** four roots, SHA-256 of lockfile, manifests and Prisma schemas, stored per package in `<git-common-dir>/deps-sync/state.json` (inside `.git`: never tracked, never synced by Syncthing; also resolves correctly from a linked worktree). Status per package: `UNSTAMPED`, `CLEAN`, `INSTALL` (lockfile or manifest changed), `SCHEMA` (schema only). A package is stamped only after **all** its commands exit 0. Bare `pnpm install`, `npm install` and `--lockfile-only` are never used.

| Package             | Lockfile/manifest changed (`INSTALL`)                                                                                                             | Schema only (`SCHEMA`)                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `root`              | `pnpm install --frozen-lockfile` (pnpm major 10 enforced, like `.husky/pre-push`; its `postinstall` generates Prisma and builds `packages/types`) | `pnpm run prisma:generate`                       |
| `money-service`     | `npm --prefix money-service ci` **then** `npm --prefix money-service run prisma:generate`                                                         | `npm --prefix money-service run prisma:generate` |
| `operation-service` | same pattern with `operation-service`                                                                                                             | same                                             |
| `railway-gateway`   | same pattern with `railway-gateway`                                                                                                               | same                                             |

### Why generate is explicit for the services

`money-service`, `operation-service` and `railway-gateway` each set `ignore-scripts=true` in `.npmrc`, so `npm ci` skips their `postinstall` (`prisma generate`). The script therefore always runs `prisma:generate` as a second, separate command.

### Time expectation

`npm ci` on Windows can take **15-25 minutes per service** (NTFS plus antivirus scanning). It is never run by `--check`; `--apply --deps` prints that note before each service install.

## 3. SessionStart hook (opt-in, not installed)

```powershell
node scripts/agents/install-sync-main-hook.mjs --show      # read-only
node scripts/agents/install-sync-main-hook.mjs --install   # needs Davin's approval
node scripts/agents/install-sync-main-hook.mjs --remove
```

It adds one `SessionStart` command, `node "<repo>/scripts/agents/sync-main.mjs" --check`, to `<HOME>/.claude/settings.json` after writing a timestamped backup (`settings.json.before-sync-main-<stamp>`; a second write never overwrites an earlier backup). Every other setting and hook is kept, a second `--install` changes nothing, `--remove` deletes only its own entry. Outside this repository the hook prints nothing and exits 0. Install it on each computer separately (the path is machine specific).

## 4. Computer 1 / Computer 2 procedure

1. **Computer 1** (after approval): `git config fetch.prune true` once, then `node scripts/agents/sync-main.mjs` (dry-run), then `--apply --sync`. When `HEAD` moves the script prints the reminder that `INPUTS-from-computer-1.md` must be refreshed by the head-move hook (check it) and that Computer 2 must realign.
2. **Computer 2:** wait until Syncthing has delivered the new `INPUTS-from-computer-1.md` and the realign (manual in `davintrade-node-issue-and-git-sync-bw-2-machines/`) is done. **Do not run `--sync` on Computer 2 from `origin/main` before that.** Then `git config fetch.prune true`, copy nothing else (the scripts arrive through git).
3. **Computer 2 after realign:** `node scripts/agents/sync-main.mjs --deps --apply`. Its `state.json` is empty at first, so every package reports `UNSTAMPED`. Verify `node_modules` is current (or run the installs by hand once), then `--stamp-current`.
4. Routine afterwards: the hook shows warnings only when something needs attention; `--apply` selectors do the work.

## 5. Verification (Computer 1)

| Check                                                    | Result                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node --test scripts/agents/sync-main.test.mjs`          | 39 tests, 39 pass, 0 fail, 0 skipped, exit 0                                                                                                                                                                                                                                       |
| `node scripts/agents/sync-main.mjs` (real repo, dry-run) | exit 0; would fast-forward 3 commits, no collisions; 1 stale branch (`feat/reseller-architecture`), 4 `NEEDS_REVIEW` gone branches, locked `temp-favicon` worktree, dirty `youthful-almeida-c498fa` worktree, orphan dir `.claude/worktrees/vsec-combined`, 4 packages `UNSTAMPED` |
| `node scripts/agents/sync-main.mjs --check --json`       | exit 0, about 0.8 s on this repo                                                                                                                                                                                                                                                   |
| `node scripts/agents/install-sync-main-hook.mjs --show`  | read-only; 0 existing entries, prints the entry --install would write                                                                                                                                                                                                              |

## 6. Approval gates still open (each needs Davin's explicit yes)

- `node scripts/agents/sync-main.mjs --stamp-current` (Phase 1 verified root and all three services at HEAD `6d3e9d10`; confirm no lockfile changed since).
- `node scripts/agents/install-sync-main-hook.mjs --install`.
- `git config fetch.prune true`.
- `node scripts/agents/sync-main.mjs --sync --apply` (3 commits behind `origin/main`).
- `git commit` / `git push` of the three new scripts and this handoff.

## 7. Deviations and notes

- `--check` always exits 0, even on an internal error (JSON mode then carries an `error` field).
- `--stamp-current` also refuses a package with no `node_modules` folder, and refuses drift unless `--force`, which goes slightly beyond the order (stricter, never looser).
- `--apply` without a selector includes `--deps`, which can mean an hour of installs; use selectors in daily work.
- Head-guard is consulted for the sync only (not for `--check`), through `.git/head-guard/head-guard.mjs --status --json`.

## 8. Update 2026-12-20: two gaps found on Computer 2

Both fixed in `scripts/agents/sync-main.mjs`, with tests in `sync-main.test.mjs` (44 tests now, was 39).

1. **Root install under `ignore-scripts=true`.** Computer 2's user-level `.npmrc` sets `ignore-scripts=true` (Computer 1 has the same setting), so `pnpm install --frozen-lockfile` at the root skipped the root `postinstall` (`prisma:generate` plus the `packages/types` build). The root `install` sequence is now three explicit commands: `pnpm install --frozen-lockfile`, `pnpm run prisma:generate`, `pnpm --filter @trading-alerts/types run build`. `root` is stamped in `.git/deps-sync/state.json` only when all three exit 0; a failing step stops the sequence and leaves `root` as `INSTALL`. The schema-only path (`pnpm run prisma:generate`) is unchanged.
2. **`--gc` protects live checkpoints.** A linked worktree that is clean, merged and unlocked but holds `.claude/state/checkpoints/latest.md` or `.claude/state/active-tasks.md` (typically gitignored, so `git status` stays clean and `git worktree remove` would delete them silently, as on Computer 2's `D:/wt1`) is now `NEEDS_REVIEW` with the reason `clean and merged, but holds live agent state (...); never auto-removed`. `applyGc` re-checks the files right before each removal, so state that appears after planning also blocks it. `--check` reports it as a warning and lists it under `gc.reviewWorktrees` (never under `removeWorktrees`); the dry-run report shows the verdict and reason.

Verification (Computer 1): `node --test scripts/agents/sync-main.test.mjs` 44 pass, 0 fail, exit 0; `node scripts/agents/sync-main.mjs --check --json` exit 0, deps all `CLEAN`, no new warnings on this repo.

Not verified: a real `pnpm install` through the new sequence (the tests use a recording runner); the first real run is on the next lockfile change.
