# Phase 1 cleanup + stale-dependency repair — DRY-RUN MANIFEST (2026-12-19)

> Ad-hoc operational task authorized by Davin (not a numbered migration). Computer 1, main checkout.
> **Status: DRY-RUN ONLY. Nothing deleted, removed or installed.** Awaiting Davin's explicit approval (see §6).
> Home-directory paths are written as `<HOME>`. No secrets / infrastructure addresses appear here (Rule 9).

## 1. Preconditions (read-only)

| Check                                                        | Result                                                                                                                                                                                    |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git status --short --branch`                                | `main...origin/main [behind 3]`, ~690 dirty/untracked WIP entries (preserved, untouched)                                                                                                  |
| head-guard                                                   | `VERDICT: AHEAD` (computer 1 HEAD `6d3e9d10`; computer 2 reports `88e926ed`) — not blocked                                                                                                |
| Versions                                                     | Node `v24.22.3`, pnpm `10.34.9`, npm `11.19.1`                                                                                                                                            |
| `.npmrc` root                                                | `public-hoist-pattern[]=@prisma/*` only                                                                                                                                                   |
| `.npmrc` money-service / operation-service / railway-gateway | `ignore-scripts=true` (supply-chain hardening) — **see §4 finding: `npm ci` will NOT run `postinstall` / `prisma generate`**                                                              |
| `git fetch --prune origin`                                   | Allowed (head-guard AHEAD); exit 0. `origin/main` = `c6079fa4` (main is 3 commits behind; **not pulled**). Pruned 6 stale remote-tracking refs, incl. `origin/feat/reseller-architecture` |
| Processes holding repo paths                                 | No `node`/`npm`/`pnpm`/`next`/`prisma`/`tsc` process with a repo path in its command line. (Editor/IDE file handles cannot be ruled out; Windows will refuse removal if so.)              |

## 2. Worktrees (`git worktree list --porcelain`; ancestor = `HEAD` is ancestor of `origin/main`)

| #   | Path                                                                                            | HEAD       | Branch                            | Locked                   | Exists                   | Ancestor | Dirty   | node_modules | Class                                                                                               |
| --- | ----------------------------------------------------------------------------------------------- | ---------- | --------------------------------- | ------------------------ | ------------------------ | -------- | ------- | ------------ | --------------------------------------------------------------------------------------------------- |
| 1   | main checkout                                                                                   | `6d3e9d10` | `main`                            | no                       | yes                      | yes      | 690     | yes          | **KEEP**                                                                                            |
| 2   | `<HOME>/.codex/worktrees/claude-collaboration-docs/trading-alerts-saas-public`                  | `658ed36b` | `codex/claude-collaboration-docs` | no                       | yes                      | yes      | 0       | yes          | SAFE_TO_DELETE (confirm Codex app not using it)                                                     |
| 3   | `<HOME>/.gemini/antigravity/worktrees/trading-alerts-saas-public/commit_and_push_files`         | `abdb6480` | `commit_and_push_files`           | no                       | yes                      | yes      | 0       | no           | SAFE_TO_DELETE — **Davin must confirm not open in Antigravity**                                     |
| 4   | `<HOME>/.gemini/antigravity/worktrees/trading-alerts-saas-public/summarize_trading_agents_repo` | `abdb6480` | `summarize_trading_agents_repo`   | no                       | yes                      | yes      | 0       | no           | SAFE_TO_DELETE — **Davin must confirm not open in Antigravity**                                     |
| 5   | `D:/SaaS Project/trading-alerts-saas-codex-nestjs`                                              | `1f2b163d` | `codex/nestjs-security-audit`     | no                       | yes                      | yes      | 0       | yes          | SAFE_TO_DELETE                                                                                      |
| 6   | `.claude/worktrees/dazzling-chebyshev-8e15ff`                                                   | `b752167a` | detached                          | no                       | yes                      | yes      | 0       | yes          | SAFE_TO_DELETE                                                                                      |
| 7   | `.claude/worktrees/sec-below-gate`                                                              | `f5b8400f` | `claude/security-below-gate`      | no                       | yes                      | yes      | 0       | yes          | SAFE_TO_DELETE                                                                                      |
| 8   | `.claude/worktrees/vigilant-yonath-184cdc`                                                      | `2bab94ff` | detached                          | no                       | yes                      | yes      | 0       | yes          | SAFE_TO_DELETE                                                                                      |
| 9   | `D:/SaaS Project/temp-favicon`                                                                  | `32fb6e75` | detached                          | **yes** (`initializing`) | **NO (missing on disk)** | yes      | n/a     | n/a          | **NEEDS_REVIEW** — stale registry entry; clearing it needs unlock + `git worktree prune` (not done) |
| 10  | `.claude/worktrees/youthful-almeida-c498fa`                                                     | `25dd623c` | detached                          | no                       | yes                      | yes      | **979** | no           | **NEEDS_REVIEW — never delete without Davin**                                                       |

`youthful-almeida` dirty breakdown (high level only): status ` M` x224, ` D` x344, `??` x411. By top-level dir: `app` 250, `__tests__` 182, `backend-stack-c` 138, `components` 110, `seed-code` 86, `docs` 48, `davintrade-ui-design-stack` 27, `mql5-indicators` 24, `lib` 17, `prisma` 14, `davintrade-draw-engine-and-line-alerts-stack` 7, `.claude` 6. Looks like an abandoned partial tree (many deletions + untracked), but it is evidence of unsaved work, so it is left alone.

**Worktree SAFE_TO_DELETE set (7): #2 #3 #4 #5 #6 #7 #8.**

## 3. Local branches (`git branch -vv`, ancestor vs fresh `origin/main`)

### 3a. SAFE_TO_DELETE — `[gone]` + ancestor + not `backup/*` + not tied to a KEEP/NEEDS_REVIEW worktree (34, via `git branch -d`)

```
chore/dependabot-triage-nonprod      chore/disable-dependabot            chore/gitignore-security-pipeline
claude/affiliate-commission-model-BPJcf  claude/build-utilities-infrastructure-lIBwm
claude/dark-mode-sandbox-znfdi       claude/dazzling-chebyshev-8e15ff    claude/implement-testing-framework-9VFIR
claude/integrate-complementary-component-cYb7N  claude/nextjs-remediation-complete
claude/security-below-gate (*)       claude/vigilant-yonath-184cdc
codex/claude-collaboration-docs (*)  codex/fix-intake-unicode17          codex/nestjs-security-audit (*)
docs/chat-vps-post-snapshot-rebuild  feat/admin-view-as-affiliate        feat/admin-view-as-user
feat/billing-receipts-and-history    feat/world-gold-market
fix/16-language-localization-reaudit fix/chat-server-engineio-lockfile   fix/checkout-ui-dark-mode-and-text-overflow
fix/ci-failing-checks                fix/ci-remove-public-bandit-artifact fix/commission-cap-mrr-fx-rates
fix/currency-display-rate            fix/landing-theme-single-source     fix/money-service-security
fix/no-country-language-currency     fix/pgbouncer-alpine-324            fix/security-effect-override
fix/security-next-and-ignore-cleanup fix/services-operation-gateway-security
```

`(*)` = checked out in a SAFE worktree (#7, #2, #5): delete only **after** that worktree is removed (git refuses otherwise).

### 3b. NEEDS_REVIEW

| Branch                                                                                                                                                                                                              | Evidence                                                                | Note                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `feat/reseller-architecture` (`1cf2294f`)                                                                                                                                                                           | `[gone]`, ancestor of `origin/main`                                     | **Rule conflict:** the order listed it as KEEP because "remote still exists"; the remote branch is now gone (merged via PR #606; pruned by today's fetch). By the stated rules it would be SAFE — Davin must name it explicitly. |
| `claude/implement-validation-issues-Gw5DZ` (`6262b7aa`)                                                                                                                                                             | `[gone]`, not ancestor (1 ahead); PR #90 MERGED 2025-12-27              | Squash-merged → `git branch -d` would refuse; needs `-D` (forbidden by this order).                                                                                                                                              |
| `codex/intraday-subscription-prices` (`bca43441`)                                                                                                                                                                   | `[gone]`, not ancestor (1 ahead); PR #480 MERGED 2026-10-13             | Same: squash-merged, needs `-D`.                                                                                                                                                                                                 |
| `claude/create-part9-prompts-01AzrSRuqwsATMCStkyE4QY7` (`d4c5ccaf`)                                                                                                                                                 | `[gone]`, not ancestor (1 ahead); PR #2 **CLOSED unmerged** (2025-12)   | Unmerged work.                                                                                                                                                                                                                   |
| `claude/explain-trading-agent-concepts-4Tfxx` (`da970c13`)                                                                                                                                                          | `[gone]`, not ancestor (2 ahead); PR #458 **CLOSED unmerged** (2026-04) | Unmerged work.                                                                                                                                                                                                                   |
| `feat/disbursement-payout-settings` (`90dd38fc`)                                                                                                                                                                    | no upstream, not ancestor (1 ahead)                                     | Unique local commit, possibly unpushed.                                                                                                                                                                                          |
| `claude/awesome-joliot-e3a3a1`, `claude/competent-ramanujan-7a0de1`, `claude/competent-wescoff-8b67c5`, `claude/gallant-wu-82af26`, `claude/goofy-swirles-2fb475`, `claude/pensive-faraday-8796ec` (all `95b378af`) | no upstream, ancestor, no worktree                                      | Zero unique commits — low risk, but excluded by the rules unless Davin names them.                                                                                                                                               |
| `docs/waiting-on-node-dec-2026-release` (`ef8ada86`)                                                                                                                                                                | no upstream, ancestor, no worktree                                      | Zero unique commits — low risk.                                                                                                                                                                                                  |
| `commit_and_push_files`, `summarize_trading_agents_repo` (`abdb6480`)                                                                                                                                               | no upstream, ancestor; attached to Antigravity worktrees #3/#4          | Deletable after those worktrees go, if Davin names them.                                                                                                                                                                         |
| `claude/youthful-almeida-c498fa` (`25dd623c`)                                                                                                                                                                       | no upstream, ancestor                                                   | Sibling of dirty worktree #10 → KEEP with it.                                                                                                                                                                                    |

### 3c. KEEP

`main`; `backup/main-before-sync-2026-11-22` (4 ahead), `backup/pre-pull-2026-10-20`; `codex/nestjs-security-audit-verification-backup` (`29357a70`, 1 ahead); `claude/youthful-almeida-c498fa`.

## 4. Stale-dependency evidence (read-only)

Lockfiles changed since 2026-11-29: all four, in `f34806e3` (2026-12-19, "patch high and critical production advisories") — plus 1 more commit each (7 commits touch `pnpm-lock.yaml`).

| Package                     | Lock last commit      | Installed marker                                                                                                                                                          | Version drift (installed → lock)                                                                                                                   | Verdict                                  |
| --------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| **root** (`pnpm-lock.yaml`) | `6d3e9d10` 2026-12-19 | `node_modules/.modules.yaml` 12/19 19:38 (after the 19:32 fast-forward); `node_modules/.pnpm/lock.yaml` **identical** to the repo lockfile (LF-normalized, 462372 B both) | none                                                                                                                                               | **UP TO DATE — needs nothing**           |
| **money-service**           | `f34806e3` 2026-12-19 | `node_modules/.package-lock.json` 11/29 12:53                                                                                                                             | `cross-spawn` 7.0.6→7.1.2, `typescript` 5.9.3→6.0.3 (+ nested `@nestjs/cli/node_modules/typescript@5.9.3` missing)                                 | **STALE**                                |
| **operation-service**       | `f34806e3`            | marker 11/29 11:58                                                                                                                                                        | `cross-spawn`, `typescript` (same), `engine.io` 6.6.11→6.6.13, `engine.io-client` 6.6.6→6.6.9, `socket.io-adapter` 2.5.8→2.5.9, `ws` 8.21.1→8.23.2 | **STALE** (note `packages/types` exists) |
| **railway-gateway**         | `f34806e3`            | marker 11/29 12:23                                                                                                                                                        | `cross-spawn`, `typescript` (same)                                                                                                                 | **STALE**                                |

Other-platform optional packages (darwin/linux `msgpackr-extract`, `@emnapi/*`) are "missing" by design on Windows — ignored.

Prisma schema last commits: money `0c61069f` (2026-12-16), operation `553f3ec2` (2026-10-24), gateway `97ee43d0` (2026-11-14). Generated client currently present in all three `node_modules`.

**⚠ Finding — `ignore-scripts=true` in all three service `.npmrc` files.** `npm ci` deletes `node_modules` (including the generated `.prisma/client`) and will **not** run `postinstall`/`prisma generate`, contrary to the order's assumption. After `npm ci` each service needs an explicit local `npx prisma generate` (offline codegen, no DB access) — requested as a separate approval item (E).

## 5. Deviations during this dry-run

1. **Accidental lockfile write (corrected).** While probing root drift I ran `pnpm install --frozen-lockfile --offline --lockfile-only`, which modified tracked `pnpm-lock.yaml` (it was clean before; mtime proved no earlier edit). Restored with `git restore --source=HEAD -- pnpm-lock.yaml` (single file); verified `git diff --quiet HEAD` clean and `git status` empty for it. `package.json` untouched; no other file affected. The root drift conclusion above came from comparing `node_modules/.pnpm/lock.yaml` with the repo lockfile instead.
2. `git fetch --prune` removed 6 remote-tracking refs (expected side effect): `chore/fix-lint-warnings`, `feat/locale-first-visit-defaults`, `feat/reseller-architecture`, `feat/usage-meter-page`, `feat/workbench-landing-after-signin`, `fix/consent-buttons-accept-reject`.
3. `temp-favicon` is not on disk but is still registered/locked (`initializing`) — a stale lock.

## 6. Proposed approval items (nothing executed)

- **(A)** Remove 7 worktrees (no `--force`): #2 #3 #4 #5 #6 #7 #8 — after Davin confirms Antigravity (#3 #4) and Codex (#2) are not using them.
- **(B)** `git branch -d` the 34 branches in §3a (3 only after their worktrees are removed).
- **(C)** `npm --prefix <service> ci` for money-service, operation-service, railway-gateway; root needs nothing.
- **(D)** NEEDS_REVIEW items default to LEAVE untouched unless Davin names them (notably `feat/reseller-architecture`, the six `95b378af` branches, `docs/waiting-on-node-dec-2026-release`, `temp-favicon` stale lock).
- **(E)** (new) After each `npm ci`, run `npx prisma generate` in that service (ignore-scripts=true skips it).

---

## 7. EXECUTION RESULTS (Step 2, 2026-12-19) — approved by Davin (A, B, C+E; D = none named)

Terms: no `--force`, no `-D`, no pull/commit/push, root `node_modules` untouched. (D) placeholder not filled → all NEEDS_REVIEW items left untouched.

### 7a. Worktrees — `git worktree remove <path>` (no `--force`), all exit 0

| Worktree                                                | Time | Folder gone from disk?                                              |
| ------------------------------------------------------- | ---- | ------------------------------------------------------------------- |
| `<HOME>/.codex/worktrees/claude-collaboration-docs/...` | 17s  | yes                                                                 |
| antigravity `commit_and_push_files`                     | 12s  | yes                                                                 |
| antigravity `summarize_trading_agents_repo`             | 10s  | yes                                                                 |
| `D:/SaaS Project/trading-alerts-saas-codex-nestjs`      | 542s | **NO — orphan dir left (4 entries; contains `operation-service/`)** |
| `.claude/worktrees/dazzling-chebyshev-8e15ff`           | 645s | **NO — orphan dir left (2312 entries)**                             |
| `.claude/worktrees/sec-below-gate`                      | 560s | **NO — orphan dir left (7063 entries)**                             |
| `.claude/worktrees/vigilant-yonath-184cdc`              | 35s  | yes                                                                 |

All 7 are deregistered from git (`git worktree list` now: main, `temp-favicon` [locked, untouched], `youthful-almeida-c498fa` [untouched]). Git removed the tracked content but left ignored/untracked leftovers (likely build output / `node_modules`) in 3 folders; per the order no `rm -rf` fallback was used. **Removed: 7 (4 fully, 3 with orphan dirs). Kept: 3.**

### 7b. Branches — `git branch -d` x34, **34 deleted, 0 failed** (no `-D` needed). Local branches: 54 → 20 remaining (`main`, 2 `backup/*`, `codex/nestjs-security-audit-verification-backup`, `feat/reseller-architecture`, 4 NEEDS_REVIEW `[gone]`/unmerged-or-squash, `feat/disbursement-payout-settings`, 6 x `95b378af` claude/\*, `docs/waiting-on-node-dec-2026-release`, `commit_and_push_files`, `summarize_trading_agents_repo`, `claude/youthful-almeida-c498fa`).

### 7c. Dependencies — `npm --prefix <svc> ci --no-audit --no-fund`, then `npm --prefix <svc> run prisma:generate`

| Service           | `npm ci`                 | `prisma:generate`              | Smoke                                                    |
| ----------------- | ------------------------ | ------------------------------ | -------------------------------------------------------- |
| money-service     | exit 0, 949 pkgs, 1412s  | exit 0 (Prisma Client v7.10.1) | marker 21:17, `.prisma/client` present, typescript 6.0.3 |
| operation-service | exit 0, 1071 pkgs, 1518s | exit 0 (v7.10.1)               | marker 21:42, client present, typescript 6.0.3           |
| railway-gateway   | exit 0, 787 pkgs, 1147s  | exit 0 (v7.10.1)               | marker 22:01, client present, typescript 6.0.3           |

Only deprecation warnings (glob, uuid, opentelemetry) — no errors. No DB commands, builds or deploys were run (tsc/lint/tests not run — out of scope of this order).

### 7d. Post-check

- `git status --short --branch`: `main...origin/main [behind 3]` (not pulled). No tracked lockfile/`package.json` change; tracked-modified count = 18, same as at session start (existing WIP preserved). Only new file: this handoff (untracked).

### 7e. Remaining NEEDS_REVIEW / open items

`temp-favicon` (stale locked entry), `youthful-almeida-c498fa` (dirty 979), `feat/reseller-architecture`, 4 unmerged/squash-merged `[gone]` branches, `feat/disbursement-payout-settings`, 6 x `95b378af` branches, `docs/waiting-on-node-dec-2026-release`, the 2 Antigravity branches, 3 orphan dirs (§7a). **Computer 2:** realign `.git` and reinstall deps there separately (not Syncthing-synced).

### 7f. Orphan directory removal (approved by Davin after top-level listing)

Pre-check: 3 orphan dirs held 0 files (only empty dirs and junctions), no `.env*`; all 4,784 junctions pointed inside their own folder. Removed with a .NET walk that deletes junctions as links (never followed) and non-recursive `Directory.Delete` on empty dirs (aborts on any file; no `rm -rf`). Results: `trading-alerts-saas-codex-nestjs` (1 junction, 4 dirs), `dazzling-chebyshev-8e15ff` (2313 dirs), `sec-below-gate` (4783 junctions, 2281 dirs) — all gone, 0 errors. Main checkout `node_modules`/`seed-code` verified intact; no lockfile change. §7a/§7e orphan-dir items are now resolved.
