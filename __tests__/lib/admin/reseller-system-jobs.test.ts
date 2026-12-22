/**
 * @jest-environment node
 */

/**
 * The Reseller crons (Milestones 3 and 4, View Bonus v2 M4) are registered everywhere an admin or the platform needs
 * them: the `/admin/system/jobs` registry, money-service's trigger controller and scheduler, the
 * generated money-api client, and (for the retention route) `vercel.json` on a free minute.
 */

import fs from 'fs';
import path from 'path';

import { SYSTEM_CRON_JOBS, SYSTEM_CRON_JOB_IDS } from '@/lib/admin/system-jobs';

const read = (rel: string): string =>
  fs.readFileSync(path.join(process.cwd(), rel), 'utf8').replace(/\r\n/g, '\n');

const RESELLER_JOBS: Array<[string, string, string, string]> = [
  [
    'expire-reseller-contracts',
    'handleExpireResellerContracts',
    'scheduledExpireResellerContracts',
    '30 0 * * *',
  ],
  [
    'expire-pending-reseller-codes',
    'handleExpirePendingResellerCodes',
    'scheduledExpirePendingResellerCodes',
    '45 0 * * *',
  ],
  [
    'reseller-sla-alerts',
    'handleResellerSlaAlerts',
    'scheduledResellerSlaAlerts',
    '0 8 * * *',
  ],
  [
    'create-reseller-bonus-payout-batch',
    'handleCreateResellerBonusPayoutBatch',
    'scheduledCreateResellerBonusPayoutBatch',
    '0 2 5 * *',
  ],
];

describe.each(RESELLER_JOBS)('%s', (id, handler, scheduled, cron) => {
  const controller = read('money-service/src/crons/cron-trigger.controller.ts');
  const scheduler = read('money-service/src/crons/crons.scheduler.ts');

  it('is in the admin registry with its i18n keys in every dictionary', () => {
    expect(SYSTEM_CRON_JOB_IDS.has(id)).toBe(true);
    const job = SYSTEM_CRON_JOBS.find((j) => j.id === id);
    expect(job).toBeDefined();
    for (const file of fs.readdirSync(
      path.join(process.cwd(), 'lib/i18n/dictionaries')
    )) {
      const dict = JSON.parse(read(`lib/i18n/dictionaries/${file}`)) as Record<
        string,
        string
      >;
      expect(typeof dict[job!.labelKey]).toBe('string');
      expect(typeof dict[job!.descriptionKey]).toBe('string');
    }
  });

  it('has a trigger endpoint that calls the same scheduler handler the schedule runs', () => {
    expect(controller).toContain(`@Post('${id}')`);
    expect(controller).toContain(`this.scheduler.${handler}()`);
    expect(scheduler).toContain(`async ${scheduled}()`);
    expect(scheduler).toContain(`@Cron('${cron}')`);
    expect(scheduler).toContain(`this.runScheduled('${id}'`);
  });

  it('is in the generated money-api client', () => {
    expect(read('lib/api/generated/money-api/schema.ts')).toMatch(
      new RegExp(`["']/v1/cron-trigger/${id}["']`)
    );
  });
});

describe('every registered job has a trigger endpoint', () => {
  it('matches the controller one to one for the registry ids', () => {
    const controller = read(
      'money-service/src/crons/cron-trigger.controller.ts'
    );
    for (const job of SYSTEM_CRON_JOBS) {
      expect(controller).toContain(`@Post('${job.id}')`);
    }
  });
});

describe('the generated client carries the Step-Up paths', () => {
  it.each([
    '/v1/reseller/payout-batches/{batchId}/prepare',
    '/v1/reseller/payout-batches/{batchId}/complete',
    '/v1/reseller/payout-batches/{batchId}/mark-funded',
    '/v1/reseller/payout-batches/{batchId}/cancel',
    '/v1/reseller/wise-recipient',
    '/v1/reseller/settlements/{settlementId}/confirm',
    '/v1/reseller/settlements/{settlementId}/refund',
    '/v1/reseller/contracts/{contractId}/terminate-breach',
    '/v1/reseller/resellers/{id}/payout-details/reveal',
    '/v1/reseller/bonus-claims/{claimId}/decide',
  ])('%s', (route) => {
    expect(read('lib/api/generated/money-api/schema.ts')).toContain(route);
    expect(
      read('docs/open-api-documents/generated/money-service-openapi.json')
    ).toContain(`"${route}"`);
  });
});

describe('vercel.json', () => {
  const config = JSON.parse(read('vercel.json')) as {
    crons: Array<{ path: string; schedule: string }>;
  };

  it('schedules the retention route daily, on a minute no other cron uses', () => {
    const entry = config.crons.find(
      (c) => c.path === '/api/cron/reseller-retention'
    );
    expect(entry).toEqual({
      path: '/api/cron/reseller-retention',
      schedule: '17 4 * * *',
    });
    const same = config.crons.filter((c) => c.schedule === entry!.schedule);
    expect(same).toHaveLength(1);
  });
});
