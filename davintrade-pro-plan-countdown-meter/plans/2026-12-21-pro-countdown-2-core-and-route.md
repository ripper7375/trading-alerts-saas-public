# PRO Countdown Core Library and Route (WU-1, WU-2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the pure core (types, breakdown, phase, plan-check, resolver), the server-side read, and `GET /api/usage/pro-countdown`, with no UI.

**Architecture:** Pure functions in `lib/billing/pro-countdown/` decide everything. The resolver turns two explicit-`select` rows into a snapshot (`NONE` or `ACTIVE`), reading the end date through the repo's own `prepaidProviderOf` and `currentExpiryOf`; `nextPlanCheckAfter` computes when PRO is expected to be withdrawn from a schedule constant that a guard test ties to the scheduler source. `read.ts` (server-only) fetches the rows and logs anomalies; the route adds the kill switch, session, throttle and `no-store`.

**Tech Stack:** TypeScript 6, Next.js 16.5.1 route handlers, Prisma (non-market client), Jest 29 (jsdom by default; `@jest-environment node` for server tests).

**Spec:** `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-architecture-design.md` — §4.3 (contract), §4.4 (resolver), §4.5 (phases, plan check), §4.6 (breakdown), §4.8 (end-change rules), §4.9 (API), §11, §13 (WU-1, WU-2), §14.2 (AD-3, AD-4, AD-5, AD-14, AD-16, AD-17).

**Prerequisite:** Plan 1 is merged in this checkout. The guard test in Task 3 reads `money-service/src/crons/crons.scheduler.ts` and stays red until `scheduledDowngradeExpiredResellerCodePlans` exists there.

## Global Constraints

- **Snapshot keys are exactly** `version`, `serverNow`, `state`, `endsAt`, `expiringAt`, `accessEndsAt` (`version` is `1`). Nothing else: no price, `amountUsd`, `prepaidReference`, code (not even its last four characters), reseller data, Stripe ids.
- **Names:** states `NONE`, `ACTIVE`; phases `RUNNING`, `EXPIRING`, `ENDED`, `SWITCHING`; units `month`, `day`, `hour`, `minute`, `second`. As string literals in `lib/billing/pro-countdown/**` use **only the singular unit names**: `days` and `hours` are dictionary keys left untranslated in 6 languages, and the compulsory-translation scan (run in Plan 3) counts every literal in files the `/usage` page imports.
- **UTC only.** `breakdown.ts` uses UTC arithmetic and the existing `addCalendarMonths` from `@/lib/billing/plan-cadence`; no local-time method appears in its source (a test greps it).
- **Imported, not copied:** `EXPIRING_WINDOW_HOURS` (72) from `@/lib/stripe/subscription-actions`; `prepaidProviderOf` from `@/lib/billing/prepaid`; `currentExpiryOf` from `@/lib/dlocal/stacked-expiry`.
- **Schedule constant:** `PLAN_CHECK_SCHEDULE = ['50 * * * *', '0 1 * * *', '0 4 * * *']` — the expressions of the three scheduler entries that run the withdrawal job for code plans.
- **Throttle:** `{ limit: 30, windowSeconds: 60, prefix: 'ratelimit:pro-countdown' }` per user; fails open when the limiter throws. **Kill switch:** `PRO_COUNTDOWN_ENABLED` is off only when it is exactly `'false'` (same rule as `RESELLER_PROGRAM_ENABLED`).
- **Display-only.** Nothing may gate access on these values (AD-14). Every Prisma read has an explicit `select`. The route must not import dictionaries (existing guard test). Do not export anything but `GET` and `dynamic` from the route file; shared constants live in `lib/`.
- **Read the bundled Next.js guide before Task 6.** `CLAUDE.md` warns that Next.js 16.5.1 differs from what you know: find the Route Handlers guide in `node_modules/next/dist/docs/` (use Glob) and heed its deprecation notices before writing the route.
- **Single test files:** `npx.cmd jest <path> --coverage=false` from `D:\SaaS`. **Commit/push only when Davin asks;** each task ends with a checkpoint.

## Review Focus

