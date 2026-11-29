# Handoff: 2026-11-29-terminal-chart-phase2c-review-and-verify / Phase 2C

Date: 2026-11-29, Asia/Bangkok
From / to: Claude Code (Independent Reviewer and Verifier) to Davin (Owner) and Antigravity (Advisor)
Task / order: [Architecture and plan](../architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md) §5 Phase 2C;
Davin's authorization of 2026-11-29 (F2, F4 and the short-channel limit accepted; review and verification only; no
commit, push, merge or deploy). Follow-up authorization the same day: redact finding 1, mark 2C `PASS`, branch,
commit the manifest, push and open a pull request; no merge, no production deploy.
Phase/session: Milestone 4 of 4
Source: `D:\SaaS Project\trading-alerts-saas-public`, branch `main`, head
`5dde9d779303cf521e8685216def3d65b8cc95fc` (equal to `origin/main` as last fetched; no fetch in this session). Chart
work was uncommitted during the review.
Review snapshot: SHA-256 table at the end.

**Review verdict: `APPROVE`** (code and tests). No blocking defect found. The one pre-commit document item (finding 1)
is resolved.

Status: reviewed and verified; for commit on `feat/terminal-chart-ohlcv-db-feed` and a pull request to `main`.
Merge and deploy are not authorized.

## Needs from Davin

Review the pull request and its checks, then decide the merge. **Merging to `main` is deploying.**

## Entry checks

