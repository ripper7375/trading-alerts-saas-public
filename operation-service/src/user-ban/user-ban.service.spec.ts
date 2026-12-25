/**
 * UB-2b: ban, unban, terminate and the 24-hour undo (design §9.2, §9.4, §9.5, §9.6).
 *
 * The database and Redis are in-memory fakes that really write and really roll back; the real
 * `BanGateService` runs between them, so a test reads what was left behind.
 * `user-ban.pg.spec.ts` covers the row lock and atomicity on a real PostgreSQL.
 */

import { HttpException } from '@nestjs/common';

import {
  createFakeRedis,
  createFakeResellerStore,
  createUserBanDbFake,
  type Row,
  type UserBanDbFake,
} from '../../test/user-ban-db-fake';
import { clearUserActiveCache } from '../auth/user-active.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { BanGateService } from './ban-gate.service';
import { USER_BAN_EVENTS_CHANNEL } from './ban-events';
import type { ResellerProfileStore } from './reseller-profile.store';
import { UserBanConfigService } from './user-ban-config.service';
import { UserBanService } from './user-ban.service';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

function userRow(overrides: Row = {}): Row {
  return {
    id: 'u1',
    role: 'USER',
    tier: 'PRO',
    accountStatus: 'ACTIVE',
    isActive: true,
    deletedAt: null,
    sessionVersion: 3,
    ...overrides,
  };
}

interface Harness {
  db: UserBanDbFake;
  redis: ReturnType<typeof createFakeRedis>['client'];
  service: UserBanService;
}

function harness(tables: Parameters<typeof createUserBanDbFake>[0]): Harness {
  const db = createUserBanDbFake(tables);
  const redis = createFakeRedis();
  const prisma = db.prisma as unknown as PrismaService;
  const gate = new BanGateService(
    prisma,
    redis.service as unknown as RedisService
  );
  return {
    db,
    redis: redis.client,
    service: new UserBanService(
      prisma,
      new UserBanConfigService(prisma),
      gate,
      createFakeResellerStore(db) as unknown as ResellerProfileStore
    ),
  };
}

/** A PRO user who is also an affiliate and a reseller, signed in on one device. */
function fullAccount(): Harness {
  return harness({
    user: [userRow()],
    session: [{ id: 's1', userId: 'u1' }],
    refreshToken: [{ id: 'r1', userId: 'u1' }],
    userSession: [{ id: 'd1', userId: 'u1', isActive: true }],
    subscription: [
      {
        id: 'sub1',
        userId: 'u1',
        status: 'ACTIVE',
        stripeSubscriptionId: 'sub_1',
      },
    ],
    affiliateProfile: [
      {
        id: 'a1',
        userId: 'u1',
        status: 'ACTIVE',
        suspendedAt: null,
        suspensionReason: null,
        pendingCommissions: '12.50',
      },
    ],
    resellerProfile: [
      {
        id: 'x1',
        userId: 'u1',
        status: 'ACTIVE',
        suspendedAt: null,
        suspensionReason: null,
      },
    ],
  });
}

const manualBan = { userId: 'u1', adminId: 'admin1', reason: 'SQL probing' };

async function banned(h: Harness): Promise<string> {
  const result = await h.service.manualBan(manualBan);
  return result.caseRef as string;
}

async function refusal(promise: Promise<unknown>): Promise<{
  status: number;
  error: string;
}> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) {
      const body = error.getResponse() as { error: string };
      return { status: error.getStatus(), error: body.error };
    }
    throw error;
  }
  throw new Error('expected a refusal');
}

beforeEach(() => clearUserActiveCache());

