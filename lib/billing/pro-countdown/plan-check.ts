/**
 * When the platform next withdraws PRO from an ended Reseller-code plan
 * (design doc §4.5) or an ended free-sample trial (D-4). The meter shows this
 * as "PRO features stay available until about ...", so it must match the
 * scheduler in money-service.
 *
 * A guard test (plan-check-mirror.test.ts) reads the scheduler source and
 * fails if these expressions drift from the entries that run the two
 * withdrawal jobs.
 *
 * @module lib/billing/pro-countdown/plan-check
 */

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * Mirrors three methods of money-service/src/crons/crons.scheduler.ts:
 * `scheduledDowngradeExpiredResellerCodePlans` (hourly, :50),
 * `scheduledDowngradeExpiredSubscriptions` (01:00 UTC) and
 * `scheduledDailyMaintenance` (04:00 UTC, task 3).
 */
export const PLAN_CHECK_SCHEDULE: readonly string[] = [
  '50 * * * *',
  '0 1 * * *',
  '0 4 * * *',
];

/**
 * Mirrors `scheduledExpireNoCardTrials` (hourly, :10), the only job that
 * withdraws a trial that has no subscription row.
 */
export const TRIAL_CHECK_SCHEDULE: readonly string[] = ['10 * * * *'];

const SHAPE = /^(\d{1,2}) (\*|\d{1,2}) \* \* \*$/;

function candidateAfter(instantMs: number, expression: string): number {
  const m = SHAPE.exec(expression);
  const minute = m ? Number(m[1]) : NaN;
  const hourly = m ? m[2] === '*' : false;
  const hour = m && !hourly ? Number(m[2]) : 0;
  if (!m || minute > 59 || hour > 23) {
    throw new Error(`Unsupported plan-check cron expression: ${expression}`);
  }
  if (hourly) {
    const tick = Math.floor(instantMs / HOUR_MS) * HOUR_MS + minute * MINUTE_MS;
    return tick > instantMs ? tick : tick + HOUR_MS;
  }
  const tick =
    Math.floor(instantMs / DAY_MS) * DAY_MS +
    hour * HOUR_MS +
    minute * MINUTE_MS;
  return tick > instantMs ? tick : tick + DAY_MS;
}

/** The first scheduled run strictly after `instantMs` (UTC). */
export function nextPlanCheckAfter(
  instantMs: number,
  schedule: readonly string[] = PLAN_CHECK_SCHEDULE
): number {
  return Math.min(...schedule.map((e) => candidateAfter(instantMs, e)));
}
