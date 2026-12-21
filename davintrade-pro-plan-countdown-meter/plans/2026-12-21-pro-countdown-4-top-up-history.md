# PRO Countdown Top-up History (Phase 2: P2-1 to P2-3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show, under the meter, a permanent list of the Reseller codes the user redeemed (when, how many days, the last four characters), read from the `ResellerCode` rows that already exist, with no migration.

**Architecture:** A `server-only` read (`top-ups.ts`) selects three columns of the user's own `REDEEMED` codes and reduces each row at once to `{ redeemedAt, dayCount, codeLast4 }`, so the full code never leaves the module. The server page reads it in its existing `Promise.all`, fail-soft, and renders a client component under the meter for an `ACTIVE` snapshot only. When the Phase 1 hook sees time added it calls the page's existing guarded `router.refresh()`, so the new row appears without a reload.

**Tech Stack:** TypeScript 6, Next.js 16.5.1 (server page, client component), Prisma (non-market client), `Intl` through the existing format helpers, Jest 29 with Testing Library 14.

**Spec:** `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-architecture-design.md` — §6 (Phase 2), §8, §9, §11 (the Phase 2 row), §14.2 (AD-19); decisions AD-20 to AD-24 below.

**Prerequisite:** Phase 1 (Plans 1 to 3) is committed on `feat/pro-countdown-meter`. This plan builds on `lib/billing/pro-countdown/*`, `components/usage/*` and the page change from Plan 3.

## Global Constraints

- **Row shape is exactly** `{ redeemedAt: string (ISO-8601), dayCount: number, codeLast4: string }`, keys listed in `TOP_UP_ROW_KEYS`. Nothing else crosses to the page or the browser: no code, reseller handle, `resellerId`, batch, contract, price, row id or country.
- **The read is exactly** `prisma.resellerCode.findMany({ where: { redeemedByUserId: userId, status: 'REDEEMED' }, orderBy: { redeemedAt: 'desc' }, take: 50, select: { redeemedAt: true, durationDays: true, code: true } })`. `TOP_UP_HISTORY_LIMIT = 50`. `code` is read only inside `top-ups.ts` and reduced in the same function.
- **Last-four rule:** `code.slice(-4)`, the rule `lib/reseller/redeem.ts` already writes into the outbox payload (`codeLast4`). Do **not** edit `redeem.ts` (a money flow): repeat the rule and pin it with a source-guard test.
- **Audience and switches:** shown only for an `ACTIVE` snapshot (a Reseller-code plan), behind the same `PRO_COUNTDOWN_ENABLED` switch as the meter. A failing read hides the block; the page never fails because of it.
- **Keys:** 5 new keys `usage.pro_time.history_title`, `history_amount`, `history_code`, `history_empty`, `history_note` in **all 20 dictionaries** (`en-US`, `en-GB` and 18 translations, `ms-MY` included). Translations are drafts no native reader has seen (Davin skipped the translation review on 2026-12-21).
- **Literals:** use only the singular unit names as string literals (`day`), as in Plan 3, and never the literal `days` (so the row field is `dayCount`, not `days`; `types.ts` is in the page's import graph and `days` is an untranslated dictionary key in 6 languages): the compulsory-translation scan counts every literal in files the `/usage` page imports. Every word the user reads comes from `labels`.
- **Not included:** the PRO end date after each top-up. It is not stored per redemption, and rebuilding it is approximate whenever support has edited a date; exact values would need a nullable column written inside the redemption transaction, which is a migration and a change to the redeem money flow (its own order). Showing the list to users whose code plan has ended is a later, separate choice (design §6).
- **No migration, no money or auth change.** Checked while planning: every `REVOKED` write in `money-service/src/reseller` filters `ACTIVE` or `PENDING_PAYMENT` codes (settlement refund, contract termination, the cron, a Stripe dispute), so a `REDEEMED` row never changes status and the list is stable.
- **Read the bundled Next.js guide before Task 3** (`CLAUDE.md`: Next.js 16.5.1 differs from what you know): find the Server Components page in `node_modules/next/dist/docs/` (use Glob) and heed any deprecation notice before editing the page.
- **Single test files:** `npx.cmd jest <path> --coverage=false` from `D:\SaaS`. **Commit only when Davin has said so for this plan;** each task ends with a checkpoint.

## Decisions taken (Davin's APPROVED is the review point; reverse any by saying so)

| ID        | Decision                                                                                                                               | Why                                                                                                           |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **AD-20** | Read the history in the page's `Promise.all` for every PRO page view when the switch is on, and show it only for an `ACTIVE` snapshot. | One indexed read (`redeemedByUserId`), no serial wait for code-plan users; users with no codes get zero rows. |
| **AD-21** | Repeat `slice(-4)` in `top-ups.ts` with a source-guard test against `redeem.ts`; do not import or edit `redeem.ts`.                    | Money and auth changes escalate; importing the redemption module also drags its dependencies into a read.     |
| **AD-22** | A client component formats the time with `useLocale().formatDateTime`; rows cross the boundary as ISO strings.                         | The user's own time zone and date format apply (the repo's i18n rule); AD-12.                                 |
| **AD-23** | The list is refreshed by the existing guarded `router.refresh()` when the hook sees time added; the client keeps no history state.     | The server stays the only source of truth; no ledger in the browser.                                          |
| **AD-24** | No new switch: `PRO_COUNTDOWN_ENABLED` covers the history.                                                                             | One feature, one switch.                                                                                      |

