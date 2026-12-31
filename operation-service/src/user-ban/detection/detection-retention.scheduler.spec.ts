/**
 * The daily job (order UB-6a, section 4.4): expired signals are deleted, and an address older than
 * the raw-address period is removed from the rows that stay.
 */

import type { PrismaService } from '../../prisma/prisma.service';
import type { CronLockService } from '../../alert-engine/cron-lock.service';
import type { RedisService } from '../../redis/redis.service';
import type { UserBanConfigService } from '../user-ban-config.service';

import { DetectionRetentionScheduler } from './detection-retention.scheduler';

const NOW = new Date('2026-12-31T12:00:00.000Z');
const DAY = 86_400_000;

function setup(won = true) {
  const deleteMany = jest.fn().mockResolvedValue({ count: 3 });
  const updateMany = jest.fn().mockResolvedValue({ count: 0 });
  const acquire = jest.fn().mockResolvedValue(won);
  const xtrim = jest.fn().mockResolvedValue(0);
  const scheduler = new DetectionRetentionScheduler(
    {
      securitySignal: { deleteMany, updateMany },
    } as unknown as PrismaService,
    { rawIpDays: async () => 90 } as unknown as UserBanConfigService,
    { acquire } as unknown as CronLockService,
    { getClient: () => ({ xtrim }) } as unknown as RedisService
  );
  return { scheduler, deleteMany, updateMany, acquire, xtrim };
}

describe('DetectionRetentionScheduler', () => {
  it('deletes what is past its date and clears old addresses', async () => {
    const { scheduler, deleteMany, updateMany } = setup();
    await scheduler.run(NOW);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { retainUntil: { lt: NOW } },
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        createdAt: { lt: new Date(NOW.getTime() - 90 * DAY) },
        ip: { not: null },
      },
      data: { ip: null },
    });
  });

  it('removes unread signals older than the raw-address period from the stream', async () => {
    const { scheduler, xtrim } = setup();
    await scheduler.run(NOW);
    // Exact, not `~`: an approximate trim leaves a short stream untouched.
    expect(xtrim).toHaveBeenCalledWith(
      'ub:sig',
      'MINID',
      NOW.getTime() - 90 * DAY
    );
  });

  it('still deletes the rows when the stream cannot be trimmed', async () => {
    const { scheduler, deleteMany, xtrim } = setup();
    xtrim.mockRejectedValueOnce(new Error('redis away'));
    await expect(scheduler.run(NOW)).resolves.toBeUndefined();
    expect(deleteMany).toHaveBeenCalled();
  });

  it('does nothing until the worker enables it', async () => {
    const { scheduler, deleteMany, acquire } = setup();
    await scheduler.tick();
    expect(acquire).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('runs once a day across restarts, by a lock that lasts almost a day', async () => {
    const { scheduler, deleteMany, acquire } = setup();
    scheduler.enable();
    await scheduler.tick();
    expect(acquire).toHaveBeenCalledWith('ub-signal-retention', DAY - 60_000);
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  it('skips the run another process holds', async () => {
    const { scheduler, deleteMany } = setup(false);
    scheduler.enable();
    await scheduler.tick();
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('logs a failed run instead of throwing', async () => {
    const { scheduler, deleteMany } = setup();
    deleteMany.mockRejectedValueOnce(new Error('database away'));
    scheduler.enable();
    await expect(scheduler.tick()).resolves.toBeUndefined();
  });
});
