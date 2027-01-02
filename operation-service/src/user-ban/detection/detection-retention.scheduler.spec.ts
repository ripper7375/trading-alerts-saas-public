/**
 * The daily job (order UB-6a, section 4.4): expired signals are deleted, and an address older than
 * the raw-address period is removed from the rows that stay. UB-7a adds the device and sign-up
 * rows past their age (design §13).
 */

import { Logger } from '@nestjs/common';

import { createUserBanDbFake, type Row } from '../../../test/user-ban-db-fake';
import type { PrismaService } from '../../prisma/prisma.service';
import type { CronLockService } from '../../alert-engine/cron-lock.service';
import type { RedisService } from '../../redis/redis.service';
import type { UserBanConfigService } from '../user-ban-config.service';

import { DetectionRetentionScheduler } from './detection-retention.scheduler';

const NOW = new Date('2026-12-31T12:00:00.000Z');
const DAY = 86_400_000;

function setup(
  won = true,
  initial: Parameters<typeof createUserBanDbFake>[0] = {},
  months = { device: 13, signupEvent: 12 }
) {
  const db = createUserBanDbFake(initial);
  const deleteMany = jest.fn().mockResolvedValue({ count: 3 });
  const updateMany = jest.fn().mockResolvedValue({ count: 0 });
  const acquire = jest.fn().mockResolvedValue(won);
  const xtrim = jest.fn().mockResolvedValue(0);
  const scheduler = new DetectionRetentionScheduler(
    {
      ...db.prisma,
      securitySignal: { deleteMany, updateMany },
    } as unknown as PrismaService,
    {
      rawIpDays: async () => 90,
      deviceMonths: async () => months.device,
      signupEventMonths: async () => months.signupEvent,
    } as unknown as UserBanConfigService,
    { acquire } as unknown as CronLockService,
    { getClient: () => ({ xtrim }) } as unknown as RedisService
  );
  return { db, scheduler, deleteMany, updateMany, acquire, xtrim };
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

describe('DetectionRetentionScheduler: device and sign-up rows', () => {
  // 13 months before NOW is 2025-11-30, 12 months before it 2025-12-31.
  const OLD = new Date('2025-11-29T00:00:00.000Z');
  const RECENT = new Date('2025-12-02T00:00:00.000Z');
  const OLD_EVENT = new Date('2025-12-30T00:00:00.000Z');
  const RECENT_EVENT = new Date('2026-01-02T00:00:00.000Z');

  const account = (id: string, accountStatus = 'ACTIVE'): Row => ({
    id,
    accountStatus,
  });
  const link = (didHash: string, userId: string, lastSeenAt = OLD): Row => ({
    didHash,
    userId,
    lastSeenAt,
  });
  const device = (didHash: string, lastSeenAt = OLD): Row => ({
    didHash,
    lastSeenAt,
  });
  const event = (id: string, status: string, createdAt = OLD_EVENT): Row => ({
    id,
    status,
    createdAt,
  });

  type Setup = ReturnType<typeof setup>;
  const links = ({ db }: Setup): string[] =>
    db
      .rows('deviceUserLink')
      .map((row) => `${row['didHash']}:${row['userId']}`)
      .sort();
  const devices = ({ db }: Setup): unknown[] =>
    db
      .rows('deviceRecord')
      .map((row) => row['didHash'])
      .sort();
  const events = ({ db }: Setup): unknown[] =>
    db
      .rows('signupBlockEvent')
      .map((row) => row['id'])
      .sort();

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  describe('device_user_links', () => {
    it('deletes a link not seen for 13 months and keeps a newer one', async () => {
      const job = setup(true, {
        user: [account('u1')],
        deviceUserLink: [link('old', 'u1'), link('new', 'u1', RECENT)],
      });
      await job.scheduler.run(NOW);
      expect(links(job)).toEqual(['new:u1']);
    });

    it('keeps every old link of a terminated account', async () => {
      const job = setup(true, {
        user: [account('gone', 'TERMINATED'), account('banned', 'BANNED')],
        deviceUserLink: [
          link('d1', 'gone'),
          link('d1', 'banned'),
          link('d2', 'gone'),
          link('d3', 'no-such-account'),
        ],
      });
      await job.scheduler.run(NOW);
      expect(links(job)).toEqual(['d1:gone', 'd2:gone']);
    });

    it('keeps a link seen again between the read and the delete', async () => {
      const job = setup(true, {
        user: [account('u1')],
        deviceUserLink: [link('d1', 'u1')],
      });
      job.db.beforeNext('deviceUserLink.deleteMany', () => {
        job.db.rows('deviceUserLink')[0]!['lastSeenAt'] = NOW;
      });
      await job.scheduler.run(NOW);
      expect(links(job)).toEqual(['d1:u1']);
    });
  });

  describe('device_records', () => {
    it('deletes an old record with no link and keeps a newer one', async () => {
      const job = setup(true, {
        deviceRecord: [device('old'), device('new', RECENT)],
      });
      await job.scheduler.run(NOW);
      expect(devices(job)).toEqual(['new']);
    });

    it('keeps an old record that still has a link', async () => {
      const job = setup(true, {
        user: [account('u1'), account('gone', 'TERMINATED')],
        deviceRecord: [device('shared'), device('held')],
        deviceUserLink: [link('shared', 'u1', RECENT), link('held', 'gone')],
      });
      await job.scheduler.run(NOW);
      expect(devices(job)).toEqual(['held', 'shared']);
    });

    it('deletes a record in the same run as its last link', async () => {
      const job = setup(true, {
        user: [account('u1')],
        deviceRecord: [device('d1')],
        deviceUserLink: [link('d1', 'u1')],
      });
      await job.scheduler.run(NOW);
      expect(links(job)).toEqual([]);
      expect(devices(job)).toEqual([]);
    });

    it('keeps a record seen again between the read and the delete', async () => {
      const job = setup(true, { deviceRecord: [device('d1')] });
      job.db.beforeNext('deviceRecord.deleteMany', () => {
        job.db.rows('deviceRecord')[0]!['lastSeenAt'] = NOW;
      });
      await job.scheduler.run(NOW);
      expect(devices(job)).toEqual(['d1']);
    });
  });

  describe('signup_block_events', () => {
    it('deletes a closed event older than 12 months', async () => {
      const job = setup(true, {
        signupBlockEvent: [
          event('allowed', 'ALLOWED'),
          event('dismissed', 'DISMISSED'),
          event('new', 'ALLOWED', RECENT_EVENT),
        ],
      });
      await job.scheduler.run(NOW);
      expect(events(job)).toEqual(['new']);
    });

    it('keeps an open event however old it is', async () => {
      const job = setup(true, {
        signupBlockEvent: [
          event('open', 'OPEN', new Date('2020-01-01T00:00:00.000Z')),
        ],
      });
      await job.scheduler.run(NOW);
      expect(events(job)).toEqual(['open']);
    });
  });

  it('works through more than one batch of 1,000 of each', async () => {
    const many = <T>(count: number, make: (id: string) => T): T[] =>
      Array.from({ length: count }, (_, index) =>
        make(String(index).padStart(4, '0'))
      );
    const job = setup(true, {
      user: [account('u1'), account('gone', 'TERMINATED')],
      // 'held' sorts first: a kept record must not stop the ones after it.
      deviceRecord: [device('0000held'), ...many(2_100, (id) => device(id))],
      deviceUserLink: [
        link('0000held', 'gone'),
        ...many(2_100, (id) => link(id, 'u1')),
      ],
      signupBlockEvent: many(2_100, (id) => event(id, 'ALLOWED')),
    });
    await job.scheduler.run(NOW);
    expect(links(job)).toEqual(['0000held:gone']);
    expect(devices(job)).toEqual(['0000held']);
    expect(events(job)).toEqual([]);
    for (const table of [
      'deviceUserLink',
      'deviceRecord',
      'signupBlockEvent',
    ]) {
      expect(
        job.db.log.filter((entry) => entry === `${table}.deleteMany`)
      ).toHaveLength(3);
    }
  });

  it('takes both ages from the settings', async () => {
    const job = setup(
      true,
      {
        deviceRecord: [device('d1', RECENT)],
        signupBlockEvent: [event('e1', 'ALLOWED', RECENT_EVENT)],
      },
      { device: 6, signupEvent: 6 }
    );
    await job.scheduler.run(NOW);
    expect(devices(job)).toEqual([]);
    expect(events(job)).toEqual([]);
  });

  it('counts months back from a long month without deleting early', async () => {
    // 13 months before 31 March 2027 is the end of February 2026, not early March.
    const job = setup(true, {
      deviceRecord: [
        device('kept', new Date('2026-03-01T00:00:00.000Z')),
        device('due', new Date('2026-02-27T00:00:00.000Z')),
      ],
    });
    await job.scheduler.run(new Date('2027-03-31T12:00:00.000Z'));
    expect(devices(job)).toEqual(['kept']);
  });
});