**⚠ NEEDS EXPLICIT SIGN-OFF (not covered by approving the plan):** the design asks to verify **Agreement clause 8.2** before showing the last four characters back to the owner. In the repo, "Clause 8.2" is the rule that the `reseller_*` SystemConfig keys (wholesale figures) never reach a public endpoint (`davintrade-reseller-program/reseller-architecture-design.md`, security rule); days and the last four characters of the user's **own** code are not among them, and both already appear in the redemption e-mail data and support records. The signed Agreement is not in the repo: Davin confirms before this ships.

## Review Focus

1. A user who redeemed more than 50 codes: only the newest 50, newest first, no crash (Task 1).
2. A row whose `redeemedAt` is null or unreadable is dropped, never shown as "Invalid Date" (Task 1).
3. Extra columns in what the database returns (id, `resellerId`, price) never reach the result, and the full code never appears in any serialized output (Task 1).
4. Right-to-left: the code characters keep their left-to-right order and the amount reads correctly in `ar` (Task 2).
5. A code-plan user with no rows (a plan set up by support): the empty message, never a blank card (Task 2).
6. The refresh fires once for added time, and not for a move under an hour, a move back, or a second addition inside 30 s (Task 3).
7. The read failing, the switch off, a FREE user, and a PRO user who is not on a code plan: no block, both meters unchanged, and no read for FREE or when the switch is off (Task 3).

---

### Task 1: The row type and the server read (P2-1)

**Files:**

- Modify: `lib/billing/pro-countdown/types.ts`
- Create: `lib/billing/pro-countdown/top-ups.ts`
- Test: `__tests__/lib/billing/pro-countdown/top-ups.test.ts` (`@jest-environment node`), `__tests__/lib/billing/pro-countdown/types.test.ts` (extend)

**Interfaces:**

- Consumes: `prisma` from `@/lib/db/prisma`.
- Produces:

```ts
// types.ts (client-safe)
export interface TopUpRow {
  redeemedAt: string; // ISO-8601
  dayCount: number;
  codeLast4: string;
}
export const TOP_UP_ROW_KEYS: readonly (keyof TopUpRow)[]; // ['redeemedAt', 'dayCount', 'codeLast4']

// top-ups.ts
import 'server-only';
export const TOP_UP_HISTORY_LIMIT = 50;
export function toTopUpRows(
  rows: ReadonlyArray<{
    redeemedAt: Date | null;
    durationDays: number;
    code: string;
  }>
): TopUpRow[];
export function readTopUps(userId: string): Promise<TopUpRow[]>;
```

