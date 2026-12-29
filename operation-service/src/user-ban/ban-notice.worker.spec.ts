/**
 * UB-4d (order UB-4, section 5.4): the person is told their account is closed only after the
 * 24-hour undo window, once, and never for a termination from before these e-mails existed.
 */

import { createUserBanDbFake, type Row } from '../../test/user-ban-db-fake';
import type { PrismaService } from '../prisma/prisma.service';

import { BanNoticeScheduler } from './ban-notice.scheduler';
import { BanNoticeWorker } from './ban-notice.worker';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const NOW = new Date('2027-03-10T12:00:00Z');
const ago = (ms: number): Date => new Date(NOW.getTime() - ms);

/** A case terminated long enough ago for its window to have closed an hour ago. */
const terminated = (changes: Row = {}): Row => ({
  id: 'case1',
  ref: 'BC-7K2Q9M',
  userId: 'u1',
  status: 'TERMINATED',
  resolvedAt: ago(25 * HOUR_MS),
  undoUntil: ago(HOUR_MS),
  ...changes,
});

function harness(cases: Row[] = [terminated()], audit: Row[] = []) {
  const db = createUserBanDbFake({
    userBanCase: cases,
    userBanAuditLog: audit,
  });
  const worker = new BanNoticeWorker(db.prisma as unknown as PrismaService);
  return { db, worker };
}

const events = (h: ReturnType<typeof harness>): Row[] =>
  h.db.rows('outboxEvent');