1. `endsAt` exactly on a plan-check tick: the next check is strictly after it (Task 3 pins it).
2. A plan whose `expiresAt` is already past while the row is still `ACTIVE` (the grace window): still `ACTIVE`, with `accessEndsAt` after `endsAt` (Task 4).
3. A `RESELLER_CODE` row that is `CANCELED` or has no usable end date while the user is PRO, and one that still carries a Stripe subscription id: `NONE`, never an invented date (Task 4).
4. `expiresAt` arriving as an ISO string instead of a `Date`, or as garbage (Task 4).
5. Month-end clamps, a leap day, and `end <= now`, under two time zones (Task 1).
6. The limiter throwing, `reset` already in the past, and the read throwing (Task 6).

---

### Task 1: Shared types and the breakdown

**Files:**

- Create: `lib/billing/pro-countdown/types.ts`, `lib/billing/pro-countdown/breakdown.ts`
- Test: `__tests__/lib/billing/pro-countdown/types.test.ts`, `__tests__/lib/billing/pro-countdown/breakdown.test.ts`

**Interfaces:**

- Consumes: `addCalendarMonths(date: Date, months: number): Date` from `@/lib/billing/plan-cadence` (UTC based, clamps to month end).
- Produces (everything later tasks and Plan 3 use):

```ts
// types.ts
export type ProCountdownState = 'NONE' | 'ACTIVE';
export type ProCountdownPhase = 'RUNNING' | 'EXPIRING' | 'ENDED' | 'SWITCHING';
export type CountdownUnit = 'month' | 'day' | 'hour' | 'minute' | 'second';
export type ProCountdownAnomaly =
  | 'CODE_PLAN_NOT_ACTIVE'
  | 'CODE_PLAN_NO_END_DATE';

export interface ProCountdownSnapshot {
  version: 1;
  serverNow: string;
  state: ProCountdownState;
  endsAt: string | null;
  expiringAt: string | null;
  accessEndsAt: string | null;
}
export interface ActiveProCountdownSnapshot extends ProCountdownSnapshot {
  state: 'ACTIVE';
  endsAt: string;
  expiringAt: string;
  accessEndsAt: string;
}
export interface CountdownBreakdown {
  months: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}
export type EndChange =
  | { kind: 'NONE' }
  | { kind: 'ADDED'; amount: { unit: 'day' | 'hour'; value: number } }
  | { kind: 'MOVED_BACK' };

export const PRO_COUNTDOWN_SNAPSHOT_KEYS: readonly (keyof ProCountdownSnapshot)[]; // the six keys, in the order above
export function isActiveSnapshot(
  s: ProCountdownSnapshot | null | undefined
): s is ActiveProCountdownSnapshot;

// breakdown.ts
export function breakdown(nowMs: number, endMs: number): CountdownBreakdown;
```

- [ ] **Step 1: Write `types.test.ts`.** Name `isActiveSnapshot is true only for an ACTIVE snapshot`: true for an `ACTIVE` object, false for a `NONE` object, `null` and `undefined`. Name `the snapshot key list is the six contract keys`: `expect([...PRO_COUNTDOWN_SNAPSHOT_KEYS]).toEqual(['version','serverNow','state','endsAt','expiringAt','accessEndsAt'])`.
- [ ] **Step 2: Write `breakdown.test.ts`.**

```ts
import fs from 'fs';
import path from 'path';
import { breakdown } from '@/lib/billing/pro-countdown/breakdown';

const ms = (iso: string): number => Date.parse(iso);
const zero = { months: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };

it.each([
  [
    '2026-12-21T05:44:18Z',
    '2027-04-08T18:00:00Z',
    { months: 3, days: 18, hours: 12, minutes: 15, seconds: 42 },
  ],
  [
    '2027-01-31T12:00:00Z',
    '2027-03-01T00:00:00Z',
    { months: 1, days: 0, hours: 12, minutes: 0, seconds: 0 },
  ],
  [
    '2027-02-01T00:00:01Z',
    '2027-03-01T00:00:00Z',
    { months: 0, days: 27, hours: 23, minutes: 59, seconds: 59 },
  ],
  [
    '2028-02-29T00:00:00Z',
    '2029-02-28T00:00:00Z',
    { months: 12, days: 0, hours: 0, minutes: 0, seconds: 0 },
  ],
  ['2026-12-21T05:44:18Z', '2026-12-21T05:44:18Z', zero],
  ['2026-12-21T05:44:19Z', '2026-12-21T05:44:18Z', zero],
])('breakdown(%s, %s)', (now, end, expected) => {
  expect(breakdown(ms(now), ms(end))).toEqual(expected);
});

it('rolls seconds over into minutes at a whole minute', () => {
  expect(
    breakdown(ms('2026-12-21T05:44:00Z'), ms('2026-12-21T05:45:00Z'))
  ).toEqual({ ...zero, minutes: 1 });
});

it('uses UTC fields only (no local-time method in the source)', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'lib/billing/pro-countdown/breakdown.ts'),
    'utf8'
  );
  expect(src).not.toMatch(
    /\.(getFullYear|getMonth|getDate|getDay|getHours|getMinutes|getSeconds|setFullYear|setMonth|setDate|setHours)\(|toLocale|Intl\.DateTimeFormat/
  );
});
```

