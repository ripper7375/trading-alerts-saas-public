# PRO Countdown UI, Page, i18n and e2e (WU-3, WU-4, WU-5) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the live remaining-time countdown, with the access note, on `/usage` for users on a Reseller-code plan, translated in all 20 dictionaries.

**Architecture:** A client hook ticks from absolute timestamps with clock-skew correction and re-syncs against `GET /api/usage/pro-countdown`; a presentational client component renders what the hook returns; pure `Intl` helpers format the segments. The server page reads the snapshot inside its existing `Promise.all`, resolves every string from the dictionary, and mounts the component only for an `ACTIVE` snapshot, so every other PRO user gets no component and no polling.

**Tech Stack:** React 19.3, Next.js 16.5.1 (server component page, client component), `Intl`, Jest 29 with fake timers and Testing Library 14 (`renderHook`), Playwright 1.57.

**Spec:** `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-architecture-design.md` — §4.5 (phases, the access note), §4.7 (client engine), §4.8 (time added), §4.10–§4.12 (page, UI, i18n), §11, §13 (WU-3 to WU-5), §14.2.

**Prerequisite:** Plan 2 is merged in this checkout (types, `breakdown`, `phase`, the route, `read.ts`).

## Global Constraints

- **Engine values (exact):** re-sync every 30 s with ±10 % jitter (`30000 × (0.9 + 0.2 × random)`); at least 5 s between calls; skew dead-band 30 s for the page's own snapshot and 2 s for a re-sync (`serverNow + RTT/2 − clientNow`); ticks aligned to the next whole second of the corrected clock; hidden tab stops all timers; failures back off 30 → 60 → 120 → 300 s (then stay at 300 s); a `Retry-After` on a 429 is obeyed, and a non-numeric one falls back to the first backoff step; "could not refresh" after 600 s without a success; `router.refresh()` at most once per 30 s; the added chip and the date-changed note last 12 s.
- **The 9 new keys** (all `usage.pro_time.*`) are listed in Task 1; reused keys: `billing.ends_on`, `billing.status.expiring`, `redeem.title`. There are **20** dictionary files (`en-US`, `en-GB` and 18 translated, `ms-MY` included).
- **Props, not words.** The hook and component contain no English display text: every string arrives in `labels`; dates and times go through `useLocale().formatDateTime`; unit words come from `Intl`.
- **Imports.** Client files import only `types`, `breakdown` and `phase` from `lib/billing/pro-countdown/` (never `resolve`, `read` or `plan-check`).
- **Literals.** Use only the singular unit names `month`, `day`, `hour`, `minute`, `second` as string literals (`days` and `hours` are untranslated dictionary keys in 6 languages; the coverage scan counts every literal in files the page imports).
- **Accessibility.** The digits container is `role="timer"` with `aria-live="off"` and an `aria-label`; separators are `aria-hidden`; one polite `role="status"` region carries announcements; no animation on the digits; the chip fades only under `motion-safe`; right-to-left works through `flex` and `gap`, with logical properties only.
- **Read the bundled Next.js guides before Tasks 3 to 5.** `CLAUDE.md` warns that Next.js 16.5.1 differs from what you know: find the Client Components and Server Components pages in `node_modules/next/dist/docs/` (use Glob) and heed their deprecation notices before writing the hook, the component or the page change.
- **Kill switch:** `PRO_COUNTDOWN_ENABLED` (Plan 2's `isProCountdownEnabled`). **The Executor never enters login credentials:** the e2e spec is written here and run by Davin.
- **Commit/push only when Davin asks;** each task ends with a checkpoint. Single test files: `npx.cmd jest <path> --coverage=false`.

## Review Focus

1. A device clock 10 minutes off: the first render equals the server render, and after mount the corrected clock follows `serverNow`, not the device (Task 3).
2. A tab hidden for a long time and then shown: no timers while hidden; one immediate tick and at most one re-sync on return, not a burst (Task 3).
3. Repeated `NONE` or 401 answers: `router.refresh()` at most once per 30 s, so a stale session cannot loop (Task 3).
4. `ar` and `th`: unit words from `Intl`, digits from `formatCount`, separators hidden from assistive technology (Tasks 2 and 4).
5. A PRO user who is not on a code plan (card, bank transfer, partner, trial): no block, no client component, no polling (Task 5).
6. A garbage or huge `Retry-After`, a 5xx run, and a success after a failure that clears the stale state (Task 3).

---

### Task 1: The 9 dictionary keys in all 20 dictionaries

**Files:**

- Modify: all 20 files in `lib/i18n/dictionaries/` (`ar, de, en-GB, en-US, es, fr, hi, id, it, ja, ko, ms-MY, pt, pt-BR, th, tr, ur, vi, zh, zh-TW`)
- Test: `__tests__/lib/i18n/pro-time-keys.test.ts`

**Interfaces:** Produces these keys (the page in Task 5 reads them):

| Key                           | English text                                                                                                                                       | Placeholders |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `usage.pro_time.title`        | Remaining Time on PRO Plan                                                                                                                         | —            |
| `usage.pro_time.note`         | When the countdown reaches zero, your PRO features stay on until our next automatic plan check. After that, your account returns to the FREE plan. | —            |
| `usage.pro_time.access_until` | PRO features stay available until about {time}, when the next automatic plan check runs.                                                           | `time`       |
| `usage.pro_time.ended`        | Your PRO time has run out.                                                                                                                         | —            |
| `usage.pro_time.switching`    | Your account is switching to the FREE plan.                                                                                                        | —            |
| `usage.pro_time.added`        | {amount} added from a Reseller code                                                                                                                | `amount`     |
| `usage.pro_time.date_changed` | Your PRO end date was updated.                                                                                                                     | —            |
| `usage.pro_time.stale`        | Could not refresh. Showing the last known time.                                                                                                    | —            |
| `usage.pro_time.aria_label`   | Remaining time on PRO plan: {duration}                                                                                                             | `duration`   |

- [ ] **Step 1: Baseline.** Run the full monolith suite once to learn the counts to compare later: `npm run test:ci` from `D:\SaaS` (long; run it in the background and note the `Tests:` and `Test Suites:` totals). Also `npx.cmd jest __tests__/lib/i18n --coverage=false` (expected PASS).
- [ ] **Step 2: Write `pro-time-keys.test.ts`** (`@jest-environment node`): read every `*.json` in `lib/i18n/dictionaries` with `fs`; `there are 20 dictionaries`; then `it.each(files)('%s has every pro_time key with the same {placeholders}')` asserting each of the 9 keys is a non-empty string whose `{name}` placeholders equal the table's; and `it.each(nonEnglishFiles)('%s translates every pro_time key')` asserting each value differs from the `en-GB` value.
- [ ] **Step 3: Run it to see it fail.** `npx.cmd jest __tests__/lib/i18n/pro-time-keys.test.ts --coverage=false`. Expected: FAIL (keys missing).
- [ ] **Step 4: Insert the English text** into `en-US.json` and `en-GB.json` (identical values).
- [ ] **Step 5: Translate into the 18 other files.** Keep `{time}`, `{amount}`, `{duration}` exactly; copy each language's own wording for "PRO" and "FREE plan" from that file's `usage.free_unavailable` and `billing.ends_on` rather than inventing terms; keep sentences short and in the natural register of the language. These are drafts no native reader has seen (record that in the session entry; Davin reads the Thai).
- [ ] **Step 6: Insert mechanically.** With a throwaway Node script in the scratchpad (not in the repo): for each file, insert the 9 lines immediately after the line containing `"usage.upgrade_to_pro_plan"` (its position differs per file), keeping that file's line endings (the files use CRLF) and its two-space indentation, each new line ending with a comma; then `JSON.parse` every file to prove it is still valid.
- [ ] **Step 7: Run.** `npx.cmd jest __tests__/lib/i18n --coverage=false`. Expected: PASS, including `dictionary-placeholders` and `compulsory-translation-coverage` (the new keys are not used by a page yet).
- [ ] **Step 8: Checkpoint (no commit).** `npx.cmd prettier --check --end-of-line auto lib/i18n/dictionaries/en-US.json lib/i18n/dictionaries/th.json` plus the test file; spot-check that `git diff --stat` shows 9 added lines in each of the 20 files.

### Task 2: The `Intl` formatting helpers

**Files:**

- Create: `components/usage/pro-countdown-format.ts`
- Test: `__tests__/components/usage/pro-countdown-format.test.ts`

**Interfaces:**

- Consumes: `CountdownBreakdown`, `CountdownUnit` (Plan 2, `types.ts`); `formatCount(language, value)` from `@/lib/ads/preview-format`.
- Produces:

```ts
export interface SegmentView {
  unit: CountdownUnit;
  value: number;
  digits: string;
  label: string;
  dim: boolean;
}
export function formatSegments(
  language: string,
  b: CountdownBreakdown
): SegmentView[]; // always 5, month first
export function formatDuration(language: string, b: CountdownBreakdown): string; // for aria-label
export function formatAddedAmount(
  language: string,
  amount: { unit: 'day' | 'hour'; value: number }
): string;
```

- [ ] **Step 1: Write the failing tests** (`B = { months: 3, days: 18, hours: 12, minutes: 15, seconds: 42 }`):
  - `en-US segments`: units `['month','day','hour','minute','second']`, digits `['3','18','12','15','42']`, labels `['months','days','hours','minutes','seconds']`, every `dim` false.
  - `uses the singular label for 1`: `{ months: 1, ... }` gives label `'month'`.
  - `dims leading zero segments only`: `{0,27,23,59,59}` gives dim `[true,false,false,false,false]`; `{0,0,0,5,3}` gives `[true,true,true,false,false]`; all zeros gives all `true`.
  - `th and ar take their labels from Intl`: the `th` month label matches `/[\u0E00-\u0E7F]/`; the `ar` labels do not include `'months'`; the `ar` first digits equal `formatCount('ar', 3)`.
  - `formatDuration en-US` (leading zero units and the seconds dropped, unless nothing else is left): `B` gives `'3 months, 18 days, 12 hours, and 15 minutes'`; `{0,27,23,59,59}` gives `'27 days, 23 hours, and 59 minutes'`; `{0,0,0,0,30}` gives `'30 seconds'`; all zeros gives `'0 seconds'`.
  - `formatAddedAmount en-US`: `{day,30}` → `'30 days'`, `{day,1}` → `'1 day'`, `{hour,5}` → `'5 hours'`.
- [ ] **Step 2: Run to see it fail.** **Step 3: Implement.** Digits come from `formatCount`; a label is the joined `unit` parts of `new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'long' }).formatToParts(value)`; durations and amounts use the same unit formatter's `format`, and `Intl.ListFormat(language, { style: 'long', type: 'conjunction' })` joins the durations. An unsupported language falls back to `'en'` as `preview-format.ts` does. **Step 4: Run: PASS.** **Step 5: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; Prettier check on both files.

### Task 3: The `useProCountdown` hook

**Files:**

- Create: `components/usage/use-pro-countdown.ts` (`'use client'`)
- Test: `__tests__/components/usage/use-pro-countdown.test.tsx`

**Interfaces:**

- Consumes: `ActiveProCountdownSnapshot`, `ProCountdownSnapshot`, `ProCountdownPhase`, `CountdownBreakdown` (types); `breakdown`, `derivePhase`, `classifyEndChange` (Plan 2); `useRouter` from `next/navigation`; the global `fetch`.
- Produces:

```ts
export const PRO_COUNTDOWN_ENDPOINT = '/api/usage/pro-countdown';
export const RESYNC_INTERVAL_MS = 30_000;
export const RESYNC_MIN_GAP_MS = 5_000;
export const PAGE_SKEW_DEAD_BAND_MS = 30_000;
export const RESYNC_SKEW_DEAD_BAND_MS = 2_000;
export const CHIP_VISIBLE_MS = 12_000;
export const STALE_AFTER_MS = 600_000;
export const REFRESH_GUARD_MS = 30_000;
export const BACKOFF_STEPS_MS: readonly number[]; // [30_000, 60_000, 120_000, 300_000]

export function computeSkewMs(
  serverNowMs: number,
  clientNowMs: number,
  deadBandMs: number,
  rttMs?: number
): number;
export function msUntilNextSecond(correctedNowMs: number): number;
export function resyncDelayMs(random: number): number;
export function backoffDelayMs(consecutiveFailures: number): number;

export interface AddedChip {
  id: number;
  amount: { unit: 'day' | 'hour'; value: number };
}
export interface ProCountdownView {
  snapshot: ActiveProCountdownSnapshot;
  nowMs: number;
  phase: ProCountdownPhase;
  breakdown: CountdownBreakdown;
  added: AddedChip | null;
  dateChanged: boolean;
  stale: boolean;
}
export function useProCountdown(
  initial: ActiveProCountdownSnapshot
): ProCountdownView;
```

- [ ] **Step 1: Write the failing tests.** Harness: `jest.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mockRefresh }) }))`; `jest.useFakeTimers()` with the system time `2026-12-21T05:44:18.250Z`; `jest.spyOn(Math, 'random').mockReturnValue(0.5)`; `global.fetch` replaced by a `jest.fn`; a helper `respond(status, body, headers?)` that makes `fetch` return a fresh `new Response(JSON.stringify(body), { status, headers })` on every call (the polyfilled global `Response` exists, see `jest.setup.js`); `document.visibilityState` redefined as in `__tests__/components/ads/preview-lifecycle.test.tsx`. Fixtures: `ACTIVE = { version: 1, serverNow: '2026-12-21T05:44:18.000Z', state: 'ACTIVE', endsAt: '2027-04-08T18:00:00.000Z', expiringAt: '2027-04-05T18:00:00.000Z', accessEndsAt: '2027-04-08T18:50:00.000Z' }` and `NONE` (`state: 'NONE'`, the three timestamps `null`). Pure helpers:
  - `computeSkewMs`: client 20 s ahead of server with dead-band 30 000 → `0`; 40 s ahead → `-40000`; a re-sync (`deadBand` 2000, `rtt` 400) with server 1000 ms ahead → `0`, 5000 ms ahead → `5200`.
  - `msUntilNextSecond`: `…18_250` → `750`; an exact second → `1000`; `…19_999` → `1`.
  - `resyncDelayMs`: `0.5` → `30000`, `0` → `27000`, `1` → `33000`. `backoffDelayMs`: `1 → 30000`, `2 → 60000`, `3 → 120000`, `4 → 300000`, `9 → 300000`.

  Hook behaviour (each is one test; times are relative to mount):
  - `first render equals the server render`: with the device clock 10 minutes ahead, `renderToString` of a probe that prints `data-now` and `data-seconds` contains `data-now="${Date.parse(serverNow)}"`.
  - `follows the server clock after mount when the device is 10 minutes ahead`: after `renderHook`, `Math.abs(nowMs − Date.parse(serverNow)) < 1000`, and still after `advance(1000)`.
  - `treats a gap under 30 s as network noise`: device 20 s ahead → `nowMs` equals `Date.now()`.
  - `ticks on whole seconds`: device at `…18.250` → after `advance(749)` `nowMs` is unchanged; after one more ms it equals `Date.parse('2026-12-21T05:44:19.000Z')`; `breakdown` always equals `breakdown(nowMs, Date.parse(endsAt))`.
  - `stops every timer while hidden and resumes on return`: hide + `visibilitychange` → `jest.getTimerCount()` is `0`, and `advance(600_000)` makes no fetch; show + `visibilitychange` → one fetch at once and a tick scheduled.
  - `re-syncs every 30 s`: no fetch at `+29_999`; exactly one at `+30_000`, called with `PRO_COUNTDOWN_ENDPOINT` and an options object containing `cache: 'no-store'`.
  - `keeps 5 s between calls`: a `focus` event at `+1 s` makes no fetch; at `+6 s` it makes one.
  - `corrects a re-sync only beyond 2 s`: an answer whose `serverNow` is 1500 ms ahead leaves `nowMs` equal to `Date.now()`; 5000 ms ahead moves it by about 5000.
  - `shows the added chip for 12 s`: an answer with `endsAt: '2027-05-08T18:00:00.000Z'` gives `added` equal to `{ id: expect.any(Number), amount: { unit: 'day', value: 30 } }` and the new `snapshot.endsAt`; `added` is still set at `+11_999 ms` after the answer and `null` one ms later.
  - `ignores a move under an hour silently`: an `endsAt` 59 minutes later updates the snapshot, `added` stays `null`.
  - `notes a move backwards`: an `endsAt` one day earlier sets `dateChanged` to `true` and back to `false` after 12 s.
  - `refreshes the page once for NONE answers`: two `NONE` answers within 30 s call `mockRefresh` once; a third after 30 s since the first refresh calls it again.
  - `refreshes the page on 401`, once under the same guard.
  - `obeys Retry-After on 429`: `retry-after: '90'` means no fetch at `+89_999` after the 429 and one at `+90_000`; `retry-after: 'abc'` falls back to 30 000.
  - `backs off on 5xx and marks stale`: consecutive failures call at delays 30 s, 60 s, 120 s, then 300 s; after 601 s of failures `stale` is `true`; one success sets it back to `false` and restores the 30 s cadence.

- [ ] **Step 2: Run to see it fail.** `npx.cmd jest __tests__/components/usage/use-pro-countdown.test.tsx --coverage=false`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement the four pure helpers** exactly as pinned by the tests above (`computeSkewMs` returns `serverNowMs + rttMs/2 − clientNowMs`, or `0` when its magnitude is within the dead-band).
- [ ] **Step 4: Implement `useProCountdown`** per design §4.7 and §4.8: the first state is computed from `initial.serverNow`; the mount effect sets the skew (page dead-band), starts the second-aligned tick chain and the re-sync chain, and registers `visibilitychange`, `focus` and `online` listeners; hidden clears every timer; a re-sync answer of `NONE` or a 401 triggers the guarded `router.refresh()`, an `ACTIVE` answer replaces the snapshot, re-computes skew with the re-sync dead-band and RTT, and passes the old and new `endsAt` to `classifyEndChange`; unmount clears timers and ignores late answers. The implementer chooses refs versus state; the tests above are the contract.
- [ ] **Step 5: Run: PASS.** **Step 6: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; `npx.cmd eslint components/usage __tests__/components/usage`; Prettier check.

### Task 4: The `ProPlanCountdown` component

**Files:**

- Create: `components/usage/pro-plan-countdown.tsx` (`'use client'`)
- Test: `__tests__/components/usage/pro-plan-countdown.test.tsx`

**Interfaces:**

- Consumes: `useProCountdown` (Task 3), `formatSegments`, `formatDuration`, `formatAddedAmount` (Task 2), `fillTemplate` from `@/lib/ads/preview-format`, `useLocale()` (`language`, `formatDateTime`), `Card`, `CardContent`, `CardHeader`, `CardTitle` from `@/components/ui/card`, `Timer` from `lucide-react`, `Link` from `next/link`.
- Produces:

```ts
export interface ProPlanCountdownLabels {
  title: string;
  note: string;
  accessUntil: string /* {time} */;
  ended: string;
  switching: string;
  added: string /* {amount} */;
  dateChanged: string;
  stale: string;
  ariaLabel: string /* {duration} */;
  endsOn: string;
  expiringChip: string;
  redeemCta: string;
}
export function ProPlanCountdown(props: {
  initialSnapshot: ActiveProCountdownSnapshot;
  labels: ProPlanCountdownLabels;
}): React.JSX.Element;
```

Layout and states are design §4.5 and §4.11: a `Card` styled like `StatsCard` (`bg-white dark:bg-gray-800`, `Timer` icon in the header); five segments (`data-testid="pro-countdown-segment-<unit>"`, number over label, dimmed when `dim`); decorative separators (`data-testid="pro-countdown-separator"`, `aria-hidden="true"`); a `role="timer"` container with `aria-live="off"` and `aria-label = fillTemplate(labels.ariaLabel, { duration: formatDuration(...) })`; the end date in a `<time dateTime={endsAt}>`; a `/redeem` link labelled `labels.redeemCta` in `EXPIRING`, `ENDED` and `SWITCHING`; and one `role="status"` region (`aria-live="polite"`) whose text is, in priority order, the added chip, the date-changed note, or a visually hidden announcement of the current phase; the muted `labels.stale` line when `stale`.

- [ ] **Step 1: Write the failing tests.** Mock `@/lib/context/locale-context` as `useLocale: () => ({ language: mockLanguage, formatDateTime: (utc) => <'YYYY-MM-DD HH:mm UTC'> })` (a mutable `mockLanguage`, default `'en-US'`), mock `next/navigation`, stub `global.fetch` with a promise that never settles, and use English `LABELS` equal to the Task 1 table (plus `endsOn: 'PRO ends on:'`, `expiringChip: 'Expires soon'`, `redeemCta: 'Activate your PRO pass'`). Snapshots use the `ACTIVE` fixture with `serverNow` set per case:
  - `RUNNING` (`serverNow` `2026-12-21T05:44:18.000Z`): five segments with digits `3 18 12 15 42` and labels `months days hours minutes seconds`; the timer has `aria-live="off"` and the `aria-label` `Remaining time on PRO plan: 3 months, 18 days, 12 hours, and 15 minutes`; `PRO ends on:` and a `<time>` with `datetime="2027-04-08T18:00:00.000Z"`; the note text is shown; there is no `/redeem` link.
  - `EXPIRING` (`serverNow` `2027-04-06T12:00:00.000Z`): `Expires soon`, the access line `PRO features stay available until about 2027-04-08 18:50 UTC, when the next automatic plan check runs.`, a link named `Activate your PRO pass` with `href="/redeem"`, and no note.
  - `ENDED` (`serverNow` `2027-04-08T18:10:00.000Z`): `Your PRO time has run out.` and the access line, all five digits `0` and dimmed, the link, no note.
  - `SWITCHING` (`serverNow` `2027-04-08T18:55:00.000Z`): `Your account is switching to the FREE plan.` and the link, neither the access line nor `ended`.
  - `announces entering ENDED once`: start at `2027-04-08T17:59:58.000Z`; after `advance(2000)` the `role="status"` text is `Your PRO time has run out.`; after another 10 s it is unchanged.
  - `shows the added chip`: a re-sync answer 30 days later makes the status region contain `30 days added from a Reseller code`, and it is gone 12 s later.
  - `ar`: with `mockLanguage = 'ar'` every separator has `aria-hidden="true"` and no segment label equals its English word.
- [ ] **Step 2: Run to see it fail.** `npx.cmd jest __tests__/components/usage/pro-plan-countdown.test.tsx --coverage=false`. Expected: FAIL. **Step 3: Implement the component.** **Step 4: Run: PASS.** **Step 5: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; `npx.cmd eslint components/usage __tests__/components/usage`; Prettier check.

### Task 5: Page integration and the compulsory-translation scan

**Files:**

- Modify: `app/usage/page.tsx` (header comment, imports, the PRO branch)
- Modify: `__tests__/app/usage-page.test.tsx`

**Interfaces:**

- Consumes: `isProCountdownEnabled`, `readProCountdownSnapshot` (`@/lib/billing/pro-countdown/read`), `isActiveSnapshot` (`types`), `ProPlanCountdown`, `ProPlanCountdownLabels` (Task 4).
- Produces: the block under the token card for an `ACTIVE` snapshot, nothing otherwise.

  Label mapping (the page builds `labels` from `dict`, with the English text as the fallback, like its existing strings):

| `labels` field | Dictionary key                | English fallback           |
| -------------- | ----------------------------- | -------------------------- |
| `title`        | `usage.pro_time.title`        | Remaining Time on PRO Plan |
| `note`         | `usage.pro_time.note`         | the Task 1 text            |
| `accessUntil`  | `usage.pro_time.access_until` | the Task 1 text            |
| `ended`        | `usage.pro_time.ended`        | the Task 1 text            |
| `switching`    | `usage.pro_time.switching`    | the Task 1 text            |
| `added`        | `usage.pro_time.added`        | the Task 1 text            |
| `dateChanged`  | `usage.pro_time.date_changed` | the Task 1 text            |
| `stale`        | `usage.pro_time.stale`        | the Task 1 text            |
| `ariaLabel`    | `usage.pro_time.aria_label`   | the Task 1 text            |
| `endsOn`       | `billing.ends_on`             | PRO ends on:               |
| `expiringChip` | `billing.status.expiring`     | Expires soon               |
| `redeemCta`    | `redeem.title`                | Activate your PRO pass     |

- [ ] **Step 1: Write the failing tests** in `usage-page.test.tsx`. Add two mocks at the top: `@/lib/billing/pro-countdown/read` (`isProCountdownEnabled: () => mockCountdownEnabled()`, `readProCountdownSnapshot: (...a) => mockReadCountdown(...a)`) and `@/components/usage/pro-plan-countdown` (a stub rendering `<div data-testid="pro-countdown-stub" data-ends-at={initialSnapshot.endsAt}>{labels.title}</div>`); in `beforeEach` the switch is on and the read resolves a `NONE` snapshot. New tests:
  - `shows the remaining-time block under the token card for a Reseller-code plan`: the read resolves the `ACTIVE` fixture; the stub is present, its text is `Remaining Time on PRO Plan`, its `data-ends-at` is `2027-04-08T18:00:00.000Z`, and the read was called with `'user-1'`.
  - `shows no remaining-time block for a PRO user who is not on a Reseller-code plan`: `NONE` → no stub, both meters still shown.
  - `still renders both meters when the countdown read fails`: the read rejects → no stub, both meters shown.
  - `does not read the countdown when the kill switch is off`: switch off → `mockReadCountdown` not called, no stub.
  - In the existing FREE test add `expect(mockReadCountdown).not.toHaveBeenCalled()`.
- [ ] **Step 2: Run to see them fail.** `npx.cmd jest __tests__/app/usage-page.test.tsx --coverage=false`. Expected: FAIL (the block is not rendered yet).
- [ ] **Step 3: Implement the page change.** In the PRO branch add a third element to the existing `Promise.all`: `isProCountdownEnabled() ? readProCountdownSnapshot(userId).catch(() => null) : Promise.resolve(null)`; build `labels` from the table; render `{isActiveSnapshot(countdown) && <ProPlanCountdown initialSnapshot={countdown} labels={labels} />}` after the token `StatsCard`; extend the file header comment to name the third block. The FREE branch is untouched.
- [ ] **Step 4: Run: PASS** (`usage-page.test.tsx`). **Step 5: The translation scan.** `npx.cmd jest __tests__/lib/i18n --coverage=false`. Expected: PASS. If `compulsory-translation-coverage` names a literal from `lib/billing/pro-countdown/**` or `components/usage/**`, change that literal (use the singular unit name, or an identifier whose text is not a dictionary key); do not add translations for unrelated keys.
- [ ] **Step 6: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; `npx.cmd eslint app/usage __tests__/app/usage-page.test.tsx`; Prettier check.

### Task 6: The e2e spec and the manual checklist

**Files:**

- Create: `e2e/tests/pro-countdown.spec.ts`

**Interfaces:** Consumes the route and the page. Produces three opt-in tests, skipped unless `E2E_PRO_COUNTDOWN` is set.

- [ ] **Step 1: Write the spec.** Header comment: the opt-in variable; `E2E_PRO_EMAIL` and `E2E_PRO_PASSWORD` (read from the environment, never written in the file); the seed Davin runs on the **dev database only**: a PRO test user whose `Subscription` has `billingProvider = 'RESELLER_CODE'`, `status = 'ACTIVE'`, `expiresAt = now + 40 days`, `stripeSubscriptionId = NULL`, `dLocalPaymentId = NULL` (use `<TEST_USER_ID>` as the placeholder). Log in with `page.request.post('/api/auth/token-login', ...)` exactly as `e2e/tests/drawing-line-alerts.spec.ts` does. Tests:
  - `the digits tick`: open `/usage`, read the seconds segment (`pro-countdown-segment-second`) twice 2.2 s apart; the values differ; `role="timer"` is present.
  - `a later end date from the re-sync shows the added chip`: after load wait 5.5 s, register `page.route('**/api/usage/pro-countdown', …)` fulfilling an `ACTIVE` snapshot whose `endsAt` is 30 days later, dispatch `focus` with `page.evaluate`; `30 days added from a Reseller code` is visible within 5 s and hidden within 15 s.
  - `an end date in the past shows the run-out message`: the stub answers `endsAt` 60 s ago and `accessEndsAt` 10 minutes ahead; `Your PRO time has run out.` is visible and the link `Activate your PRO pass` points to `/redeem`.
- [ ] **Step 2: Verify without running it.** `npx.cmd playwright test --config=e2e/playwright.config.ts --list pro-countdown` lists three tests (this proves the file compiles and is discovered; no server, browser or login is involved); `npx.cmd eslint e2e/tests/pro-countdown.spec.ts`; Prettier check.
- [ ] **Step 3: Write the manual checklist** into the session entry for Davin (the Executor does not log in): sign in as the seeded user in the browser pane after `preview_start nextdev`; check (1) the digits tick and the note shows; (2) `expiresAt` set to now + 48 h gives the amber "Expires soon" state with the access line and the link; (3) `expiresAt` 10 minutes ago, checked before the hour's :50 run, gives the run-out state; (4) redeem a code in a second tab and the chip appears within 30 s; (5) light and dark; (6) a phone width; (7) `ar` mirrors correctly; (8) reduced motion; (9) a card, bank-transfer, partner and trial PRO user show no block; (10) a FREE user's page is unchanged.

### Task 7: Gates and session close

**Files:**

- Modify: `.claude/state/current-state.md` (new entry at the top; rotate per the protocol)

**Interfaces:** none.

- [ ] **Step 1: Whole suite.** `npm run test:ci` from `D:\SaaS`. Expected: no failures; the totals equal the Task 1 baseline plus the tests added in Plans 2 and 3 (explain any other difference).
- [ ] **Step 2: Types, lint, format.** `npx.cmd tsc --noEmit` exits 0; `npx.cmd eslint app/usage components/usage lib/billing/pro-countdown app/api/usage __tests__/components/usage __tests__/app/usage-page.test.tsx e2e/tests/pro-countdown.spec.ts` has no errors; Prettier check on every new or changed file.
- [ ] **Step 3: Build.** `npm run build` (long; run it in the background). Expected: exit 0, and `/usage` and `/api/usage/pro-countdown` appear in the route list.
- [ ] **Step 4: Session entry** per `session-lifecycle.md` ("Close"): slug `pro-countdown-ui`, action-first. **Needs from Davin:** run the e2e spec and the manual checklist (Task 6) with the seeded dev user; read the Thai draft translations; confirm Plan 1 is deployed before this ships; decide when to plan Phase 2. **Changed & verified:** the files, test totals, build. **Unconfirmed:** the 17 other translations are drafts no native reader has seen; nothing was run against a signed-in browser.
- [ ] **Step 5: Report to Davin** (the same three parts). Do not deploy.
