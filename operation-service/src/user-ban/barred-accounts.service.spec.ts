/**
 * UB-2b: which accounts the background senders skip. Cached for two seconds, like the gate.
 */

import { createUserBanDbFake } from '../../test/user-ban-db-fake';
import type { PrismaService } from '../prisma/prisma.service';

import {
  BARRED_CACHE_TTL_MS,
  BarredAccountsService,
} from './barred-accounts.service';

function harness() {
  const db = createUserBanDbFake({
    user: [
      { id: 'active', role: 'USER', accountStatus: 'ACTIVE' },
      { id: 'banned', role: 'USER', accountStatus: 'BANNED' },
      { id: 'gone', role: 'USER', accountStatus: 'TERMINATED' },
      { id: 'admin', role: 'ADMIN', accountStatus: 'BANNED' },
    ],
  });
  const service = new BarredAccountsService(
    db.prisma as unknown as PrismaService
  );
  const reads = () => db.log.filter((line) => line === 'user.findMany').length;
  return { db, service, reads };
}

describe('BarredAccountsService', () => {
  beforeEach(() => jest.useFakeTimers({ now: new Date('2026-12-25') }));
  afterEach(() => jest.useRealTimers());

  it('names the banned and terminated accounts, never an admin', async () => {
    const { service } = harness();

    await expect(service.barredIds()).resolves.toEqual(
      new Set(['banned', 'gone'])
    );
    await expect(service.isBarred('banned')).resolves.toBe(true);
    await expect(service.isBarred('active')).resolves.toBe(false);
    await expect(service.isBarred('admin')).resolves.toBe(false);
  });

  it('reads once for a burst of questions, and again after the cache window', async () => {
    const { service, reads } = harness();

    await Promise.all([service.isBarred('a'), service.isBarred('b')]);
    await service.isBarred('c');
    expect(reads()).toBe(1);

    jest.advanceTimersByTime(BARRED_CACHE_TTL_MS + 1);
    await service.isBarred('c');
    expect(reads()).toBe(2);
  });

  it('forgets on demand, so an unban is felt at once', async () => {
    const { db, service } = harness();
    await expect(service.isBarred('banned')).resolves.toBe(true);

    Object.assign(db.rows('user')[1] as object, { accountStatus: 'ACTIVE' });
    service.forget();

    await expect(service.isBarred('banned')).resolves.toBe(false);
  });

  it('keeps the last answer when the database cannot be read', async () => {
    const { db, service } = harness();
    await service.barredIds();
    jest.advanceTimersByTime(BARRED_CACHE_TTL_MS + 1);
    db.failNext('user.findMany');

    await expect(service.isBarred('banned')).resolves.toBe(true);
  });

  it('mutes nobody when it has never been able to read', async () => {
    const { db, service } = harness();
    db.failNext('user.findMany');

    await expect(service.isBarred('banned')).resolves.toBe(false);
  });
});