- [ ] **Step 3: Run both to see them fail.** `npx.cmd jest __tests__/lib/billing/pro-countdown --coverage=false`. Expected: FAIL (modules not found).
- [ ] **Step 4: Create `types.ts`** with exactly the declarations above (the key list and the guard are the only runtime code).
- [ ] **Step 5: Implement `breakdown`** by the algorithm in design §4.6: `end <= now` gives all zeros; otherwise months from the UTC year and month difference, minus one when `addCalendarMonths(new Date(now), months)` is after `end`; the remainder past that instant is floored into days, hours, minutes, seconds.
- [ ] **Step 6: Run the tests: PASS.** Then under both zones: `$env:TZ='Asia/Bangkok'; npx.cmd jest __tests__/lib/billing/pro-countdown/breakdown.test.ts --coverage=false; $env:TZ='America/New_York'; npx.cmd jest __tests__/lib/billing/pro-countdown/breakdown.test.ts --coverage=false; Remove-Item Env:TZ`. Expected: PASS in both (the source scan is the platform-independent proof; the runs are supporting evidence).
- [ ] **Step 7: Checkpoint (no commit).** `npx.cmd tsc --noEmit`; Prettier check on the four files.

### Task 2: Phase and end-change classification

**Files:**

- Create: `lib/billing/pro-countdown/phase.ts`
- Test: `__tests__/lib/billing/pro-countdown/phase.test.ts`

**Interfaces:**

- Consumes: `ActiveProCountdownSnapshot`, `ProCountdownPhase`, `EndChange` (Task 1).
- Produces:

```ts
export function derivePhase(
  snapshot: ActiveProCountdownSnapshot,
  nowMs: number
): ProCountdownPhase;
export function classifyEndChange(
  oldEndsAtMs: number,
  newEndsAtMs: number
): EndChange;
```

- [ ] **Step 1: Write the failing tests.** With `snap` = `{ version: 1, serverNow: '2026-12-21T05:44:18.000Z', state: 'ACTIVE', endsAt: '2027-04-08T18:00:00.000Z', expiringAt: '2027-04-05T18:00:00.000Z', accessEndsAt: '2027-04-08T18:50:00.000Z' }`:

```ts
it.each([
  ['2027-04-05T17:59:59.999Z', 'RUNNING'],
  ['2027-04-05T18:00:00.000Z', 'EXPIRING'],
  ['2027-04-08T17:59:59.999Z', 'EXPIRING'],
  ['2027-04-08T18:00:00.000Z', 'ENDED'],
  ['2027-04-08T18:49:59.999Z', 'ENDED'],
  ['2027-04-08T18:50:00.000Z', 'SWITCHING'],
])('derivePhase at %s is %s', (at, phase) => {
  expect(derivePhase(snap, Date.parse(at))).toBe(phase);
});

const H = 3_600_000,
  D = 24 * H,
  t = Date.parse('2027-04-08T18:00:00Z');
it.each([
  [0, { kind: 'NONE' }],
  [59 * 60_000, { kind: 'NONE' }],
  [H, { kind: 'ADDED', amount: { unit: 'hour', value: 1 } }],
  [23 * H, { kind: 'ADDED', amount: { unit: 'hour', value: 23 } }],
  [D, { kind: 'ADDED', amount: { unit: 'day', value: 1 } }],
  [30 * D, { kind: 'ADDED', amount: { unit: 'day', value: 30 } }],
  [30 * D + 20 * H, { kind: 'ADDED', amount: { unit: 'day', value: 30 } }], // a code redeemed after zero carries the lapsed hours (F-5)
  [-1, { kind: 'MOVED_BACK' }],
])('classifyEndChange(delta %i ms)', (delta, expected) => {
  expect(classifyEndChange(t, t + delta)).toEqual(expected);
});
```

