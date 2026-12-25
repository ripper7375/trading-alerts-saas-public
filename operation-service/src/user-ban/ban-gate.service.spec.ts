/**
 * UB-2b: the one writer of the gate keys. It makes Redis say what the database says about one
 * account, so it is safe to run twice, late or out of order (an outbox replay).
 */

import {
  createFakeRedis,
  createUserBanDbFake,
} from '../../test/user-ban-db-fake';
import {
  clearUserActiveCache,
  getSessionState,
} from '../auth/user-active.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { BanGateService } from './ban-gate.service';

function harness(accountStatus: string, role = 'USER') {
  const db = createUserBanDbFake({
    user: [{ id: 'u1', role, accountStatus }],
  });
  const redis = createFakeRedis();
  return {
    db,
    redis: redis.client,
    gate: new BanGateService(
      db.prisma as unknown as PrismaService,
      redis.service as unknown as RedisService
    ),
  };
}

beforeEach(() => clearUserActiveCache());

describe('BanGateService.sync', () => {
  it.each(['BANNED', 'TERMINATED'])(
    'sets the tombstone with no expiry and drops the latch for a %s account',
    async (status) => {
      const { gate, redis } = harness(status);
      const set = jest.spyOn(redis, 'set');
      await redis.set('ub:latch:u1', '1');

      await gate.sync('u1');

      expect([...redis.keys.keys()]).toEqual(['ub:ban:u1']);
      expect(set).toHaveBeenLastCalledWith('ub:ban:u1', '1');
      expect(redis.published.at(-1)?.message).toEqual({
        userId: 'u1',
        accountStatus: status,
      });
    }
  );

  it('removes the tombstone of an active account and keeps a latch it was not asked to clear', async () => {
    const { gate, redis } = harness('ACTIVE');
    await redis.set('ub:ban:u1', '1');
    await redis.set('ub:latch:u1', '1');

    await gate.sync('u1');
    expect([...redis.keys.keys()]).toEqual(['ub:latch:u1']);

    await gate.sync('u1', { clearLatch: true });
    expect(redis.keys.size).toBe(0);
  });

  it('never writes a key for an admin, whatever the row says', async () => {
    const { gate, redis } = harness('BANNED', 'ADMIN');
    const set = jest.spyOn(redis, 'set');

    await gate.sync('u1');

    expect(set).not.toHaveBeenCalled();
    expect(redis.keys.size).toBe(0);
  });

  it('reads the row under its lock', async () => {
    const { gate, db } = harness('BANNED');

    await gate.sync('u1');

    expect(db.log[0]).toContain('FOR UPDATE');
    expect(db.log[1]).toBe('tx:user.findUnique');
  });

  it.each(['close', 'reconnecting', 'end'])(
    'throws without queueing a command while the client is %s',
    async (status) => {
      const { gate, redis } = harness('BANNED');
      const set = jest.spyOn(redis, 'set');
      redis.status = status;

      await expect(gate.sync('u1')).rejects.toThrow();
      expect(set).not.toHaveBeenCalled();
    }
  );

  it('drops this process’s cached account state even when Redis cannot be written', async () => {
    const { gate, redis, db } = harness('ACTIVE');
    const prisma = db.prisma as unknown as PrismaService;
    // only an active, not deleted account is cached
    Object.assign(db.rows('user')[0] as object, { isActive: true });
    await getSessionState(prisma, 'u1'); // caches ACTIVE for 30 s
    Object.assign(db.rows('user')[0] as object, { accountStatus: 'BANNED' });
    redis.status = 'end';

    await expect(gate.sync('u1')).rejects.toThrow();

    await expect(getSessionState(prisma, 'u1')).resolves.toMatchObject({
      accountStatus: 'BANNED',
    });
  });

  it('does not wait for a Redis that never answers', async () => {
    const { gate, redis } = harness('BANNED');
    redis.set = () => new Promise(() => {});

    await expect(gate.sync('u1')).rejects.toThrow('no answer');
  });
});