- [ ] **Step 1: Write the failing tests.** In `types.test.ts` add `the top-up row key list is the three allowed keys`: `[...TOP_UP_ROW_KEYS]` equals `['redeemedAt', 'dayCount', 'codeLast4']`. In `top-ups.test.ts` mock `server-only` (`jest.mock('server-only', () => ({}))`) and `@/lib/db/prisma` (`resellerCode.findMany` as a `jest.fn`). Fixture code: `'DAVIN-ACME-7K3QWERT9X'`. Tests:
  - `reads only this user's redeemed codes, newest first, at most 50, with an explicit select`: `findMany` called with the exact object in Global Constraints; `TOP_UP_HISTORY_LIMIT` is `50`.
  - `reduces each row to redeemedAt (ISO), dayCount and the last four characters`: `toTopUpRows([{ redeemedAt: new Date('2026-12-21T07:03:00.000Z'), durationDays: 30, code: 'DAVIN-ACME-7K3QWERT9X' }])` equals `[{ redeemedAt: '2026-12-21T07:03:00.000Z', dayCount: 30, codeLast4: 'RT9X' }]`; a code of `'AB'` gives `'AB'`.
  - `never lets the full code, the handle or another column through`: the mocked `findMany` returns rows that also carry `id`, `resellerId`, `batchId` and `settledWholesalePriceUsd`; `readTopUps('u1')` gives rows whose `Object.keys` equal `[...TOP_UP_ROW_KEYS]`, and `JSON.stringify` of the result contains neither `'DAVIN-ACME'` nor `'7K3QWE'`.
  - `keeps the order it was given`: two rows in, the same two out in that order.
  - `drops a row with no readable redeemedAt`: a `null` and an `Invalid Date` row are removed, the valid one stays.
  - `lets a database failure reject` (the page catches it): `findMany` rejects, `readTopUps` rejects.
  - `repeats the last-four rule redemption writes to the outbox`: read `lib/reseller/redeem.ts` with `fs` and expect it to match `/export function codeLast4\(code: string\): string \{\s*return code\.slice\(-4\);/`.
- [ ] **Step 2: Run to see them fail.** `npx.cmd jest __tests__/lib/billing/pro-countdown/top-ups.test.ts __tests__/lib/billing/pro-countdown/types.test.ts --coverage=false`. Expected: FAIL (module and export missing).
- [ ] **Step 3: Add `TopUpRow` and `TOP_UP_ROW_KEYS` to `types.ts`**, then **implement `top-ups.ts`**: `toTopUpRows` maps in order, drops a row whose `redeemedAt` is null or not a valid date, and builds only the three keys; `readTopUps` is the `findMany` above followed by `toTopUpRows`.
- [ ] **Step 4: Run: PASS.** **Step 5: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; `npx.cmd eslint lib/billing/pro-countdown __tests__/lib/billing/pro-countdown`; Prettier check (`--end-of-line auto`) on the four files.

### Task 2: The component and the 5 keys in 20 dictionaries (P2-2)

**Files:**

- Create: `components/usage/top-up-history.tsx` (`'use client'`)
- Modify: all 20 files in `lib/i18n/dictionaries/`
- Test: `__tests__/components/usage/top-up-history.test.tsx`; `__tests__/lib/i18n/pro-time-keys.test.ts` (extend its key table from 9 to 14 keys)

**Interfaces:**

- Consumes: `TopUpRow` (Task 1); `formatAddedAmount(language, { unit: 'day', value })` from `./pro-countdown-format`; `fillTemplate` from `@/lib/ads/preview-format`; `useLocale()` (`language`, `formatDateTime`); `Card`, `CardContent`, `CardHeader`, `CardTitle`; `History` from `lucide-react`.
- Produces:

```ts
export interface TopUpHistoryLabels {
  title: string;
  amount: string /* {amount} */;
  code: string /* {last4} */;
  empty: string;
  note: string;
}
export function TopUpHistory(props: {
  rows: readonly TopUpRow[];
  labels: TopUpHistoryLabels;
}): React.JSX.Element;
```

| Key                             | English text                                                                        | Placeholders |
| ------------------------------- | ----------------------------------------------------------------------------------- | ------------ |
| `usage.pro_time.history_title`  | Top-up history                                                                      | —            |
| `usage.pro_time.history_amount` | {amount} added                                                                      | `amount`     |
| `usage.pro_time.history_code`   | Code ending {last4}                                                                 | `last4`      |
| `usage.pro_time.history_empty`  | No top-ups to show yet.                                                             | —            |
| `usage.pro_time.history_note`   | Each row is a Reseller code you redeemed. Its days were added to your PRO end date. | —            |

- [ ] **Step 1: Extend `pro-time-keys.test.ts`.** Add the 5 keys with their placeholder lists to its key table (`amount` for `history_amount`, `last4` for `history_code`). Run it: **expected FAIL** on all 20 files for the new keys.
- [ ] **Step 2: Write `top-up-history.test.tsx`** with the mocks of `pro-plan-countdown.test.tsx` (`@/lib/context/locale-context` with a mutable `mockLanguage` and a `formatDateTime` that returns `'YYYY-MM-DD HH:mm UTC'`) and English `LABELS` equal to the table. Rows: `[{ redeemedAt: '2026-12-21T07:03:00.000Z', dayCount: 30, codeLast4: '7K3Q' }, { redeemedAt: '2026-11-21T02:41:00.000Z', dayCount: 30, codeLast4: '9XPD' }]`. Tests:
  - `lists each top-up newest first as given`: two list items in that order; the first contains `2026-12-21 07:03 UTC`, `30 days added` and `Code ending 7K3Q`; the title and the note are shown.
  - `keeps the code characters left to right`: each last-four sits in a `bdi` element with `dir="ltr"` and its text equals `7K3Q`, `9XPD`.
  - `uses the singular unit for one day`: a row with `dayCount: 1` reads `1 day added`.
  - `shows the empty message and no list when there are no rows`: `rows={[]}` shows `No top-ups to show yet.`, no `list` role, and no note.
  - `ar: the amount takes its unit from Intl`: with `mockLanguage = 'ar'` the amount text does not contain the English word `days`.
- [ ] **Step 3: Run to see them fail.** `npx.cmd jest __tests__/components/usage/top-up-history.test.tsx --coverage=false`. Expected: FAIL (module missing).
- [ ] **Step 4: Implement the component.** A `Card` styled like the meter's (`bg-white dark:bg-gray-800`, `History` icon in the header). Rows are `<li>` elements of a `<ul>`; each shows the date (`formatDateTime(redeemedAt)`), the amount (`fillTemplate(labels.amount, { amount: formatAddedAmount(language, { unit: 'day', value: days }) })`) and the code line (split `labels.code` at `{last4}` and render the text before it, `<bdi dir="ltr">{codeLast4}</bdi>`, then the text after it; a template without the placeholder is rendered whole). The key of an item is `` `${redeemedAt}-${codeLast4}-${index}` ``. The empty state shows `labels.empty` and nothing else; otherwise `labels.note` closes the card in the muted style of the meter's note. Logical properties and `gap` only (right-to-left safe).
- [ ] **Step 5: Insert the English text** into `en-US.json` and `en-GB.json` (identical values), **then translate** into the 18 other files. Keep `{amount}` and `{last4}` exactly, and copy each language's own wording for "Reseller code" from that file's `reseller.*` or `redeem.*` keys rather than inventing a term (find them with `Grep` on the file). The amount reads like "30 days added" (a bare "+{amount}" cannot pass the translation scan, which wants a value that differs from English in every language).
- [ ] **Step 6: Insert mechanically** with a throwaway Node script in the scratchpad (not the repo), as in Plan 3 Task 1 Step 6: after the line containing `"usage.pro_time.aria_label"` in each file, add the 5 lines in the table's order, keeping the file's line endings (CRLF) and two-space indentation, each ending with a comma; then `JSON.parse` every file.
- [ ] **Step 7: Run.** `npx.cmd jest __tests__/components/usage/top-up-history.test.tsx __tests__/lib/i18n --coverage=false`. Expected: PASS (`pro-time-keys`, `dictionary-placeholders`, `compulsory-translation-coverage`).
- [ ] **Step 8: Checkpoint (no commit).** `npx.cmd tsc --noEmit`; `npx.cmd eslint components/usage __tests__/components/usage`; Prettier check on `top-up-history.tsx`, its test, and two dictionaries; `git diff --stat -- lib/i18n/dictionaries` shows 5 added lines in each of the 20 files.