describe('BanNoticeWorker', () => {
  it('writes the event and the audit row once the window has closed', async () => {
    const h = harness();

    await expect(h.worker.run(NOW)).resolves.toEqual({
      notified: 1,
      failed: 0,
    });

    expect(events(h)).toEqual([
      expect.objectContaining({
        aggregateType: 'User',
        aggregateId: 'u1',
        eventType: 'USER_CLOSURE_NOTICE',
        payload: { caseId: 'case1', caseRef: 'BC-7K2Q9M' },
      }),
    ]);
    expect(h.db.rows('userBanAuditLog')).toEqual([
      expect.objectContaining({
        caseId: 'case1',
        actorType: 'SYSTEM',
        actorId: null,
        action: 'CLOSURE_NOTICE',
      }),
    ]);
  });

  it('says nothing inside the undo window', async () => {
    const h = harness([
      terminated({ undoUntil: new Date(NOW.getTime() + 60_000) }),
    ]);

    await expect(h.worker.run(NOW)).resolves.toEqual({
      notified: 0,
      failed: 0,
    });

    expect(events(h)).toEqual([]);
    expect(h.db.rows('userBanAuditLog')).toEqual([]);
  });

  it('tells once, however often it runs', async () => {
    const h = harness();

    await h.worker.run(NOW);
    await h.worker.run(new Date(NOW.getTime() + HOUR_MS));

    expect(events(h)).toHaveLength(1);
    expect(h.db.rows('userBanAuditLog')).toHaveLength(1);
  });

  it.each([
    [
      'a window that closed more than seven days ago',
      {
        undoUntil: ago(8 * DAY_MS),
        resolvedAt: ago(9 * DAY_MS),
      },
    ],
    [
      'a termination from before the e-mails existed',
      {
        resolvedAt: new Date('2026-12-28T00:00:00Z'),
      },
    ],
    [
      'an undone termination',
      {
        status: 'APPEALED',
        undoUntil: null,
        resolvedAt: null,
      },
    ],
    ['an open case', { status: 'OPEN' }],
    ['an unbanned case', { status: 'UNBANNED' }],
  ])('says nothing of %s', async (_name, changes) => {
    const h = harness([terminated(changes)]);

    await h.worker.run(NOW);

    expect(events(h)).toEqual([]);
  });

  it('looks again under the account row lock: an undo that came first wins', async () => {
    const h = harness();
    const find = h.db.prisma.userBanCase.findMany;
    h.db.prisma.userBanCase.findMany = async (args) => {
      const found = await find(args);
      // Undone after the search, before the write.
      Object.assign(h.db.rows('userBanCase')[0] as Row, {
        status: 'OPEN',
        undoUntil: null,
      });
      return found;
    };

    await h.worker.run(NOW);

    expect(events(h)).toEqual([]);
    const lock = h.db.log.findIndex((entry) => entry.includes('FOR UPDATE'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(lock).toBeLessThan(h.db.log.indexOf('tx:userBanCase.findUnique'));
  });

  it('waits for the new window of a case terminated again after the search', async () => {
    const h = harness();
    const find = h.db.prisma.userBanCase.findMany;
    h.db.prisma.userBanCase.findMany = async (args) => {
      const found = await find(args);
      Object.assign(h.db.rows('userBanCase')[0] as Row, {
        undoUntil: new Date(NOW.getTime() + HOUR_MS),
      });
      return found;
    };

    await h.worker.run(NOW);

    expect(events(h)).toEqual([]);
  });

  it('looks for the audit row again under the lock: a run that got there first wins', async () => {
    const h = harness(
      [terminated()],
      [{ id: 'a1', caseId: 'case1', action: 'CLOSURE_NOTICE' }]
    );
    // The other run wrote after this one had asked.
    h.db.prisma.userBanAuditLog.findMany = async () => [];

    await h.worker.run(NOW);

    expect(events(h)).toEqual([]);
    expect(h.db.rows('userBanAuditLog')).toHaveLength(1);
  });

  it('locks no account for a case already told', async () => {
    const h = harness(
      [terminated()],
      [{ id: 'a1', caseId: 'case1', action: 'CLOSURE_NOTICE' }]
    );

    await h.worker.run(NOW);

    expect(h.db.log.some((entry) => entry.includes('FOR UPDATE'))).toBe(false);
  });

  it('writes both or neither, and the next run tries again', async () => {
    const h = harness();
    h.db.failNext('outboxEvent.create');

    await expect(h.worker.run(NOW)).resolves.toEqual({
      notified: 0,
      failed: 1,
    });
    expect(h.db.rows('userBanAuditLog')).toEqual([]);

    await h.worker.run(NOW);
    expect(events(h)).toHaveLength(1);
    expect(h.db.rows('userBanAuditLog')).toHaveLength(1);
  });

  it('goes on to the next case when one fails', async () => {
    const h = harness([
      terminated(),
      terminated({
        id: 'case2',
        ref: 'BC-ZZZZZZ',
        userId: 'u2',
        undoUntil: ago(2 * HOUR_MS),
      }),
    ]);
    h.db.failNext('outboxEvent.create');

    await expect(h.worker.run(NOW)).resolves.toEqual({
      notified: 1,
      failed: 1,
    });
  });
});

describe('BanNoticeScheduler', () => {
  function scheduled(options: { lock?: boolean; fails?: boolean } = {}) {
    const run = jest.fn(async () => {
      if (options.fails) throw new Error('db');
    });
    const acquire = jest.fn(async () => options.lock ?? true);
    const scheduler = new BanNoticeScheduler(
      { run } as unknown as BanNoticeWorker,
      { acquire } as unknown as ConstructorParameters<
        typeof BanNoticeScheduler
      >[1]
    );
    return { scheduler, run, acquire };
  }

  it('does nothing until main-worker.ts enables it', async () => {
    const s = scheduled();

    await s.scheduler.tick();

    expect(s.run).not.toHaveBeenCalled();
  });

  it('runs under the lock once enabled', async () => {
    const s = scheduled();
    s.scheduler.enable();

    await s.scheduler.tick();

    expect(s.acquire).toHaveBeenCalledWith('user-ban-notice', 290_000);
    expect(s.run).toHaveBeenCalledTimes(1);
  });

  it('skips the interval another process has taken', async () => {
    const s = scheduled({ lock: false });
    s.scheduler.enable();

    await s.scheduler.tick();

    expect(s.run).not.toHaveBeenCalled();
  });

  it('survives a failing run', async () => {
    const s = scheduled({ fails: true });
    s.scheduler.enable();

    await expect(s.scheduler.tick()).resolves.toBeUndefined();
    await s.scheduler.tick();

    expect(s.run).toHaveBeenCalledTimes(2);
  });
});