- [ ] **Step 2: Run to see it fail** (`npx.cmd jest __tests__/lib/billing/pro-countdown/phase.test.ts --coverage=false`). Expected: FAIL.
- [ ] **Step 3: Implement both** per design §4.5 (phase boundaries are inclusive at the start of each phase) and §4.8 (Δ ≥ 1 h is `ADDED` in whole days rounded down, or whole hours when under a day; 0 ≤ Δ < 1 h is `NONE`; Δ < 0 is `MOVED_BACK`). Only the singular unit literals `'day'` and `'hour'` may appear.
- [ ] **Step 4: Run: PASS.** **Step 5: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; Prettier check on the two files.

### Task 3: The plan-check schedule and its mirror guard

**Files:**

- Create: `lib/billing/pro-countdown/plan-check.ts`
- Test: `__tests__/lib/billing/pro-countdown/plan-check.test.ts`, `__tests__/lib/billing/pro-countdown/plan-check-mirror.test.ts`

**Interfaces:**

- Consumes: the three scheduler entries from Plan 1 (`@Cron` expressions in `money-service/src/crons/crons.scheduler.ts`).
- Produces:

```ts
export const PLAN_CHECK_SCHEDULE: readonly string[]; // ['50 * * * *', '0 1 * * *', '0 4 * * *']
export function nextPlanCheckAfter(
  instantMs: number,
  schedule?: readonly string[]
): number; // strictly after the instant; defaults to PLAN_CHECK_SCHEDULE
```

- [ ] **Step 1: Write the failing tests.** `plan-check.test.ts`:

```ts
const at = (iso: string) => Date.parse(iso);
it.each([
  ['2027-04-08T18:00:00Z', '2027-04-08T18:50:00Z'],
  ['2027-04-09T03:30:00Z', '2027-04-09T03:50:00Z'],
  ['2027-04-09T03:55:00Z', '2027-04-09T04:00:00Z'], // the 04:00 maintenance run beats :50
  ['2027-04-09T04:00:01Z', '2027-04-09T04:50:00Z'],
  ['2027-04-09T00:55:00Z', '2027-04-09T01:00:00Z'], // the 01:00 run beats :50
  ['2027-04-08T18:50:00Z', '2027-04-08T19:50:00Z'], // an exact tick is not "after" itself
  ['2027-12-31T23:55:00Z', '2028-01-01T00:50:00Z'], // year roll-over
  ['2027-02-28T23:55:00Z', '2027-03-01T00:50:00Z'], // month roll-over
  ['2028-02-28T23:55:00Z', '2028-02-29T00:50:00Z'], // leap day
])('with the decided schedule, after %s comes %s', (from, next) => {
  expect(nextPlanCheckAfter(at(from))).toBe(at(next));
});

const TODAY = ['0 1 * * *', '0 4 * * *'];
it.each([
  ['2027-04-08T18:00:00Z', '2027-04-09T01:00:00Z'],
  ['2027-04-09T03:30:00Z', '2027-04-09T04:00:00Z'],
  ['2027-04-09T04:00:01Z', '2027-04-10T01:00:00Z'], // about 21 h: the worst case (F-1)
])("with today's two daily runs, after %s comes %s", (from, next) => {
  expect(nextPlanCheckAfter(at(from), TODAY)).toBe(at(next));
});

it('throws on an expression shape it does not support', () => {
  expect(() => nextPlanCheckAfter(0, ['*/5 * * * *'])).toThrow(
    'Unsupported plan-check cron expression: */5 * * * *'
  );
});
```

`plan-check-mirror.test.ts` (`@jest-environment node`):