describe('UserBanService.ban', () => {
  it('bans, revokes every session and writes the case, the outbox event and the audit row', async () => {
    const h = fullAccount();

    const result = await h.service.manualBan(manualBan);

    expect(result.outcome).toBe('banned');
    expect(result.caseRef).toMatch(/^BC-[0-9A-HJKMNP-TV-Z]{6}$/);
    expect(h.db.rows('user')[0]).toMatchObject({
      accountStatus: 'BANNED',
      isActive: true,
      sessionVersion: 4,
    });
    expect(h.db.rows('session')).toHaveLength(0);
    expect(h.db.rows('refreshToken')).toHaveLength(0);
    expect(h.db.rows('userSession')[0]).toMatchObject({ isActive: false });

    const [banCase] = h.db.rows('userBanCase');
    expect(banCase).toMatchObject({
      ref: result.caseRef,
      userId: 'u1',
      status: 'OPEN',
      trigger: 'MANUAL_ADMIN',
      mode: 'manual',
      bannedBy: 'admin1',
      summary: 'Manual ban: SQL probing',
      userSnapshot: {
        tier: 'PRO',
        role: 'USER',
        subscription: { status: 'ACTIVE', stripeSubscriptionId: 'sub_1' },
        affiliate: { status: 'ACTIVE', pendingCommissions: '12.50' },
        reseller: { status: 'ACTIVE' },
      },
    });
    expect(h.db.rows('outboxEvent')).toEqual([
      expect.objectContaining({
        aggregateType: 'User',
        aggregateId: 'u1',
        eventType: 'USER_BANNED',
        payload: { caseId: banCase['id'], caseRef: result.caseRef },
      }),
    ]);
    expect(h.db.rows('userBanAuditLog')).toEqual([
      expect.objectContaining({
        caseId: banCase['id'],
        actorType: 'ADMIN',
        actorId: 'admin1',
        action: 'BAN_APPLIED',
      }),
    ]);
  });

  it('suspends the affiliate and reseller profiles and keeps their prior status in the case', async () => {
    const h = fullAccount();

    const ref = await banned(h);

    for (const table of ['affiliateProfile', 'resellerProfile'] as const) {
      expect(h.db.rows(table)[0]).toMatchObject({
        status: 'SUSPENDED',
        suspensionReason: `USER_BAN:${ref}`,
        suspendedAt: expect.any(Date),
      });
    }
    expect(h.db.rows('userBanCase')[0]?.['priorStatuses']).toEqual({
      affiliate: {
        status: 'ACTIVE',
        suspendedAt: null,
        suspensionReason: null,
        changed: true,
      },
      reseller: {
        status: 'ACTIVE',
        suspendedAt: null,
        suspensionReason: null,
        changed: true,
      },
    });
  });

  it('leaves a profile an admin already suspended, and a terminated reseller, as they are', async () => {
    const suspendedAt = new Date('2026-12-01T00:00:00Z');
    const h = harness({
      user: [userRow()],
      affiliateProfile: [
        {
          id: 'a1',
          userId: 'u1',
          status: 'SUSPENDED',
          suspendedAt,
          suspensionReason: 'by hand',
          pendingCommissions: '0',
        },
      ],
      resellerProfile: [
        {
          id: 'x1',
          userId: 'u1',
          status: 'TERMINATED',
          suspendedAt: null,
          suspensionReason: null,
        },
      ],
    });

    await banned(h);

    expect(h.db.rows('affiliateProfile')[0]).toMatchObject({
      status: 'SUSPENDED',
      suspensionReason: 'by hand',
      suspendedAt,
    });
    expect(h.db.rows('resellerProfile')[0]).toMatchObject({
      status: 'TERMINATED',
    });
  });

  it('writes the tombstone, clears the latch and publishes after the commit', async () => {
    const h = fullAccount();
    await h.redis.set('ub:latch:u1', '1');

    const result = await h.service.manualBan(manualBan);

    expect(result.gate).toBe('synced');
    expect([...h.redis.keys.keys()]).toEqual(['ub:ban:u1']);
    expect(h.redis.published).toEqual([
      {
        channel: USER_BAN_EVENTS_CHANNEL,
        message: { userId: 'u1', accountStatus: 'BANNED' },
      },
    ]);
  });

  it('still reports the ban when Redis is down: the database is the source of truth', async () => {
    const h = fullAccount();
    h.redis.status = 'reconnecting';

    const result = await h.service.manualBan(manualBan);

    expect(result).toMatchObject({ outcome: 'banned', gate: 'failed' });
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
    expect(h.redis.keys.size).toBe(0);
  });

  it('is idempotent: a second call changes nothing and puts a lost tombstone back', async () => {
    const h = fullAccount();
    const first = await h.service.manualBan(manualBan);
    h.redis.keys.clear();

    const second = await h.service.manualBan(manualBan);

    expect(second).toMatchObject({
      outcome: 'already_banned',
      caseRef: first.caseRef,
    });
    expect(h.db.rows('userBanCase')).toHaveLength(1);
    expect(h.db.rows('outboxEvent')).toHaveLength(1);
    expect(h.db.rows('userBanAuditLog')).toHaveLength(1);
    expect(h.db.rows('user')[0]).toMatchObject({ sessionVersion: 4 });
    expect(h.redis.keys.has('ub:ban:u1')).toBe(true);
  });

  it('refuses an admin and writes neither a row nor a key', async () => {
    const h = harness({ user: [userRow({ role: 'ADMIN' })] });

    await expect(refusal(h.service.manualBan(manualBan))).resolves.toEqual({
      status: 409,
      error: 'TARGET_IS_ADMIN',
    });

    expect(h.db.rows('user')[0]).toMatchObject({
      accountStatus: 'ACTIVE',
      sessionVersion: 3,
    });
    expect(h.db.rows('userBanCase')).toHaveLength(0);
    expect(h.redis.keys.size).toBe(0);
    expect(h.redis.published).toHaveLength(0);
  });

  it('refuses an allow-listed user while the entry has not expired', async () => {
    const entry = (expiresAt: Date): Row => ({
      id: 'c1',
      key: 'user_ban.allowlist',
      value: JSON.stringify([
        {
          kind: 'user',
          value: 'u1',
          reason: 'security testing',
          expiresAt: expiresAt.toISOString(),
        },
      ]),
    });
    const listed = harness({
      user: [userRow()],
      systemConfig: [entry(new Date(Date.now() + DAY_MS))],
    });
    const lapsed = harness({
      user: [userRow()],
      systemConfig: [entry(new Date(Date.now() - DAY_MS))],
    });

    await expect(refusal(listed.service.manualBan(manualBan))).resolves.toEqual(
      { status: 409, error: 'TARGET_ALLOWLISTED' }
    );
    await expect(lapsed.service.manualBan(manualBan)).resolves.toMatchObject({
      outcome: 'banned',
    });
  });

  it('refuses a user that does not exist', async () => {
    const h = harness({ user: [] });

    await expect(refusal(h.service.manualBan(manualBan))).resolves.toEqual({
      status: 404,
      error: 'USER_NOT_FOUND',
    });
  });

  it('attaches only the evidence rows of this user that have no case', async () => {
    const h = harness({
      user: [userRow()],
      securitySignal: [
        { id: 'sig1', userId: 'u1', caseId: null },
        { id: 'sig2', userId: 'someone-else', caseId: null },
        { id: 'sig3', userId: 'u1', caseId: 'older-case' },
      ],
    });

    await h.service.ban({
      userId: 'u1',
      actor: { type: 'SYSTEM' },
      trigger: 'AUTO_CRITICAL',
      mode: 'enforce',
      summary: 'x',
      evidenceIds: ['sig1', 'sig2', 'sig3'],
    });

    const caseId = h.db.rows('userBanCase')[0]?.['id'];
    expect(h.db.rows('securitySignal').map((row) => row['caseId'])).toEqual([
      caseId,
      null,
      'older-case',
    ]);
    expect(h.db.rows('userBanCase')[0]).toMatchObject({ bannedBy: null });
  });

  it('commits nothing and leaves the latch when the transaction fails', async () => {
    const h = fullAccount();
    await h.redis.set('ub:latch:u1', '1');
    h.db.failNext('outboxEvent.create');

    await expect(h.service.manualBan(manualBan)).rejects.toThrow(
      'forced failure'
    );

    expect(h.db.rows('user')[0]).toMatchObject({
      accountStatus: 'ACTIVE',
      sessionVersion: 3,
    });
    expect(h.db.rows('refreshToken')).toHaveLength(1);
    expect(h.db.rows('affiliateProfile')[0]).toMatchObject({
      status: 'ACTIVE',
    });
    expect(h.db.rows('userBanCase')).toHaveLength(0);
    expect([...h.redis.keys.keys()]).toEqual(['ub:latch:u1']);
  });

  it('locks the user row before it reads it', async () => {
    const h = fullAccount();

    await banned(h);

    const inTransaction = h.db.log.filter((line) => line.startsWith('tx:'));
    expect(inTransaction[0]).toContain('FOR UPDATE');
    expect(inTransaction[1]).toBe('tx:user.findUnique');
  });
});