### Task 3: Refresh on added time and the page wiring (P2-3)

**Files:**

- Modify: `components/usage/use-pro-countdown.ts`, `app/usage/page.tsx`
- Test: `__tests__/components/usage/use-pro-countdown.test.tsx` (extend), `__tests__/app/usage-page.test.tsx` (extend)

**Interfaces:**

- Consumes: `readTopUps` (Task 1), `TopUpHistory` and `TopUpHistoryLabels` (Task 2), `isProCountdownEnabled`, `isActiveSnapshot` (Plan 2/3).
- Produces: the block under the meter, and a guarded `router.refresh()` when the hook applies an `ADDED` end-date change.

Label mapping (the page builds `labels` from `dict`, English fallback as in the table of Task 2):

| `labels` field | Dictionary key                  |
| -------------- | ------------------------------- |
| `title`        | `usage.pro_time.history_title`  |
| `amount`       | `usage.pro_time.history_amount` |
| `code`         | `usage.pro_time.history_code`   |
| `empty`        | `usage.pro_time.history_empty`  |
| `note`         | `usage.pro_time.history_note`   |

- [ ] **Step 1: Write the failing hook tests** in `use-pro-countdown.test.tsx` (the existing harness: `mockRefresh`, `respondActive`, `advance`):
  - `refreshes the page once when time is added`: mount, answer the next re-sync with an end date 30 days later, advance 30 s: `mockRefresh` called once. Then answer with a further 30-day move and fire a `focus` event 6 s later: still called once (the 30 s guard).
  - `does not refresh for a move under an hour or backwards`: answers with `endsAt` 59 minutes later, then one day earlier: `mockRefresh` not called.
