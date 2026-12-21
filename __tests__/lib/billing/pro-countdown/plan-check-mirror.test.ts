/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';
import { PLAN_CHECK_SCHEDULE } from '@/lib/billing/pro-countdown/plan-check';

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