describe('UserBanService.unban', () => {
  it('restores the account and the profiles exactly, and closes the case', async () => {
    const h = fullAccount();
    const ref = await banned(h);

    const result = await h.service.unban({
      caseRef: ref,
      adminId: 'admin2',
      note: 'false positive',
    });

    expect(result).toMatchObject({ outcome: 'unbanned', gate: 'synced' });
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'ACTIVE' });
    for (const table of ['affiliateProfile', 'resellerProfile'] as const) {
      expect(h.db.rows(table)[0]).toMatchObject({
        status: 'ACTIVE',
        suspendedAt: null,
        suspensionReason: null,
      });
    }
    const [banCase] = h.db.rows('userBanCase');
    expect(banCase).toMatchObject({
      status: 'UNBANNED',
      resolution: 'UNBANNED',
      resolvedBy: 'admin2',
      resolutionNote: 'false positive',
    });
    const probationDays =
      ((banCase['probationUntil'] as Date).getTime() - Date.now()) / DAY_MS;
    expect(Math.round(probationDays)).toBe(30);
    expect(h.db.rows('outboxEvent').map((row) => row['eventType'])).toEqual([
      'USER_BANNED',
      'USER_UNBANNED',
    ]);
    expect(h.db.rows('userBanAuditLog').map((row) => row['action'])).toEqual([
      'BAN_APPLIED',
      'UNBAN',
    ]);
    expect(h.redis.keys.size).toBe(0);
    expect(h.redis.published.at(-1)?.message).toEqual({
      userId: 'u1',
      accountStatus: 'ACTIVE',
    });
  });

  it('does not overwrite a profile status an admin changed while the user was banned', async () => {
    const h = fullAccount();
    const ref = await banned(h);
    Object.assign(h.db.rows('resellerProfile')[0] as Row, {
      status: 'TERMINATED',
    });

    await h.service.unban({ caseRef: ref, adminId: 'admin1' });

    expect(h.db.rows('resellerProfile')[0]).toMatchObject({
      status: 'TERMINATED',
    });
    expect(h.db.rows('affiliateProfile')[0]).toMatchObject({
      status: 'ACTIVE',
    });
  });

  // The tombstone has no expiry, so this is the way back when Redis was lost mid-unban.
  it('removes the tombstone when an unban that could not reach Redis is repeated', async () => {
    const h = fullAccount();
    const ref = await banned(h);
    h.redis.status = 'reconnecting';
    await expect(
      h.service.unban({ caseRef: ref, adminId: 'admin1' })
    ).resolves.toMatchObject({ outcome: 'unbanned', gate: 'failed' });
    expect(h.redis.keys.has('ub:ban:u1')).toBe(true);
    h.redis.status = 'ready';

    await expect(
      h.service.unban({ caseRef: ref, adminId: 'admin1' })
    ).resolves.toMatchObject({ outcome: 'already_active', gate: 'synced' });
    expect(h.redis.keys.has('ub:ban:u1')).toBe(false);
  });

  it('is idempotent', async () => {
    const h = fullAccount();
    const ref = await banned(h);
    await h.service.unban({ caseRef: ref, adminId: 'admin1' });

    await expect(
      h.service.unban({ caseRef: ref, adminId: 'admin1' })
    ).resolves.toMatchObject({ outcome: 'already_active' });
    expect(h.db.rows('userBanAuditLog')).toHaveLength(2);
    expect(h.db.rows('outboxEvent')).toHaveLength(2);
  });

  it('refuses an unknown case', async () => {
    const h = fullAccount();

    await expect(
      refusal(h.service.unban({ caseRef: 'BC-000000', adminId: 'admin1' }))
    ).resolves.toEqual({ status: 404, error: 'CASE_NOT_FOUND' });
  });

  it('refuses a closed case of an account that was banned again', async () => {
    const h = fullAccount();
    const oldRef = await banned(h);
    await h.service.unban({ caseRef: oldRef, adminId: 'admin1' });
    await banned(h);

    await expect(
      refusal(h.service.unban({ caseRef: oldRef, adminId: 'admin1' }))
    ).resolves.toEqual({ status: 409, error: 'CASE_NOT_OPEN' });
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
  });
});