- [ ] **Step 2: Write the failing page tests** in `usage-page.test.tsx`. Add a mock of `@/lib/billing/pro-countdown/top-ups` (`readTopUps: (...a) => mockReadTopUps(...a)`) and of `@/components/usage/top-up-history` (a stub that renders `data-testid="top-up-stub"`, `data-last4s` = the rows' `codeLast4` joined, `data-keys` = `Object.keys(rows[0]).join()`, and `labels.title`). `beforeEach`: the read resolves `[]`. Tests:
  - `shows the top-up history under the meter for a Reseller-code plan`: snapshot `ACTIVE`, read resolves two rows: the stub text is `Top-up history`, `data-last4s` is `7K3Q,9XPD`, `data-keys` is `redeemedAt,days,codeLast4`, the read was called with `'user-1'`, and the stub follows the meter stub in the document.
  - `shows an empty history for a code plan with no rows`: read resolves `[]`: the stub is present with no last-fours.
  - `shows no history for a PRO user who is not on a Reseller-code plan`: `NONE` snapshot, rows returned: no stub.
  - `still renders the meter when the history read fails`: the read rejects: the meter stub is present, the history stub is not, both usage cards are shown.
  - `does not read the history when the kill switch is off`, and in the FREE test `expect(mockReadTopUps).not.toHaveBeenCalled()`.
- [ ] **Step 3: Run both to see them fail.** `npx.cmd jest __tests__/components/usage/use-pro-countdown.test.tsx __tests__/app/usage-page.test.tsx --coverage=false`. Expected: FAIL (the new tests only).
- [ ] **Step 4: Implement the hook change.** In `apply()` of `use-pro-countdown.ts`, when the classification is `ADDED`, call the existing `refreshPage()` (its 30 s guard stays). No other behaviour changes.
- [ ] **Step 5: Implement the page change.** Add `isProCountdownEnabled() ? readTopUps(userId).catch(…log the error name only, return null) : Promise.resolve(null)` as a fourth element of the existing `Promise.all`; build `topUpLabels` from the mapping; after the meter render `{isActiveSnapshot(countdown) && ( <> <ProPlanCountdown …/> {topUps !== null && <TopUpHistory rows={topUps} labels={topUpLabels} />} </> )}` (replace the single conditional of Plan 3). Extend the file header comment to name the history. The FREE branch is untouched.
- [ ] **Step 6: Run: PASS** (the two files). **Step 7: The translation scan.** `npx.cmd jest __tests__/lib/i18n --coverage=false`. Expected: PASS. If `compulsory-translation-coverage` names a literal from `lib/billing/pro-countdown/top-ups.ts` or `components/usage/top-up-history.tsx`, change that literal (a singular unit name, or an identifier); never add translations for unrelated keys.
- [ ] **Step 8: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; `npx.cmd eslint app/usage components/usage lib/billing/pro-countdown __tests__/components/usage __tests__/app/usage-page.test.tsx`; Prettier check on every changed file.

### Task 4: Gates and session close

**Files:**

- Modify: `.claude/state/current-state.md` (new entry at the top; rotate per the protocol), `davintrade-pro-plan-countdown-meter/plans/README.md` (tick Plan 4)

**Interfaces:** none.

- [ ] **Step 1: Whole suite.** `npm run test:ci` from `D:\SaaS` (long: run it in the background). Expected: only `__tests__/lib/reseller/application-flow.test.ts` fails (it fails the same way on the untouched tree); suites passed = the Phase 1 total of 867 plus the 2 new suites (`top-ups`, `top-up-history`); explain any other difference.
- [ ] **Step 2: Types, lint, format.** `npx.cmd tsc --noEmit` exits 0; `npx.cmd eslint` on every changed and new file exits 0; Prettier `--check --end-of-line auto` on the same files is clean.
- [ ] **Step 3: Build.** `npm run build` (long; background). Expected: exit 0, `/usage` in the route list.
- [ ] **Step 4: Session entry** per `session-lifecycle.md` ("Close"), slug `pro-countdown-history`, action-first. **Needs from Davin:** confirm Agreement clause 8.2 for the last four characters; the manual check below once Phase 1 is opened. **Changed & verified:** the files, the test totals, the build. **Unconfirmed:** the 5 new translations are drafts; nothing was run against a signed-in browser. Rotate if the file now holds 3 entries and run `node scripts/agents/check-operating-docs.mjs`.
- [ ] **Step 5: Manual check for Davin** (the Executor does not log in), with the seeded dev user of the e2e spec: (1) the block shows one row per redeemed code, newest first, with the date in the user's own time zone; (2) redeem a code in a second tab: the chip appears and, within seconds, the new row; (3) a user with a code plan and no redeemed code shows the empty message; (4) `ar` mirrors, the code characters stay left to right; (5) a card, bank-transfer, partner and FREE user show no history.
- [ ] **Step 6: Report to Davin** (the same three parts). Do not deploy. Commit only if Davin asked.
