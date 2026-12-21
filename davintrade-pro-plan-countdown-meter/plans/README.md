# PRO Countdown Meter — Build Plans

Design: [`../pro-plan-countdown-meter-architecture-design.md`](../pro-plan-countdown-meter-architecture-design.md) (approved by Davin on 2026-12-21, v2, OD-7 = no, OD-8 = option Y). Plans 1 to 3 build **Phase 1** (built and committed on branch `feat/pro-countdown-meter`). Plan 4 builds **Phase 2** (top-up history, design §6) and Plan 5 builds **Phase 3** (push; its own design is [`../pro-plan-countdown-meter-phase-3-push-design.md`](../pro-plan-countdown-meter-phase-3-push-design.md)). Davin approved Plans 4 and 5 on 2026-12-21 (including the two operation-service files of Plan 5) and they are built and committed on the same branch; nothing is open to users yet (see the latest entries of `.claude/state/current-state.md` for what Davin has to do first).

| #   | Plan file                                                                                            | Work units       | Touches                                                                                                | Needs first              |
| --- | ---------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------ | ------------------------ |
| 1   | [`2026-12-21-pro-countdown-1-hourly-plan-check.md`](2026-12-21-pro-countdown-1-hourly-plan-check.md) | WU-0 ⚠          | `money-service/src/crons/` only                                                                        | —                        |
| 2   | [`2026-12-21-pro-countdown-2-core-and-route.md`](2026-12-21-pro-countdown-2-core-and-route.md)       | WU-1, WU-2       | `lib/billing/pro-countdown/`, `app/api/usage/pro-countdown/`, their tests                              | Plan 1 merged            |
| 3   | [`2026-12-21-pro-countdown-3-ui-page-i18n.md`](2026-12-21-pro-countdown-3-ui-page-i18n.md)           | WU-3, WU-4, WU-5 | `components/usage/`, `app/usage/page.tsx`, the 20 dictionaries, `e2e/tests/`                           | Plan 2 merged            |
| 4   | [`2026-12-21-pro-countdown-4-top-up-history.md`](2026-12-21-pro-countdown-4-top-up-history.md)       | P2-1, P2-2, P2-3 | `lib/billing/pro-countdown/top-ups.ts`, `components/usage/`, `app/usage/page.tsx`, the 20 dictionaries | Plan 3                   |
| 5   | [`2026-12-21-pro-countdown-5-push.md`](2026-12-21-pro-countdown-5-push.md)                           | P3-1 to P3-6 ⚠  | `operation-service/src/realtime/`, `operation-service/src/outbox/`, `hooks/`, `components/usage/`      | Plan 3 (Plan 4 optional) |

Plan 1 changes when users lose PRO access (approved as OD-1 and OD-8), so it is its own change and **Davin merges and deploys it first**: a monolith that is live before the new schedule would show an expected switch-off time earlier than the real one. The Executor never deploys. Plan 5 changes operation-service, which deploys on its own: deploy it before the monolith (either order is safe).

## Commands used throughout (PowerShell)

| What                             | Command                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| One monolith test file           | `Set-Location D:\SaaS; npx.cmd jest <path> --coverage=false` (the root config forces coverage thresholds; partial runs fail without the flag)     |
| A test under another time zone   | `$env:TZ='Asia/Bangkok'; npx.cmd jest <path> --coverage=false; Remove-Item Env:TZ`                                                                |
| One money-service spec           | `Set-Location D:\SaaS\money-service; npx.cmd jest <path>` (add `--moduleFileExtensions ts js json` only on a checkout that still has stale `.js`) |
| One operation-service spec       | `Set-Location D:\SaaS\operation-service; npx.cmd jest <path>` (no coverage forced; its `src` has no stale compiled files)                         |
| Types                            | monolith `npx.cmd tsc --noEmit` from `D:\SaaS`; money-service `npx.cmd tsc --noEmit` from `D:\SaaS\money-service`                                 |
| Lint changed files               | `npx.cmd eslint <files>` from `D:\SaaS`                                                                                                           |
| Format check, changed files only | `npx.cmd prettier --check --end-of-line auto <files>` from `D:\SaaS` (never `--write` on a directory)                                             |

## Checkout traps

- **Stale compiled files shadowed money-service sources (fixed 2026-12-21).** `money-service/src` held untracked `*.js` and `*.js.map` files from an old `tsc` run into `src` (the build writes to `dist`), and that service's Jest config lists `js` before `ts`, so specs loaded old code. Davin approved deleting them: the 34 in `src/crons`, then the other 402 (each had a `.ts` or `.js` sibling, none was tracked, nothing referenced them). The whole suite now passes without `--moduleFileExtensions`. If a checkout still has such files (another machine), delete the untracked `*.js`/`*.js.map` under `money-service/src` after checking each has a sibling; until then keep the flag. CI runs on a clean checkout and needs no flag.
- **CRLF checkout.** Use `--end-of-line auto` with Prettier. Never `git stash`.
- **i18n coverage scan.** `__tests__/lib/i18n/compulsory-translation-coverage.test.ts` counts every string literal in every file the `/usage` page imports. `days` and `hours` are dictionary keys left untranslated in 6 languages, so new code uses only the singular unit names `month`, `day`, `hour`, `minute`, `second` as string literals (those are translated or not keys).

## Session protocol

- Commit, push and deploy only when Davin asks (`CLAUDE.md` §5). Every task ends with a **checkpoint** (a gate to run), not a commit. If Davin asks for commits, stage only the listed paths with `git add -- <paths>`.
- A plan has 3+ steps, so copy its task list into `.claude/state/active-tasks.md` (gitignored) and tick items as they are verified (`.claude/protocols/session-lifecycle.md`, "Track").
- Close each plan's session with the entry described in its last task (`session-lifecycle.md`, "Close").
- Money, auth, secrets and CORS: nothing here touches them except Plan 1's approved schedule change and Plan 5's two operation-service edits (the outbox consumer and the realtime gateway), which need Davin's explicit sign-off. If a step seems to need more, stop and ask Davin.
- The Executor never enters login credentials, so the browser-level checks in Plan 3 are written for Davin to run.
