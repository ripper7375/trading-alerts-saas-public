# Hourly Plan Check for Reseller-Code Plans (WU-0) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Withdraw expired Reseller-code PRO plans within about an hour instead of up to about 21 hours, without changing any existing schedule or any other plan type.

**Architecture:** `SubscriptionCronService.downgradeExpiredSubscriptions` gains an optional `resellerCodeOnly` flag that narrows its query to Reseller-code rows. `CronsScheduler` gains one new scheduled entry, hourly at minute 50 UTC, that runs the job with that flag behind the same `CRON_ENABLED` gate and one-winner lock as every other entry. The 01:00 and 04:00 UTC runs are not touched.

**Tech Stack:** NestJS with `@nestjs/schedule`, Prisma (the money-service client), Jest with ts-jest.

**Spec:** `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-architecture-design.md` — §2.5 (how PRO ends), §4.5 (when the plan check runs), §13 (WU-0), §14.1 (OD-1), §14.3 (OD-8, option Y).

## Global Constraints

- **Approved scope only.** OD-1 (hourly plan check) and OD-8 option Y (Reseller-code plans only, as a new entry) were approved by Davin on 2026-12-21. Nothing else in `money-service` changes: no other `@Cron` line, no controller endpoint (`POST cron-trigger/downgrade-expired-subscriptions` already runs the unfiltered job that covers code plans), and no change to what the job writes per row.
- **Exact values:** expression `50 * * * *` (UTC); job and lock name `downgrade-expired-reseller-code-plans`; methods `handleDowngradeExpiredResellerCodePlans` and `scheduledDowngradeExpiredResellerCodePlans`; option `resellerCodeOnly` (default `false`).
- **Filter meaning** — the repo's `prepaidProviderOf(row) === 'RESELLER_CODE'`: `billingProvider = 'RESELLER_CODE'`, `dLocalPaymentId = null`, `stripeSubscriptionId = null`; the job still requires `status = 'ACTIVE'` and `expiresAt < now`.
- **Run Jest here with `--moduleFileExtensions ts js json`** (see `README.md`, "Checkout traps"): stale untracked `*.js` files in other `money-service/src` folders otherwise shadow the sources (the ones in `src/crons` were deleted with Davin's approval). Do not delete more without his word.
- **Commit, push and deploy only when Davin asks.** Each task ends with a checkpoint. Merging and deploying `money-service` is Davin's.
- **Access semantics:** this changes when Reseller-code users lose PRO (approved). Do not touch payment, webhook or auth code.
- **Overlap is not hardened here.** The new entry runs at :50, 50 minutes away from the 01:00 and 04:00 runs, and every entry takes its own one-winner lock. The per-row write stays an unconditional `update`, as today (design §13, "Verify at build" item 2: negligible; a conditional write is out of scope).

## Review Focus

1. A row with `billingProvider = 'RESELLER_CODE'` that still carries a Stripe subscription id or a dLocal payment id is not a code plan; the hourly entry must not withdraw it (Task 1 pins all three filter keys).
2. A bank-transfer plan with a slip in review must be untouched by the hourly entry (F-8): the query names `billingProvider: 'RESELLER_CODE'`, so no other provider matches (Task 1).
3. The 01:00 and 04:00 runs behave exactly as before: no provider key in their query (Task 1), and their pinned expressions are unchanged (Task 2: the existing metadata test stays green without being edited).
4. A dry run with the filter writes nothing (Task 1).
5. Running the job twice in a row finds nothing the second time: the query keeps `status: 'ACTIVE'` and a withdrawn row becomes `CANCELED` (Task 1).
6. `CRON_ENABLED` off, or another instance holding the lock, skips the new entry (Task 2 adds it to the existing every-entry test lists).

---

### Task 1: The `resellerCodeOnly` option

**Files:**

- Modify: `money-service/src/crons/subscription.service.ts` (`DowngradeExpiredOptions`, `downgradeExpiredSubscriptions`)
- Test: `money-service/src/crons/subscription.service.spec.ts` (inside `describe('downgradeExpiredSubscriptions')`)

**Interfaces:**

- Consumes: `prepaidRowsWhere()` (already used by the method).
- Produces: `DowngradeExpiredOptions.resellerCodeOnly?: boolean` (default `false`). Task 2 calls `downgradeExpiredSubscriptions({ resellerCodeOnly: true })`.

- [ ] **Step 1: Baseline.** From `D:\SaaS\money-service` run the whole suite `npx.cmd jest --moduleFileExtensions ts js json 2>&1 | Select-Object -Last 8` and `npx.cmd tsc --noEmit`. Expected: all suites pass and `tsc` exits 0. Note the `Tests:` total. If either fails before any change, stop and report it.
- [ ] **Step 2: Write the four failing tests** in the existing `describe`, reusing its `prismaMock`, `service` and `testFactories`:

```ts
const yesterday = (): Date => new Date(Date.now() - 24 * 60 * 60 * 1000);
const codePlanRow = () => ({
  id: 'sub-code',
  userId: 'user-code',
  status: 'ACTIVE',
  billingProvider: 'RESELLER_CODE',
  planType: 'MONTHLY',
  expiresAt: yesterday(),
});
const whereOfFirstQuery = (): Record<string, unknown> =>
  (
    prismaMock.subscription.findMany.mock.calls[0] as unknown as [
      { where: Record<string, unknown> },
    ]
  )[0].where;

it('limits the query to Reseller-code plans when resellerCodeOnly is true', async () => {
  prismaMock.subscription.findMany.mockResolvedValue([] as never);
  prismaMock.user.findMany.mockResolvedValue([] as never);

  await service.downgradeExpiredSubscriptions({ resellerCodeOnly: true });

  expect(whereOfFirstQuery()).toMatchObject({
    status: 'ACTIVE',
    billingProvider: 'RESELLER_CODE',
    dLocalPaymentId: null,
    stripeSubscriptionId: null,
    expiresAt: { lt: expect.any(Date) },
  });
  expect(whereOfFirstQuery()['OR']).toBeDefined(); // the prepaid-rows condition still applies
});

it('adds no provider filter by default, so the 01:00 and 04:00 runs still cover every prepaid plan', async () => {
  prismaMock.subscription.findMany.mockResolvedValue([] as never);
  prismaMock.user.findMany.mockResolvedValue([] as never);

  await service.downgradeExpiredSubscriptions();

  for (const key of [
    'billingProvider',
    'dLocalPaymentId',
    'stripeSubscriptionId',
  ]) {
    expect(whereOfFirstQuery()).not.toHaveProperty(key);
  }
});

it('withdraws a Reseller-code plan found by the filtered query', async () => {
  prismaMock.subscription.findMany.mockResolvedValue([codePlanRow()] as never);
  prismaMock.user.findMany.mockResolvedValue([
    testFactories.createUser({
      id: 'user-code',
      email: 'code@test.com',
      tier: 'PRO',
    }),
  ] as never);

  const result = await service.downgradeExpiredSubscriptions({
    resellerCodeOnly: true,
  });

  expect(prismaMock.user.update).toHaveBeenCalledWith({
    where: { id: 'user-code' },
    data: { tier: 'FREE' },
  });
  expect(prismaMock.subscription.update).toHaveBeenCalledWith({
    where: { id: 'sub-code' },
    data: { status: 'CANCELED' },
  });
  expect(result.downgrades).toHaveLength(1);
});

it('writes nothing in a dry run with resellerCodeOnly', async () => {
  prismaMock.subscription.findMany.mockResolvedValue([codePlanRow()] as never);
  prismaMock.user.findMany.mockResolvedValue([
    testFactories.createUser({
      id: 'user-code',
      email: 'code@test.com',
      tier: 'PRO',
    }),
  ] as never);

  const result = await service.downgradeExpiredSubscriptions({
    resellerCodeOnly: true,
    dryRun: true,
  });

  expect(prismaMock.user.update).not.toHaveBeenCalled();
  expect(prismaMock.subscription.update).not.toHaveBeenCalled();
  expect(result.processed).toBe(1);
});
```

- [ ] **Step 3: Run them to see them fail.** `npx.cmd jest src/crons/subscription.service.spec.ts --moduleFileExtensions ts js json -t "resellerCodeOnly"` from `D:\SaaS\money-service`. Expected: FAIL (a TypeScript error: `resellerCodeOnly` does not exist on `DowngradeExpiredOptions`).
- [ ] **Step 4: Implement.** Add `resellerCodeOnly?: boolean` with a doc comment to `DowngradeExpiredOptions`. In `downgradeExpiredSubscriptions`, default it to `false` and, when `true`, spread `{ billingProvider: 'RESELLER_CODE', dLocalPaymentId: null, stripeSubscriptionId: null }` into the existing `where` after `...prepaidRowsWhere()`. The query is then `{ status: 'ACTIVE', OR: [...], billingProvider, dLocalPaymentId, stripeSubscriptionId, expiresAt: { lt: now } }`; top-level keys are ANDed, so no other provider can match. Leave the per-row write exactly as it is.
- [ ] **Step 5: Run the whole spec.** Same command without `-t`. Expected: PASS, including every existing downgrade test unedited.
- [ ] **Step 6: Checkpoint (no commit).** `npx.cmd tsc --noEmit` from `D:\SaaS\money-service` exits 0; from `D:\SaaS` run `npx.cmd prettier --check --end-of-line auto money-service/src/crons/subscription.service.ts money-service/src/crons/subscription.service.spec.ts`. Expected: "All matched files use Prettier code style!".

### Task 2: The hourly scheduler entry

**Files:**

- Modify: `money-service/src/crons/crons.scheduler.ts`
- Test: `money-service/src/crons/crons.scheduler.spec.ts`

**Interfaces:**

- Consumes: `SubscriptionCronService.downgradeExpiredSubscriptions({ resellerCodeOnly: true })` (Task 1), `DowngradeExpiredResult` (already imported).
- Produces: `CronsScheduler.handleDowngradeExpiredResellerCodePlans(): Promise<DowngradeExpiredResult>` and `CronsScheduler.scheduledDowngradeExpiredResellerCodePlans(): Promise<void>` decorated `@Cron('50 * * * *')`. Plan 2's `PLAN_CHECK_SCHEDULE` mirrors this expression, and its guard test reads it from this file.

- [ ] **Step 1: Write the failing tests** in `crons.scheduler.spec.ts`, in four places:
  1. In the `describe` that holds `scheduledMethods` and `underlyingHandlerFor` (near line 300): add `'scheduledDowngradeExpiredResellerCodePlans'` to the union type, to the `scheduledMethods` array, and `scheduledDowngradeExpiredResellerCodePlans: 'handleDowngradeExpiredResellerCodePlans'` to `underlyingHandlerFor`.
  2. In the `jobs` list of "one winner per firing across instances" (near line 479): add `['scheduledDowngradeExpiredResellerCodePlans', 'handleDowngradeExpiredResellerCodePlans', 'downgrade-expired-reseller-code-plans']`. The existing "covers every @Cron entry point" test fails until the method exists.
  3. In "delegation to Files 2/6-3/6 services", next to the existing downgrade test, add:

```ts
it('handleDowngradeExpiredResellerCodePlans runs the withdrawal job for Reseller-code plans only', async () => {
  await scheduler.handleDowngradeExpiredResellerCodePlans();
  expect(
    subscriptionCronMock.downgradeExpiredSubscriptions
  ).toHaveBeenCalledTimes(1);
  expect(
    subscriptionCronMock.downgradeExpiredSubscriptions
  ).toHaveBeenCalledWith({ resellerCodeOnly: true });
});

it('handleDowngradeExpiredSubscriptions still runs the unfiltered job', async () => {
  await scheduler.handleDowngradeExpiredSubscriptions();
  expect(
    subscriptionCronMock.downgradeExpiredSubscriptions
  ).toHaveBeenCalledWith();
});
```

4. In "@Cron schedule metadata (DECISION-LOG F84)" add:

```ts
it('the plan check for Reseller-code plans runs hourly at :50 UTC (OD-1, OD-8 option Y)', () => {
  expect(cronTimeOf('scheduledDowngradeExpiredResellerCodePlans')).toBe(
    '50 * * * *'
  );
});
```

Do **not** edit "leaves every other job on its original vercel.json timing": it must keep passing as written, which proves no existing line moved.

- [ ] **Step 2: Run the spec to see it fail.** `npx.cmd jest src/crons/crons.scheduler.spec.ts --moduleFileExtensions ts js json`. Expected: FAIL (the new method does not exist).
- [ ] **Step 3: Implement `handleDowngradeExpiredResellerCodePlans`** in `crons.scheduler.ts`, right after `handleDowngradeExpiredSubscriptions`: it calls `this.subscriptionCron.downgradeExpiredSubscriptions({ resellerCodeOnly: true })`, logs `[CRON] Downgraded ${n} Reseller-code plan(s)` through the existing `logger`, and returns the result. Leave `handleDowngradeExpiredSubscriptions` calling the job with no argument.
- [ ] **Step 4: Implement `scheduledDowngradeExpiredResellerCodePlans`**, right after `scheduledDowngradeExpiredSubscriptions` in the decorated block: `@Cron('50 * * * *')`, body `await this.runScheduled('downgrade-expired-reseller-code-plans', () => this.handleDowngradeExpiredResellerCodePlans());`. In the file header comment, add "downgrade-expired-reseller-code-plans (hourly at :50, OD-1/OD-8)" to the sentence that lists the exceptions to "UTC expressions are copied verbatim from vercel.json".
- [ ] **Step 5: Run the spec.** Same command. Expected: PASS, including "covers every @Cron entry point", the per-entry lock and `CRON_ENABLED` tests for the new entry, and the unedited "original vercel.json timing" test.
- [ ] **Step 6: Checkpoint (no commit).** `npx.cmd tsc --noEmit` from `D:\SaaS\money-service` exits 0; Prettier check from `D:\SaaS` on `money-service/src/crons/crons.scheduler.ts` and `money-service/src/crons/crons.scheduler.spec.ts`.

### Task 3: Gates and session close

**Files:**

- Modify: `.claude/state/current-state.md` (new entry at the top; rotate per the protocol)

**Interfaces:** none.

- [ ] **Step 1: Whole suite.** From `D:\SaaS\money-service`: `npx.cmd jest --moduleFileExtensions ts js json 2>&1 | Select-Object -Last 8`. Expected: all suites pass; the `Tests:` total is the Task 1 baseline plus the 4 + 3 tests you added (the count of the existing per-entry `it.each` tests also grows by the new entry; explain any other difference).
- [ ] **Step 2: Types and format.** `npx.cmd tsc --noEmit` (money-service) exits 0; Prettier check on the four changed files.
- [ ] **Step 3: Session entry** per `.claude/protocols/session-lifecycle.md` ("Close"): slug `pro-countdown-wu0`, action-first. **Needs from Davin:** merge and deploy `money-service` before any monolith work of Plan 2 and 3 ships; confirm the Railway service has `CRON_ENABLED=true` and runs in UTC (no `TZ` override) because the schedule mirror and the user-facing time assume it; decide whether to delete the untracked compiled `*.js` files in `money-service/src` (they shadow the sources under Jest's default config). **Changed & verified:** the four files and the test totals. **Unconfirmed:** when `TIER_DOWNGRADED` notices and any e-mail they drive are sent after this change (within the hour, at any time of day, instead of 08:00 or 11:00 in GMT+7). Then rotate if the file now holds 3 entries and run `node scripts/agents/check-operating-docs.mjs`.
- [ ] **Step 4: Report to Davin** with the same three parts (needs, changed and verified, unconfirmed). Do not deploy.