```ts
const src = fs.readFileSync(
  path.join(process.cwd(), 'money-service/src/crons/crons.scheduler.ts'),
  'utf8'
);
const cronAbove = (method: string): string => {
  const m = new RegExp(`@Cron\\('([^']+)'\\)\\s+async ${method}\\(`).exec(src);
  if (!m) throw new Error(`no @Cron found above ${method}`);
  return m[1];
};
it('PLAN_CHECK_SCHEDULE equals the @Cron expressions of the entries that run the withdrawal job for code plans', () => {
  const actual = [
    'scheduledDowngradeExpiredResellerCodePlans',
    'scheduledDowngradeExpiredSubscriptions',
    'scheduledDailyMaintenance',
  ]
    .map(cronAbove)
    .sort();
  expect([...PLAN_CHECK_SCHEDULE].sort()).toEqual(actual);
});
```

- [ ] **Step 2: Run to see them fail.** `npx.cmd jest __tests__/lib/billing/pro-countdown/plan-check.test.ts __tests__/lib/billing/pro-countdown/plan-check-mirror.test.ts --coverage=false`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `nextPlanCheckAfter`.** Support exactly two shapes, `M * * * *` (hourly) and `M H * * *` (daily), matched by `^(\d{1,2}) (\*|\d{1,2}) \* \* \*$` with minute 0–59 and hour 0–23. For each expression take the UTC time of that minute (and hour) in the instant's own hour (hourly) or day (daily), add one hour or one day when it is not strictly after the instant, and return the earliest candidate over the schedule. Anything else throws `Error('Unsupported plan-check cron expression: <expression>')`. Export `PLAN_CHECK_SCHEDULE` with the constant above and a comment that names the three scheduler methods it mirrors.
- [ ] **Step 4: Run: PASS** (the mirror test needs Plan 1 in this checkout; if it fails with "no @Cron found", Plan 1 is not merged: stop and report). **Step 5: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; Prettier check on the three files.

### Task 4: The resolver

**Files:**

- Create: `lib/billing/pro-countdown/resolve.ts`
- Test: `__tests__/lib/billing/pro-countdown/resolve.test.ts`

**Interfaces:**

- Consumes: `prepaidProviderOf`, `currentExpiryOf`, `EXPIRING_WINDOW_HOURS`, `nextPlanCheckAfter` and the types.
- Produces:

```ts
export interface ResolveInput {
  user: { tier: string } | null;
  subscription: {
    status: string | null;
    billingProvider: string | null;
    dLocalPaymentId: string | null;
    stripeSubscriptionId: string | null;
    expiresAt: Date | string | null;
  } | null;
  nowMs: number;
}
export interface ResolveOutput {
  snapshot: ProCountdownSnapshot;
  anomaly: ProCountdownAnomaly | null;
}
export function resolveProCountdown(
  input: ResolveInput,
  schedule?: readonly string[]
): ResolveOutput;
```

- [ ] **Step 1: Write the failing tests** (`NOW = Date.parse('2026-12-21T05:44:18.000Z')`; `codeRow(over)` = `{ status: 'ACTIVE', billingProvider: 'RESELLER_CODE', dLocalPaymentId: null, stripeSubscriptionId: null, expiresAt: new Date('2027-04-08T18:00:00.000Z'), ...over }`; `pro = { tier: 'PRO' }`; `NONE` = `{ version: 1, serverNow: '2026-12-21T05:44:18.000Z', state: 'NONE', endsAt: null, expiringAt: null, accessEndsAt: null }`):
  - `ACTIVE for a running Reseller-code plan` → `resolveProCountdown({ user: pro, subscription: codeRow(), nowMs: NOW })` equals `{ snapshot: { version: 1, serverNow: '2026-12-21T05:44:18.000Z', state: 'ACTIVE', endsAt: '2027-04-08T18:00:00.000Z', expiringAt: '2027-04-05T18:00:00.000Z', accessEndsAt: '2027-04-08T18:50:00.000Z' }, anomaly: null }` (`expiringAt` is `endsAt` minus `EXPIRING_WINDOW_HOURS`).
  - `accepts expiresAt as an ISO string` → the same snapshot.
  - `stays ACTIVE after the end date while the row is still ACTIVE (grace)`: `expiresAt: new Date('2026-12-21T05:00:00.000Z')` → `state` `ACTIVE`, `accessEndsAt` `'2026-12-21T05:50:00.000Z'`, later than `endsAt`.
  - `NONE with no anomaly for` (one `it.each` row each; `anomaly` is `null`): a FREE user; no user row; no subscription row (a trial with no code); a card plan (`billingProvider: 'STRIPE', stripeSubscriptionId: 'sub_1'`); dLocal (`billingProvider: 'DLOCAL', dLocalPaymentId: 'pay_1'`); bank transfer; Skrill; `RESELLER_COMP`; an empty provider; a `RESELLER_CODE` row that still carries `stripeSubscriptionId: 'sub_1'`.
  - `NONE with CODE_PLAN_NOT_ACTIVE` for `codeRow({ status: 'CANCELED' })` while `tier` is `PRO`.
  - `NONE with CODE_PLAN_NO_END_DATE` for `codeRow({ expiresAt: null })` and `codeRow({ expiresAt: 'not-a-date' })`.
  - `the snapshot never carries more than the contract keys`: for an ACTIVE and a NONE result, `Object.keys(snapshot).sort()` equals `[...PRO_COUNTDOWN_SNAPSHOT_KEYS].sort()`.
- [ ] **Step 2: Run to see it fail.** **Step 3: Implement** the four-row table of design §4.4: user not PRO → `NONE`; `prepaidProviderOf(row) !== 'RESELLER_CODE'` → `NONE`; `currentExpiryOf(row)` null → `NONE` plus the anomaly (`CODE_PLAN_NOT_ACTIVE` when `status !== 'ACTIVE'`, else `CODE_PLAN_NO_END_DATE`); otherwise `ACTIVE` with `endsAt = currentExpiryOf(row)`, `expiringAt = endsAt − EXPIRING_WINDOW_HOURS`, `accessEndsAt = nextPlanCheckAfter(endsAtMs, schedule)`, all as ISO strings; `serverNow` is `new Date(nowMs).toISOString()`.
- [ ] **Step 4: Run: PASS.** **Step 5: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; Prettier check on the two files.

### Task 5: The server read, kill switch and throttle constant

**Files:**

- Create: `lib/billing/pro-countdown/read.ts`
- Test: `__tests__/lib/billing/pro-countdown/read.test.ts` (`@jest-environment node`)

**Interfaces:**

- Consumes: `resolveProCountdown` (Task 4), `prisma` from `@/lib/db/prisma`, `logger` from `@/lib/logger`, `type RateLimitConfig` from `@/lib/rate-limit`.
- Produces:

```ts
import 'server-only';
export const PRO_COUNTDOWN_RATE_LIMIT: RateLimitConfig; // { limit: 30, windowSeconds: 60, prefix: 'ratelimit:pro-countdown' }
export function isProCountdownEnabled(): boolean; // false only when process.env['PRO_COUNTDOWN_ENABLED'] === 'false'
export function readProCountdownSnapshot(
  userId: string,
  now?: Date
): Promise<ProCountdownSnapshot>;
```

- [ ] **Step 1: Write the failing tests.** Mock `server-only` (`jest.mock('server-only', () => ({}))`), `@/lib/db/prisma` (`user.findUnique`, `subscription.findUnique` as `jest.fn()`), and `@/lib/logger` (`logger.warn`). Tests:
  - `reads only the allowlisted columns`: `prisma.user.findUnique` called with `{ where: { id: 'u1' }, select: { tier: true } }`; `prisma.subscription.findUnique` with `{ where: { userId: 'u1' }, select: { status: true, billingProvider: true, dLocalPaymentId: true, stripeSubscriptionId: true, expiresAt: true } }`.
  - `returns the resolved snapshot using the supplied clock`: a PRO user and a running code row give the Task 4 ACTIVE snapshot for `now = new Date('2026-12-21T05:44:18.000Z')`.
  - `logs one structured warning with the anomaly code only`: a `CANCELED` code row for a PRO user returns the NONE snapshot and `logger.warn` was called once with `('[ProCountdown] anomaly', { anomaly: 'CODE_PLAN_NOT_ACTIVE' })` (no user id in the context).
  - `lets a database failure reject` (the page catches it): `prisma.user.findUnique` rejects → `await expect(readProCountdownSnapshot('u1')).rejects.toThrow()`.
  - `isProCountdownEnabled is false only for the exact value false` via `it.each([[undefined, true], ['true', true], ['', true], ['FALSE', true], ['false', false]])`, restoring the env after each.
  - `the throttle constant is 30 per minute`: `expect(PRO_COUNTDOWN_RATE_LIMIT).toEqual({ limit: 30, windowSeconds: 60, prefix: 'ratelimit:pro-countdown' })`.
- [ ] **Step 2: Run to see it fail.** **Step 3: Implement** the three exports; the two reads run in parallel with `Promise.all`; the anomaly is logged only when `resolveProCountdown` returns one. **Step 4: Run: PASS.** **Step 5: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; Prettier check.

### Task 6: The route

**Files:**

- Create: `app/api/usage/pro-countdown/route.ts`
- Test: `__tests__/api/usage-pro-countdown.test.ts` (`@jest-environment node`; mocking style as `__tests__/api/reseller-redeem.test.ts`)

**Interfaces:**

- Consumes: `getServerSession` (`next-auth`) with `authOptions` (`@/lib/auth/auth-options`), `checkRateLimit` (`@/lib/rate-limit`), and `isProCountdownEnabled`, `readProCountdownSnapshot`, `PRO_COUNTDOWN_RATE_LIMIT` (Task 5).
- Produces: `GET(): Promise<NextResponse>` and `export const dynamic = 'force-dynamic'`. Answers: `200` snapshot; `401 { code: 'UNAUTHORIZED' }`; `503 { code: 'DISABLED' }`; `429 { code: 'RATE_LIMITED' }` with `Retry-After`; `500 { code: 'SNAPSHOT_FAILED' }`. Every answer carries `Cache-Control: no-store`. Plan 3's hook calls `GET /api/usage/pro-countdown`.

- [ ] **Step 1: Write the failing tests** (mock `next-auth`, `@/lib/auth/auth-options` as `{ authOptions: {} }`, `@/lib/rate-limit`, and `@/lib/billing/pro-countdown/read` with the three exports; `beforeEach`: enabled, session `{ user: { id: 'u1' } }`, limiter `{ success: true, limit: 30, remaining: 29, reset: 0 }`, read resolves the Appendix A ACTIVE snapshot). Each test also asserts `res.headers.get('cache-control')` is `no-store`:
  - `answers 200 with the snapshot`; the body equals the snapshot and `mockRead` was called with `'u1'`.
  - `throttles per user with the 30 per minute configuration`: `checkRateLimit` called with `('u1', { limit: 30, windowSeconds: 60, prefix: 'ratelimit:pro-countdown' })`.
  - `answers 401 without a session and never reads`.
  - `answers 503 DISABLED when the kill switch is off and never reads`.
  - `answers 429 with Retry-After from the window reset`: with `jest.useFakeTimers().setSystemTime(new Date('2026-12-21T05:44:18Z'))` and `reset = Math.floor(Date.now() / 1000) + 42`, the header is `'42'`; a `reset` already in the past gives `'1'`.
  - `fails open when the limiter throws`: `checkRateLimit` rejects, `console.warn` is spied, the answer is 200.
  - `answers 500 SNAPSHOT_FAILED without internals`: the read rejects with `new Error('db secret')`; the body's keys are exactly `['code']` and the serialized body does not contain `db secret`.
- [ ] **Step 2: Run to see it fail.** `npx.cmd jest __tests__/api/usage-pro-countdown.test.ts --coverage=false`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `GET`** in this order: kill switch (503), session (401), throttle in a `try` that logs a warning and continues if it throws (429 when `success` is false, `Retry-After = max(1, reset − now in seconds)`), read in a `try` (200, or log `error.name` only and answer 500). Only `GET` and `dynamic` are exported.
- [ ] **Step 4: Run: PASS.** **Step 5: The dictionary guard.** `npx.cmd jest __tests__/lib/i18n/route-handlers-and-dictionaries.test.ts --coverage=false`. Expected: PASS. **Step 6: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; Prettier check.

### Task 7: Gates and session close

**Files:**

- Modify: `.claude/state/current-state.md` (new entry at the top; rotate per the protocol)

**Interfaces:** none.

- [ ] **Step 1: Everything new, then its neighbours.** `npx.cmd jest __tests__/lib/billing __tests__/lib/dlocal __tests__/lib/stripe __tests__/api/usage-pro-countdown.test.ts --coverage=false`. Expected: PASS (the neighbours are untouched; this proves the imports did not disturb them).
- [ ] **Step 2: Types and lint.** `npx.cmd tsc --noEmit` (from `D:\SaaS`) exits 0; `npx.cmd eslint lib/billing/pro-countdown app/api/usage/pro-countdown __tests__/lib/billing/pro-countdown __tests__/api/usage-pro-countdown.test.ts` reports no errors; Prettier check on every new file.
- [ ] **Step 3: Session entry** per `session-lifecycle.md` ("Close"): slug `pro-countdown-core`, action-first. **Needs from Davin:** merge Plan 2 so Plan 3 can build on it. **Changed & verified:** the files created and the test counts. **Unconfirmed:** nothing renders these yet; the schedule constant depends on Plan 1 being deployed first. Rotate if needed and run `node scripts/agents/check-operating-docs.mjs`.
- [ ] **Step 4: Report to Davin** (three parts). Do not start Plan 3 until Plan 2 is merged.
