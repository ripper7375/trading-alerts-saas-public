/**
 * The remittance jobs and their lock: the expiry lock must live under its one-minute cadence, not
 * the ten minutes CronLockService gives by default.
 */

import { CronLockService } from '../crons/cron-lock.service';
import type { RedisService } from '../redis/redis.service';

import type { RemittanceMaintenanceService } from './remittance-maintenance.service';
import { RemittanceCron } from './remittance.cron';

function setup(won: string | null = 'OK') {
  const set = jest.fn().mockResolvedValue(won);
  const redis = { getClient: () => ({ set }) } as unknown as RedisService;
  const maintenance = {
    expireDueOrders: jest.fn().mockResolvedValue({ expired: 0, failed: 0 }),
    reconcileLedgers: jest
      .fn()
      .mockResolvedValue({ checked: 0, drifted: [], failed: 0 }),
  };
  const cron = new RemittanceCron(
    new CronLockService(redis),
    maintenance as unknown as RemittanceMaintenanceService
  );
  return { cron, set, maintenance };
}

/** The cron expression `@Cron` stored on a method. */
const expressionOf = (method: unknown): string =>
  (
    Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', method as object) as {
      cronTime: string;
    }
  ).cronTime;

describe('RemittanceCron', () => {
  const original = process.env['CRON_ENABLED'];
  beforeEach(() => {
    process.env['CRON_ENABLED'] = 'true';
  });
  afterAll(() => {
    process.env['CRON_ENABLED'] = original;
  });

  it('runs the expiry every minute under a 45 second lock', async () => {
    const { cron, set, maintenance } = setup();

    await cron.scheduledExpireOrders();

    expect(expressionOf(RemittanceCron.prototype.scheduledExpireOrders)).toBe(
      '* * * * *'
    );
    expect(set).toHaveBeenCalledWith(
      'money:cron-lock:remittance-expire-orders',
      expect.any(String),
      'PX',
      45_000,
      'NX'
    );
    expect(maintenance.expireDueOrders).toHaveBeenCalledTimes(1);
  });

  it('runs the reconciliation daily under the default lock', async () => {
    const { cron, set, maintenance } = setup();

    await cron.scheduledReconcileLedgers();

    expect(
      expressionOf(RemittanceCron.prototype.scheduledReconcileLedgers)
    ).toBe('20 3 * * *');
    expect(set.mock.calls[0]![3]).toBe(10 * 60 * 1000);
    expect(maintenance.reconcileLedgers).toHaveBeenCalledTimes(1);
  });

  it('does nothing when another instance won the run', async () => {
    const { cron, maintenance } = setup(null);

    await cron.scheduledExpireOrders();
    await cron.scheduledReconcileLedgers();

    expect(maintenance.expireDueOrders).not.toHaveBeenCalled();
    expect(maintenance.reconcileLedgers).not.toHaveBeenCalled();
  });

  it('does nothing, and takes no lock, unless CRON_ENABLED is "true"', async () => {
    delete process.env['CRON_ENABLED'];
    const { cron, set, maintenance } = setup();

    await cron.scheduledExpireOrders();
    await cron.scheduledReconcileLedgers();

    expect(set).not.toHaveBeenCalled();
    expect(maintenance.expireDueOrders).not.toHaveBeenCalled();
    expect(maintenance.reconcileLedgers).not.toHaveBeenCalled();
  });
});