| Check                 | Result                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pwd`, branch, head   | Repository root, `main`, `5dde9d77`                                                                                                                    |
| `git status`          | 702 dirty or untracked paths at start (534 of them in `Racoon Meme/`)                                                                                  |
| Recorded SHA-256      | **16 of 16 code and test files match** the latest handoff that recorded each                                                                           |
| Head since Phase 2B.2 | Moved from `6827b0e5` to `5dde9d77` (supply-chain pull request 547). Its 10 files include no chart file; the nine supply-chain files are now committed |
| Preserved paths       | All 702 paths have the same SHA-256 after verification; checkpoint, `CLAUDE.md`, `AGENTS.md` unchanged; no change under `seed-code/`; stash list empty |

## Changed and verified

The review wrote only this file. The later document edits are under "After the review". See "Deviations" for one build
side effect that was put back.

### Full verification

All commands ran from the repository root, Windows 10, Node 24.22.3, pnpm 10.34.9, in the working tree (HEAD plus the
uncommitted changes). No excluded path holds TypeScript or JavaScript that the app or Jest loads.

| Command                                                 | Exit | Pass / fail / skip                                                    | Time  | Evidence / limitation                                                        |
| ------------------------------------------------------- | ---- | --------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------- |
| `npx tsc --noEmit`                                      | 0    | pass                                                                  | 14 s  | Does not type-check tests                                                    |
| `npm run lint`                                          | 0    | 0 errors, 5 warnings                                                  | 51 s  | Warnings are in 4 files this work did not change. Does not lint `__tests__/` |
| `node scripts/agents/check-operating-docs.mjs`          | 0    | `PASS: 53 operating documents checked`                                | <1 s  | State docs were not changed by this session                                  |
| `npm run test:ci`                                       | 0    | Suites: **653 passed**, 0 failed, 2 skipped (655)                     | 603 s | Tests: **22,057 passed**, 0 failed, 31 skipped (22,088). Skips are not named |
| Jest, chart scope (below), `--coverage=false`           | 0    | 19 suites, **443 passed**, 0 failed, 0 skipped                        | 41 s  | Confirms no chart-related test is among the skips                            |
| `pnpm run build` (`prebuild` ran, then `next build`)    | 0    | Compiled successfully                                                 | 454 s | Local build with local env files, not Vercel's                               |
| `npx prettier --check --end-of-line auto` (16 TS files) | 0    | pass                                                                  |       |                                                                              |
| Pattern scan of the 23 chart files                      | n/a  | No IPv4, Railway proxy host, credentialed URL, key, e-mail, user path |       | Pattern scan only; finding 1 was found by reading                            |
| Relative links in the chart documents                   | n/a  | All targets exist                                                     |       | One target was not in the repository; removed (finding 1)                    |

Chart scope: `__tests__/hooks/use-ohlcv-db-feed.test.ts`, `__tests__/api/market-data`, `__tests__/components/charts`,
`__tests__/components/workspace/trading-workspace-chat.test.tsx`,
`__tests__/lib/db/market-data-v6-select-guard.test.ts`, and in `__tests__/lib/i18n/`
`route-handlers-and-dictionaries` and `compulsory-translation-coverage`.

Build messages, none from a chart file: Turbopack `workerThreads` disabled on this Node version; the `middleware`
file convention is deprecated; 87 + 87 "Dynamic server usage" lines logged by the session and appearance `catch`
blocks during static generation (not compared with a build of the base commit).

### Bundle size

| Measure                                  | Size       | Threshold (`.github/workflows/bundle-monitor.yml`) |
| ---------------------------------------- | ---------- | -------------------------------------------------- |
| `.next` without `.next/cache` (shipped)  | **170 MB** | under 200 MB target; 300 MB critical               |
| `.next/cache` (build cache, not shipped) | 288 MB     | not counted                                        |

Measured with `du -sm` on Windows; CI measures on Linux. Built output: `/api/market-data/ohlcv` is a dynamic (`ƒ`)
route. In `.next/static`: 0 chunks contain `localhost:5001`, `NEXT_PUBLIC_MT5_WS_URL` or the old socket hook's
error text; the new feed's text is in 1 chunk. No local env file defines `NEXT_PUBLIC_MT5_WS_URL`.

## Review findings

### Invariants (plan §3 and §4)

| Invariant                             | Result | Evidence                                                                                                       |
| ------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| 401 fail-closed                       | Met    | `route.ts:61-64`; four session shapes tested, database not read                                                |
| FREE and PRO parity                   | Met    | No tier check in the route; PRO-only channel and news markers unchanged                                        |
| Explicit Prisma `select`              | Met    | `route.ts:76-88`; select guard covers the route                                                                |
| UTC timestamps as the channel route   | Met    | Both pass `timestamp` through (`ohlcv-validation.ts:93-100`; channel route maps `row.timestamp`)               |
| Strictly ascending, finite, sane bars | Met    | `ohlcv-validation.ts:67-103`                                                                                   |
| `Cache-Control: private, no-store`    | Met    | `route.ts:47-55`, on every status                                                                              |
| No dictionary imports                 | Met    | Imports read; `route-handlers-and-dictionaries` passes                                                         |
| No price socket in DB mode            | Met    | Nothing imports `use-ohlcv-socket`; build check above. The alert-marker socket to `operation-service` remains  |
| Step 0 stacking                       | Met    | `z-[15]` on both overlays (`trading-chart.tsx:535,546`), below the `z-20` badge and Free banner                |
| `hold-chart-view.ts` race safety      | Met    | Remembered view until the next frame (`:59-80`); tested on the real library, both orders                       |
| PR 542 non-regression                 | Met    | `linkTimeScales.ts` and `drawing/` unchanged; `rightOffset` 12/36 kept; news lines recompute `x` at each paint |
| Overlay `limit=900` accepted          | Met    | Channel route and `operation-service`'s tracked schema both cap at 1000                                        |
| No secrets or infra addresses         | Met    | Scan above                                                                                                     |

### Findings

None blocks the code. Finding 1 (documents) is resolved; 2 to 5 stay open (the review changed no code).

| #   | Severity                         | Where                                                                                                                                                            | Trigger and consequence                                                                                                                                                                                             | Correction                                                                          |
| --- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1   | Medium (documents), **resolved** | [Advisor brief](2026-11-28-terminal-chart-no-candles-advisor-brief.md) §5 Option A; [plan](../architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md) §3.2 C | Two passages held security detail that does not belong in this public repository.                                                                                                                                   | Both now say only that a security sign-off is required.                             |
| 2   | Low                              | `hooks/use-ohlcv-db-feed.ts:90,184-188`; `route.ts:63,68,110`; shown at `trading-chart.tsx:551`                                                                  | A first load that fails shows English detail (for example `Unauthorized`) under the translated heading, on compulsory pages in all 19 locales. The old socket errors were English too.                              | Later: drop the detail line, or key it in 19 dictionaries.                          |
| 3   | Low (from reading, not observed) | `hooks/use-ohlcv-db-feed.ts:144,160-161`; `lib/charts/cycle-refresh.ts:21-24`                                                                                    | If the browser timer fires a few milliseconds before `Date.now()` reaches the check instant, the next due time is that same instant and a second request follows at once. At most one extra read per slot per pane. | Later: compute the next due time from a few seconds after `startedAt`, with a test. |
| 4   | Low                              | `app/api/market-data/ohlcv/route.ts`                                                                                                                             | No OpenAPI document under `docs/open-api-documents/` (the channel route has some). No CI check fails on this as far as the workflow path filters show.                                                              | Add one if the inventory is meant to be complete.                                   |
| 5   | Nit                              | `trading-chart.tsx:539`; test names in `trading-chart.test.tsx`                                                                                                  | Spinner still says "Connecting to live data..." and some test names still say "socket". The footer's "via WebSocket" text is hidden everywhere today.                                                               | Later copy change (19 dictionaries).                                                |

Not listed again: F2, F4 and the short-channel case (accepted by Davin); no visible data age and no retry button
([Phase 2B handoff](2026-11-29-terminal-chart-phase2b-client-feed.md), open items 3 and 4); no rate limit on the
route (same as the channel route).

## Clean commit manifest

**24 paths.** Stage them by name; do not use `git add -A` or `git add .`.

```text
app/api/market-data/ohlcv/route.ts
lib/charts/ohlcv-validation.ts
lib/charts/cycle-refresh.ts
lib/charts/hold-chart-view.ts
hooks/use-ohlcv-db-feed.ts
hooks/use-ohlcv-feed.ts
components/charts/trading-chart.tsx
components/charts/mtf/useMtfOverlay.ts
__tests__/api/market-data/ohlcv.test.ts
__tests__/hooks/use-ohlcv-db-feed.test.ts
__tests__/components/charts/trading-chart.test.tsx
__tests__/components/charts/use-mtf-overlay.test.tsx
__tests__/components/charts/mtf-stacked-charts.test.tsx
__tests__/components/charts/ask-ai-button.test.tsx
__tests__/components/workspace/trading-workspace-chat.test.tsx
__tests__/lib/db/market-data-v6-select-guard.test.ts
docs/architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md
docs/handoffs/2026-11-28-terminal-chart-no-candles-advisor-brief.md
docs/handoffs/2026-11-28-terminal-chart-phase1-step0-and-checks.md
docs/handoffs/2026-11-29-terminal-chart-phase2a-ohlcv-api.md
docs/handoffs/2026-11-29-terminal-chart-phase2b-client-feed.md
docs/handoffs/2026-11-29-terminal-chart-phase2b1-m5-limit.md
docs/handoffs/2026-11-29-terminal-chart-phase2b2-overlay-limit-and-pan-hold.md
docs/handoffs/2026-11-29-terminal-chart-phase2c-review-and-verify.md
```

`hooks/use-ohlcv-socket.ts` is unchanged and stays in the repository (no importer now; kept for Phase 4).

**Excluded: every other dirty or untracked path.**

| Excluded                                                                                                                                                                                     | Note                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| The nine supply-chain files (`.github/workflows/nestjs-services-ci.yml`; `package.json` and `.npmrc` in `money-service/`, `operation-service/`, `railway-gateway/`; the two `nixpacks.toml`) | Already committed in pull request 547; clean now. Must not reappear in the chart commit                   |
| `docs/handoffs/2026-11-28-supply-chain-wave2-nestjs.md`                                                                                                                                      | Now tracked, with an uncommitted "After the merge" edit written by another session during this one        |
| `docs/handoffs/2026-11-28-supply-chain-wave0-wave1.md`                                                                                                                                       | Untracked, supply-chain work                                                                              |
| `.claude/state/waiting-on.md`                                                                                                                                                                | Handle separately: its uncommitted chart note predates Step 0 and still says the overlay has no `z-index` |
| `davintrade-zoom-bird-eye-view-only/`, `davintrade-recent-works/` (untracked parts)                                                                                                          | Not chart work                                                                                            |
| `backend-stack-c/` (15 paths), `docs/STACK-D-BUILD-ROADMAP.md`, `docs/runbooks/` (3), all other `docs/handoffs/` entries from 2026-11-10 to 2026-11-26                                       | Stack C and Stack D work                                                                                  |
| `Racoon Meme/`, `frontend/`, `mql5-indicators/`, `davintrade-economic-calendar-mt5-pipeline/`, `davintrade-node-issue-and-git-sync-bw-2-machines/`, `davintrade-openrouter-security/`        | Not chart work                                                                                            |
| `next-env.d.ts`                                                                                                                                                                              | Every local build rewrites its quote style; never include that                                            |

## Post-deploy smoke test for Davin

Only after the merge and deploy are authorized and done. The chart needs no migration, flag or new environment
variable. Rollback: revert the merge.

**Expect old candles.** The newest bars seen in `<PROD_DB>` were 2026-11-26 (M15 19:15 UTC, M5 19:20 UTC; Phase 1
Check (b)). Unless the collector has resumed, those are the latest candles, and that is not a chart fault.

Open DevTools (Console and Network) first.

`davintrade.app/free`, signed in as a FREE user:

- [ ] Candles in both panes (M15 and M5), with price and time axes.
- [ ] `/api/market-data/ohlcv` answers 200 for `M15&limit=300` and `M5&limit=900`, with
      `Cache-Control: private, no-store`.
- [ ] No request to `localhost:5001` and no CSP violation naming it. (A Socket.IO connection to
      `operation-service` for alert markers is expected.)
- [ ] No `/api/market-data/channel` request; the upgrade banner and its link work.

`davintrade.app/terminal`, signed in as PRO:

- [ ] M5 Overlay OFF: candles in both panes.
- [ ] M5 Overlay ON: three lines on M15; the channel request has `limit=900`. Count its points with non-null values:
      fewer than the candle history means the accepted short-channel limit applies.
- [ ] For the same `time`, the last M5 bar and the last channel point agree (UTC).
- [ ] News lines stand at their UTC event times, right of the last candle.
- [ ] Padlock TF: scrolling one pane moves the other to the same time while the view is inside the data.
- [ ] Expected limits: panes out of step when the view reaches left of the oldest bar (F4); M5 shows less than M15 on a
      375 px screen (F2).

Either page:

- [ ] Switch the tab away across a time 90 s past a 5-minute boundary: no request while hidden, one per pane on return.
- [ ] Signed out, `/api/market-data/ohlcv` answers 401.
- [ ] Vercel runtime logs show no `GET /api/market-data/ohlcv error`.

**Only once the market is open and the collector runs:** scroll back in history, wait over two refreshes, and confirm
the view does not move; at the newest bar, confirm it follows. With no new data this cannot be tested.

The monolith serves the candles. The repository records `MIGRATE_MARKET_DATA_CHANNEL=true`
([archive note](../../.claude/architecture/details/database-traps-archive.md)), so the overlay lines are expected to
come through `operation-service`. Neither the live variable nor the deployed service build was checked.

## Deviations

1. `pnpm run build` rewrote the two import lines of `next-env.d.ts` from single to double quotes. They were put back by
   hand (no `git checkout`); the SHA-256 equals the one recorded before the build. This is a write outside the allowed
   list. The build also regenerated ignored output (`.next`, generated Prisma clients, `tsconfig.tsbuildinfo`);
   `test:ci` wrote `coverage/`.
2. `docs/handoffs/2026-11-28-supply-chain-wave2-nestjs.md` changed during verification (modified 18:06 local). Its
   new content records a merge and deployments, so it is not build output. Left untouched. Whoever wrote it may share
   this checkout.
3. Beyond the order: the chart-scope Jest run, Prettier check, pattern scan, link check and build-chunk search.
4. Not done: no browser run in this session (the Phase 2B.2 harness evidence was not repeated), no signed-in or
   production check, no real database, and no mutation checks (they need code edits).
5. Subagents: 0. `.claude/state/**` was not written; the plan was not written during the review. No checkpoint saved (5-hour usage 14%).

## After the review (Davin, 2026-11-29)

- Finding 1: the two passages were replaced before either document was ever committed.
- Plan tracker: Phase 2C set to `PASS`. Prettier then reformatted the plan (table padding, emphasis marks, one code
  comment), as the pre-commit hook would have.
- `node scripts/agents/check-operating-docs.mjs` run again; the 16 code and test hashes are unchanged. The two document
  hashes below are updated.
- `tsc`, lint, Jest and the build were not rerun: no code or test file changed.

## Unconfirmed / found

- The plan's master tracker still shows 2B.2 "pending limit sign-off"; the owning agent updates it.
- The brief says its `waiting-on.md` entry is uncommitted; that stays true if `waiting-on.md` is left out.
- Line-touch alerts (Phase 3) and live ticks (Phase 4) are untouched.
- Nothing merged or deployed to production; no migration or flag changed.

## Next action and ownership

**Davin + Antigravity:** review the pull request and let CI finish (the `main`-only production-migrations check is
already expected to fail `24/25`). Merge only on Davin's word, then run the smoke test above. Shared state files are
for the owning agent to update.

## Review snapshot (SHA-256, 23 files reviewed; this file excluded)

```text
7e6f67efa9605eb87e98a7821ad99d44437526b6e9bd463789016eb2696e9424  app/api/market-data/ohlcv/route.ts
5cf51a45bd1c6ff19dbe34a9af8e6b2f6b56c0e9ce7313d45f100dcb5f6f98dc  lib/charts/ohlcv-validation.ts
1f6b13e9203f90135f80d93d69aa8a3907b121719ffdc05ed5b9a741bb5ef101  lib/charts/cycle-refresh.ts
8a2025ebda249915d27536ec873ec68d4260a328deb1b303a336bc80694e8dd8  lib/charts/hold-chart-view.ts
03d0d70a808adbe5898ffbdb2b35505137381a54cd14ff9f50c634b3b6eb7d1e  hooks/use-ohlcv-db-feed.ts
2eb990600510eedfd50b5705743f7963922532683e9c9f361c0ec5425a5e5f91  hooks/use-ohlcv-feed.ts
ac4f27e01ebed2dc19ab990df893e21788833d4cb09b0a876e828630b1c6ae88  components/charts/trading-chart.tsx
a14e62b08fcbadc1db4b10b55b0ab4f831b29c6a9db27a9bdcd26dec3a288dd0  components/charts/mtf/useMtfOverlay.ts
77d1b7b4208646cdf2130414d170845f7d478d7fb8f57e7375eb866fbc7631de  __tests__/api/market-data/ohlcv.test.ts
2f18844099a2e52026ee0898ec0c62d07331a8c39c6b6b7e3e25783fcc582d8e  __tests__/hooks/use-ohlcv-db-feed.test.ts
03a1a2c2ae2506c3c190cad15ddb8fdcb040bce33fd9d5faf8d04f360bff3474  __tests__/components/charts/trading-chart.test.tsx
27bfe7a2f1632bd6bdf8ea330197cf85fd96d7d4ae9fd8cbe30acdf651f79ebb  __tests__/components/charts/use-mtf-overlay.test.tsx
dea8a1c129d6a3a70dc98022c33fab80312cd876a3022eadb1eef18126d28ebc  __tests__/components/charts/mtf-stacked-charts.test.tsx
4037c70de1eff50455b3f6c6350e4b1d00a40e9260c754ed9da9e5402f4bd5e7  __tests__/components/charts/ask-ai-button.test.tsx
10de2c460e158c30684c0376a4677a849f02aa3e59f2b842ecbc816e0dede9d1  __tests__/components/workspace/trading-workspace-chat.test.tsx
fa2df026bbda298832cdb2bfc04319fed74262220c2e35b196193224d233aa54  __tests__/lib/db/market-data-v6-select-guard.test.ts
715fd3a8433f8b34447286da6b7228ec217c27787f7377f54c198e2ab7e6b6ea  docs/architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md
85c3d8388252b568ce895f31518c520b3cac0a6c6c2e8273c8d2c1701477c58e  docs/handoffs/2026-11-28-terminal-chart-no-candles-advisor-brief.md
4fb54bb519ef389eb0222aa1357c2ab0ac6c2d376d2bec12a5ec67e0f7269c04  docs/handoffs/2026-11-28-terminal-chart-phase1-step0-and-checks.md
db03c60dcee4599a94ce46dc014fbbf4a1c752f4c2b7cc4af8b04f1cb51a9a5e  docs/handoffs/2026-11-29-terminal-chart-phase2a-ohlcv-api.md
e13f7926252452d5bb6a7c71aefb64bcc9028daf7412114575b4d84a720b320e  docs/handoffs/2026-11-29-terminal-chart-phase2b-client-feed.md
ff95f1a6efabfe41cbf1bbdb09cd933287ab1ec7604b019111a003be2ff4e57a  docs/handoffs/2026-11-29-terminal-chart-phase2b1-m5-limit.md
f8fa93d9f5da7e9e1f4ed5de5b66abc07b2e05994fae1fd6794981c98dffe9fa  docs/handoffs/2026-11-29-terminal-chart-phase2b2-overlay-limit-and-pan-hold.md
```