describe('UserBanService.terminate', () => {
  const step = (ref: string) => ({
    caseRef: ref,
    adminId: 'admin1',
    reason: 'repeated attacks',
    confirmation: `TERMINATE ${ref}`,
    stepUpToken: 'step-up-proof',
  });

  async function bannedAccount(): Promise<{ h: Harness; ref: string }> {
    const h = fullAccount();
    h.db
      .rows('accountDeletionRequest')
      .push(
        { id: 'del1', userId: 'u1', status: 'PENDING' },
        { id: 'del2', userId: 'u1', status: 'CONFIRMED' },
        { id: 'del3', userId: 'u1', status: 'COMPLETED' }
      );
    h.db.rows('securitySignal').push({
      id: 'sig1',
      userId: 'u1',
      caseId: null,
      retainUntil: new Date(),
    });
    const ref = await banned(h);
    Object.assign(h.db.rows('securitySignal')[0] as Row, {
      caseId: h.db.rows('userBanCase')[0]?.['id'],
    });
    return { h, ref };
  }

  it('applies the terminate effects and opens a 24-hour undo window', async () => {
    const { h, ref } = await bannedAccount();

    const result = await h.service.terminate(step(ref));

    expect(result).toMatchObject({ outcome: 'terminated', gate: 'synced' });
    expect(h.db.rows('user')[0]).toMatchObject({
      accountStatus: 'TERMINATED',
      isActive: false,
    });
    expect(h.db.rows('affiliateProfile')[0]).toMatchObject({
      status: 'INACTIVE',
    });
    expect(h.db.rows('resellerProfile')[0]).toMatchObject({
      status: 'SUSPENDED',
    });
    expect(
      h.db.rows('accountDeletionRequest').map((row) => row['status'])
    ).toEqual(['CANCELLED', 'CANCELLED', 'COMPLETED']);

    const [banCase] = h.db.rows('userBanCase');
    expect(banCase).toMatchObject({
      status: 'TERMINATED',
      resolution: 'TERMINATED',
      resolvedBy: 'admin1',
      resolutionNote: 'repeated attacks',
    });
    const undoHours =
      ((banCase['undoUntil'] as Date).getTime() - Date.now()) / HOUR_MS;
    expect(Math.round(undoHours)).toBe(24);

    // retention.signals_terminated_months: 36 calendar months
    const keptUntil = new Date();
    keptUntil.setUTCMonth(keptUntil.getUTCMonth() + 36);
    const retainUntil = h.db.rows('securitySignal')[0]?.['retainUntil'] as Date;
    expect(Math.abs(retainUntil.getTime() - keptUntil.getTime())).toBeLessThan(
      HOUR_MS
    );

    expect(h.db.rows('outboxEvent').at(-1)).toMatchObject({
      eventType: 'USER_TERMINATED',
    });
    const audit = h.db.rows('userBanAuditLog').at(-1);
    expect(audit).toMatchObject({ action: 'TERMINATE', actorId: 'admin1' });
    expect(audit?.['detail']).toMatchObject({ stepUp: true });
    expect(JSON.stringify(audit)).not.toContain('step-up-proof');
    expect(h.redis.keys.has('ub:ban:u1')).toBe(true);
  });

  it('requires a step-up proof and the typed case reference', async () => {
    const { h, ref } = await bannedAccount();

    await expect(
      refusal(h.service.terminate({ ...step(ref), stepUpToken: '' }))
    ).resolves.toEqual({ status: 401, error: 'STEP_UP_REQUIRED' });
    await expect(
      refusal(h.service.terminate({ ...step(ref), confirmation: 'TERMINATE' }))
    ).resolves.toEqual({ status: 400, error: 'CONFIRMATION_MISMATCH' });
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
  });

  it('terminates only a banned account', async () => {
    const h = fullAccount();
    const ref = await banned(h);
    await h.service.unban({ caseRef: ref, adminId: 'admin1' });

    await expect(refusal(h.service.terminate(step(ref)))).resolves.toEqual({
      status: 409,
      error: 'NOT_BANNED',
    });
  });

  it('is idempotent, and unban refuses a terminated account', async () => {
    const { h, ref } = await bannedAccount();
    await h.service.terminate(step(ref));

    await expect(h.service.terminate(step(ref))).resolves.toMatchObject({
      outcome: 'already_terminated',
    });
    await expect(
      refusal(h.service.unban({ caseRef: ref, adminId: 'admin1' }))
    ).resolves.toEqual({ status: 403, error: 'ACCOUNT_TERMINATED' });
    expect(h.db.rows('outboxEvent')).toHaveLength(2);
  });

  it('undoes back to BANNED inside the window and restores what it changed', async () => {
    const { h, ref } = await bannedAccount();
    await h.service.terminate(step(ref));

    const result = await h.service.undoTerminate({
      caseRef: ref,
      adminId: 'admin2',
      stepUpToken: 'another-proof',
    });

    expect(result).toMatchObject({ outcome: 'restored_to_banned' });
    expect(h.db.rows('user')[0]).toMatchObject({
      accountStatus: 'BANNED',
      isActive: true,
    });
    expect(h.db.rows('affiliateProfile')[0]).toMatchObject({
      status: 'SUSPENDED',
    });
    expect(h.db.rows('userBanCase')[0]).toMatchObject({
      status: 'OPEN',
      resolution: null,
      resolvedAt: null,
      undoUntil: null,
    });
    expect(h.db.rows('userBanAuditLog').at(-1)).toMatchObject({
      action: 'UNDO_TERMINATE',
      actorId: 'admin2',
    });

    // and the restored case can still be unbanned, back to what the account was before
    await h.service.unban({ caseRef: ref, adminId: 'admin1' });
    expect(h.db.rows('affiliateProfile')[0]).toMatchObject({
      status: 'ACTIVE',
    });
  });

  it('gives back, on undo, the deletion requests it cancelled', async () => {
    const { h, ref } = await bannedAccount();
    await h.service.terminate(step(ref));

    await h.service.undoTerminate({
      caseRef: ref,
      adminId: 'admin2',
      stepUpToken: 'another-proof',
    });

    expect(
      h.db
        .rows('accountDeletionRequest')
        .map((row) => [row['id'], row['status'], row['cancelledAt'] ?? null])
    ).toEqual([
      ['del1', 'PENDING', null],
      ['del2', 'CONFIRMED', null],
      ['del3', 'COMPLETED', null],
    ]);
  });

  it('leaves a cancelled request alone on undo when something else changed it', async () => {
    const { h, ref } = await bannedAccount();
    await h.service.terminate(step(ref));
    Object.assign(h.db.rows('accountDeletionRequest')[0] as Row, {
      status: 'EXPIRED',
    });

    await h.service.undoTerminate({
      caseRef: ref,
      adminId: 'admin2',
      stepUpToken: 'another-proof',
    });

    expect(
      h.db.rows('accountDeletionRequest').map((row) => row['status'])
    ).toEqual(['EXPIRED', 'CONFIRMED', 'COMPLETED']);
  });

  it('refuses the undo after the window, and without step-up', async () => {
    const { h, ref } = await bannedAccount();
    await h.service.terminate(step(ref));
    const undo = { caseRef: ref, adminId: 'admin1', stepUpToken: 'p' };

    await expect(
      refusal(h.service.undoTerminate({ ...undo, stepUpToken: '' }))
    ).resolves.toEqual({ status: 401, error: 'STEP_UP_REQUIRED' });

    Object.assign(h.db.rows('userBanCase')[0] as Row, {
      undoUntil: new Date(Date.now() - 1000),
    });
    await expect(refusal(h.service.undoTerminate(undo))).resolves.toEqual({
      status: 409,
      error: 'UNDO_WINDOW_CLOSED',
    });
    expect(h.db.rows('user')[0]).toMatchObject({
      accountStatus: 'TERMINATED',
    });
  });
});
