/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import {
  PLAN_CHECK_SCHEDULE,
  TRIAL_CHECK_SCHEDULE,
} from '@/lib/billing/pro-countdown/plan-check';
import { PENDING_SLIP_GRACE_HOURS } from '@/lib/billing/pro-countdown/resolve';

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

it('TRIAL_CHECK_SCHEDULE equals the @Cron expression of the job that withdraws trials', () => {
  expect([...TRIAL_CHECK_SCHEDULE]).toEqual([
    cronAbove('scheduledExpireNoCardTrials'),
  ]);
});

it('a slip in review holds PRO for as long as money-service holds it', () => {
  const service = fs.readFileSync(
    path.join(process.cwd(), 'money-service/src/crons/subscription.service.ts'),
    'utf8'
  );
  const grace = /const PENDING_SLIP_GRACE_MS = (\d+) \* 60 \* 60 \* 1000;/.exec(
    service
  );
  expect(Number(grace?.[1])).toBe(PENDING_SLIP_GRACE_HOURS);
  expect(service).toMatch(
    /status: 'PENDING_REVIEW',\s+submittedAt: \{\s+gt: new Date\(now\.getTime\(\) - PENDING_SLIP_GRACE_MS\),/
  );
});
