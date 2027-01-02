/**
 * UB-7a: the five-minute repair of the ban markers. The database row is the truth; only an account
 * whose marker disagrees with it is handed to `BanGateService.sync`, the one writer of the key.
 */

import { Logger } from '@nestjs/common';

import {
  createFakeRedis,
  createUserBanDbFake,
  type Row,
} from '../../test/user-ban-db-fake';
import type { CronLockService } from '../alert-engine/cron-lock.service';
import { clearUserActiveCache } from '../auth/user-active.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { BanGateService } from './ban-gate.service';
import { BanMarkerRepairScheduler } from './ban-marker-repair.scheduler';

const account = (id: string, accountStatus: string, role = 'USER'): Row => ({
  id,
  accountStatus,
  role,
});

function setup(users: Row[], marked: string[] = [], won = true) {
  const db = createUserBanDbFake({ user: users });
  const redis = createFakeRedis();
  for (const id of marked) redis.client.keys.set(`ub:ban:${id}`, '1');
  const prisma = db.prisma as unknown as PrismaService;
  const service = redis.service as unknown as RedisService;
  const gate = new BanGateService(prisma, service);
  const sync = jest.spyOn(gate, 'sync');
  const acquire = jest.fn().mockResolvedValue(won);
  const repair = new BanMarkerRepairScheduler(prisma, service, gate, {
    acquire,
  } as unknown as CronLockService);
  return {
    db,
    redis: redis.client,
    repair,
    acquire,
    synced: (): string[] => sync.mock.calls.map(([id]) => id).sort(),
    sync,
    markers: (): string[] =>
      [...redis.client.keys.keys()]
        .filter((key) => key.startsWith('ub:ban:'))
        .sort(),
  };
}

describe('BanMarkerRepairScheduler', () => {
  let log: jest.SpyInstance;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeEach(() => {
    clearUserActiveCache();
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    error = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  it.each(['BANNED', 'TERMINATED'])(
    'writes the missing marker of a %s account',
    async (status) => {
      const { repair, markers, synced } = setup([account('u1', status)]);
      await repair.run();
      expect(synced()).toEqual(['u1']);
      expect(markers()).toEqual(['ub:ban:u1']);
    }
  );

  it('removes a left-over marker of an active account', async () => {
    const { repair, markers, synced } = setup(
      [account('u1', 'ACTIVE')],
      ['u1']
    );
    await repair.run();
    expect(synced()).toEqual(['u1']);
    expect(markers()).toEqual([]);
  });

  it('removes a marker of an account that no longer exists', async () => {
    const { repair, markers, synced } = setup([], ['gone']);
    await repair.run();
    expect(synced()).toEqual(['gone']);
    expect(markers()).toEqual([]);
  });

  it('removes a marker on an admin, and gives an admin none', async () => {
    const { repair, markers, synced } = setup(
      [account('a1', 'BANNED', 'ADMIN'), account('a2', 'BANNED', 'ADMIN')],
      ['a1']
    );
    await repair.run();
    expect(synced()).toEqual(['a1']);
    expect(markers()).toEqual([]);
  });

  it('leaves a matching account alone and publishes nothing for it', async () => {
    const { repair, redis, markers, synced } = setup(
      [account('u1', 'BANNED'), account('u2', 'ACTIVE')],
      ['u1']
    );
    await repair.run();
    expect(synced()).toEqual([]);
    expect(redis.published).toEqual([]);
    expect(markers()).toEqual(['ub:ban:u1']);
    expect(log).not.toHaveBeenCalled();
  });

  it('follows every page of the scan and reads no other key', async () => {
    const ids = ['u1', 'u2', 'u3', 'u4', 'u5'];
    const { repair, redis, synced } = setup(
      ids.map((id) => account(id, 'BANNED')),
      ids
    );
    redis.keys.set('ub:latch:u9', '1');
    redis.keys.set('alerts:cron-lock:x', '1');
    const scan = jest.spyOn(redis, 'scan');
    await repair.run();
    expect(scan.mock.calls.length).toBeGreaterThan(1);
    expect(scan).toHaveBeenCalledWith('0', 'MATCH', 'ub:ban:*', 'COUNT', 500);
    expect(synced()).toEqual([]);
    expect(redis.keys.has('ub:latch:u9')).toBe(true);
  });

  it('logs one line with the two counts', async () => {
    const { repair } = setup(
      [
        account('u1', 'BANNED'),
        account('u2', 'TERMINATED'),
        account('u3', 'ACTIVE'),
      ],
      ['u3']
    );
    await repair.run();
    expect(log.mock.calls).toEqual([
      ['ban markers out of step: 2 missing, 1 left over'],
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('repairs at most 500 a run, the left-over markers first', async () => {
    const barred = Array.from({ length: 510 }, (_, index) =>
      account(`b${String(index).padStart(3, '0')}`, 'BANNED')
    );
    const { repair, sync, markers } = setup(
      [...barred, account('free', 'ACTIVE')],
      ['free']
    );
    await repair.run();
    expect(sync).toHaveBeenCalledTimes(500);
    expect(sync.mock.calls[0]![0]).toBe('free');
    expect(markers()).toHaveLength(499);

    await repair.run();
    expect(markers()).toHaveLength(510);
  });

  it('carries on past an account it cannot repair, and says how many', async () => {
    const { repair, sync, markers } = setup([
      account('u1', 'BANNED'),
      account('u2', 'BANNED'),
    ]);
    sync.mockRejectedValueOnce(new Error('row is locked'));
    await repair.run();
    expect(markers()).toEqual(['ub:ban:u2']);
    expect(warn.mock.calls).toEqual([
      ['1 ban markers could not be repaired (Error)'],
    ]);
  });

  it('logs a Redis failure instead of throwing, and repairs next time', async () => {
    const { repair, redis, markers } = setup([account('u1', 'BANNED')]);
    jest
      .spyOn(redis, 'scan')
      .mockRejectedValueOnce(new Error('redis is away: u1'));
    repair.enable();
    await expect(repair.tick()).resolves.toBeUndefined();
    // The kind only: a message can quote the values of a command or a query.
    expect(error.mock.calls).toEqual([
      ['Ban marker repair failed', { kind: 'Error' }],
    ]);
    expect(markers()).toEqual([]);

    await repair.tick();
    expect(markers()).toEqual(['ub:ban:u1']);
  });

  it('logs a database failure instead of throwing', async () => {
    const { repair, db } = setup([account('u1', 'BANNED')]);
    db.failNext('user.findMany');
    repair.enable();
    await expect(repair.tick()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('does nothing until the worker enables it', async () => {
    const { repair, acquire, sync } = setup([account('u1', 'BANNED')]);
    await repair.tick();
    expect(acquire).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it('takes one lock per run, just under the five minutes', async () => {
    const { repair, acquire } = setup([]);
    repair.enable();
    await repair.tick();
    expect(acquire).toHaveBeenCalledWith('ub-ban-marker-repair', 295_000);
  });

  it('skips the run another process holds', async () => {
    const { repair, sync } = setup([account('u1', 'BANNED')], [], false);
    repair.enable();
    await repair.tick();
    expect(sync).not.toHaveBeenCalled();
  });
});
