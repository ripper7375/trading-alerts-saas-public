/**
 * UB-2b: ban, unban, terminate and the 24-hour undo (design §9.2, §9.4, §9.5, §9.6).
 *
 * The database and Redis are in-memory fakes that really write and really roll back; the real
 * `BanGateService` runs between them, so a test reads what was left behind.
 * `user-ban.pg.spec.ts` covers the row lock and atomicity on a real PostgreSQL.
 */

import { HttpException } from '@nestjs/common';

import { createFakeStripe } from '../../test/ban-billing-stripe-fake';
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

import { BanBillingService } from './ban-billing.service';
import type { BanBillingStripe } from './ban-billing.stripe';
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
  billing: BanBillingService;
  stripe: ReturnType<typeof createFakeStripe>;
}

function harness(tables: Parameters<typeof createUserBanDbFake>[0]): Harness {
  const db = createUserBanDbFake(tables);
  const redis = createFakeRedis();
  const prisma = db.prisma as unknown as PrismaService;
  const gate = new BanGateService(
    prisma,
    redis.service as unknown as RedisService
  );
  const stripe = createFakeStripe([{}]);
  const config = new UserBanConfigService(prisma);
  const billing = new BanBillingService(
    prisma,
    redis.service as unknown as RedisService,
    { client: () => stripe.client } as unknown as BanBillingStripe,
    config
  );
  return {
    db,
    redis: redis.client,
    billing,
    stripe,
    service: new UserBanService(
      prisma,
      config,
      gate,
      createFakeResellerStore(db) as unknown as ResellerProfileStore,
      billing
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

/** The cascade is exercised through `ban`, the entry that takes the whole command. */
const banCommand = {
  userId: 'u1',
  actor: { type: 'ADMIN' as const, id: 'admin1' },
  trigger: 'MANUAL_ADMIN' as const,
  mode: 'manual' as const,
  summary: 'Manual ban: SQL probing',
  reason: 'SQL probing',
};

async function banned(h: Harness): Promise<string> {
  const result = await h.service.ban(banCommand);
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

    const result = await h.service.ban(banCommand);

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

    const result = await h.service.ban(banCommand);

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

    const result = await h.service.ban(banCommand);

    expect(result).toMatchObject({ outcome: 'banned', gate: 'failed' });
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
    expect(h.redis.keys.size).toBe(0);
  });

  it('is idempotent: a second call changes nothing and puts a lost tombstone back', async () => {
    const h = fullAccount();
    const first = await h.service.ban(banCommand);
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

    await expect(h.service.ban(banCommand)).rejects.toThrow('forced failure');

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
      expectedVersion: 0,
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

    await h.service.unban({
      caseRef: ref,
      adminId: 'admin1',
      expectedVersion: 0,
    });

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
      h.service.unban({
        caseRef: ref,
        adminId: 'admin1',
        expectedVersion: 0,
      })
    ).resolves.toMatchObject({ outcome: 'unbanned', gate: 'failed' });
    expect(h.redis.keys.has('ub:ban:u1')).toBe(true);
    h.redis.status = 'ready';

    await expect(
      h.service.unban({
        caseRef: ref,
        adminId: 'admin1',
        expectedVersion: 0,
      })
    ).resolves.toMatchObject({ outcome: 'already_active', gate: 'synced' });
    expect(h.redis.keys.has('ub:ban:u1')).toBe(false);
  });

  it('is idempotent', async () => {
    const h = fullAccount();
    const ref = await banned(h);
    await h.service.unban({
      caseRef: ref,
      adminId: 'admin1',
      expectedVersion: 0,
    });

    await expect(
      h.service.unban({
        caseRef: ref,
        adminId: 'admin1',
        expectedVersion: 0,
      })
    ).resolves.toMatchObject({ outcome: 'already_active' });
    expect(h.db.rows('userBanAuditLog')).toHaveLength(2);
    expect(h.db.rows('outboxEvent')).toHaveLength(2);
  });

  it('refuses an unknown case', async () => {
    const h = fullAccount();

    await expect(
      refusal(
        h.service.unban({
          caseRef: 'BC-000000',
          adminId: 'admin1',
          expectedVersion: 0,
        })
      )
    ).resolves.toEqual({ status: 404, error: 'CASE_NOT_FOUND' });
  });

  it('refuses a closed case of an account that was banned again', async () => {
    const h = fullAccount();
    const oldRef = await banned(h);
    await h.service.unban({
      caseRef: oldRef,
      adminId: 'admin1',
      expectedVersion: 0,
    });
    await banned(h);

    await expect(
      refusal(
        h.service.unban({
          caseRef: oldRef,
          adminId: 'admin1',
          expectedVersion: 1,
        })
      )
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
    expectedVersion: 0,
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
    const audit = h.db
      .rows('userBanAuditLog')
      .find((row) => row['action'] === 'TERMINATE');
    expect(audit).toMatchObject({ actorId: 'admin1' });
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
    await h.service.unban({
      caseRef: ref,
      adminId: 'admin1',
      expectedVersion: 0,
    });

    await expect(
      refusal(h.service.terminate({ ...step(ref), expectedVersion: 1 }))
    ).resolves.toEqual({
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
      refusal(
        h.service.unban({
          caseRef: ref,
          adminId: 'admin1',
          expectedVersion: 1,
        })
      )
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
      expectedVersion: 1,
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
    expect(
      h.db
        .rows('userBanAuditLog')
        .find((row) => row['action'] === 'UNDO_TERMINATE')
    ).toMatchObject({ actorId: 'admin2' });

    // and the restored case can still be unbanned, back to what the account was before
    await h.service.unban({
      caseRef: ref,
      adminId: 'admin1',
      expectedVersion: 2,
    });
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
      expectedVersion: 1,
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
      expectedVersion: 1,
    });

    expect(
      h.db.rows('accountDeletionRequest').map((row) => row['status'])
    ).toEqual(['EXPIRED', 'CONFIRMED', 'COMPLETED']);
  });

  it('refuses the undo after the window, and without step-up', async () => {
    const { h, ref } = await bannedAccount();
    await h.service.terminate(step(ref));
    const undo = {
      caseRef: ref,
      adminId: 'admin1',
      stepUpToken: 'p',
      expectedVersion: 1,
    };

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

// ── UB-3a: the rules of the admin plane ──────────────────────────────────────────────────────────

const admin = (id: string, overrides: Row = {}): Row => ({
  id,
  role: 'ADMIN',
  accountStatus: 'ACTIVE',
  isActive: true,
  deletedAt: null,
  twoFactorEnabled: true,
  ...overrides,
});

const setting = (key: string, value: string): Row => ({
  id: `cfg-${key}`,
  key: `user_ban.${key}`,
  value,
});

const TWO_APPROVALS = setting('terminate.required_approvals', '2');

/** A banned FREE account and two admins, with whatever settings a test needs. */
async function policyCase(
  settings: Row[] = [],
  admins: Row[] = [admin('admin1'), admin('admin2')]
): Promise<{ h: Harness; ref: string }> {
  const h = harness({
    user: [userRow({ tier: 'FREE' }), ...admins],
    systemConfig: settings,
  });
  const ref = await banned(h);
  return { h, ref };
}

const termination = (
  ref: string,
  adminId: string,
  expectedVersion: number
) => ({
  caseRef: ref,
  adminId,
  expectedVersion,
  reason: 'repeated attacks',
  confirmation: `TERMINATE ${ref}`,
  stepUpToken: 'step-up-proof',
});

const caseRow = (h: Harness): Row => h.db.rows('userBanCase')[0] as Row;
const actions = (h: Harness): unknown[] =>
  h.db.rows('userBanAuditLog').map((row) => row['action']);

const CONFLICT = { status: 409, error: 'CASE_VERSION_CONFLICT' };

describe('UserBanService manual ban of a partner', () => {
  const profile = (overrides: Row = {}): Row => ({
    id: 'p1',
    userId: 'u1',
    status: 'ACTIVE',
    suspendedAt: null,
    suspensionReason: null,
    pendingCommissions: '0',
    ...overrides,
  });

  it.each<[string, Parameters<typeof createUserBanDbFake>[0]]>([
    ['an affiliate', { affiliateProfile: [profile()] }],
    [
      'an affiliate whose profile is inactive',
      { affiliateProfile: [profile({ status: 'INACTIVE' })] },
    ],
    ['a reseller', { resellerProfile: [profile()] }],
    [
      'an affiliate who is also a reseller',
      { affiliateProfile: [profile()], resellerProfile: [profile()] },
    ],
  ])('bans %s and holds every profile as SUSPENDED', async (_name, rows) => {
    const h = harness({ user: [userRow()], ...rows });

    await expect(h.service.manualBan(manualBan)).resolves.toMatchObject({
      outcome: 'banned',
    });
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
    const profiles = [
      ...h.db.rows('affiliateProfile'),
      ...h.db.rows('resellerProfile'),
    ];
    expect(profiles.length).toBeGreaterThan(0);
    for (const row of profiles) {
      expect(row).toMatchObject({ status: 'SUSPENDED' });
    }
  });

  it.each(['FREE', 'PRO'])(
    'bans a %s account with no profile',
    async (tier) => {
      const h = harness({ user: [userRow({ tier })] });

      await expect(h.service.manualBan(manualBan)).resolves.toMatchObject({
        outcome: 'banned',
      });
    }
  );

  // The engine of UB-6 may have banned a partner: a second manual ban still repairs the gate.
  it('answers already_banned for a partner that is banned already', async () => {
    const h = fullAccount();
    await banned(h);
    h.redis.keys.clear();

    await expect(h.service.manualBan(manualBan)).resolves.toMatchObject({
      outcome: 'already_banned',
      gate: 'synced',
    });
    expect(h.redis.keys.has('ub:ban:u1')).toBe(true);
  });
});

describe('UserBanService optimistic concurrency', () => {
  it('refuses an unban from a stale page', async () => {
    const { h, ref } = await policyCase();

    await expect(
      refusal(
        h.service.unban({
          caseRef: ref,
          adminId: 'admin1',
          expectedVersion: 7,
        })
      )
    ).resolves.toEqual(CONFLICT);
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
  });

  it('accepts a repeated call whose target state already holds, whatever its version', async () => {
    const { h, ref } = await policyCase();
    const unban = { caseRef: ref, adminId: 'admin1', expectedVersion: 0 };
    await h.service.unban(unban);

    await expect(h.service.unban(unban)).resolves.toMatchObject({
      outcome: 'already_active',
    });

    const again = await policyCase();
    const terminate = termination(again.ref, 'admin1', 0);
    await again.h.service.terminate(terminate);

    await expect(again.h.service.terminate(terminate)).resolves.toMatchObject({
      outcome: 'already_terminated',
    });
  });

  it('refuses a terminate and an undo from a stale page', async () => {
    const { h, ref } = await policyCase();

    await expect(
      refusal(h.service.terminate(termination(ref, 'admin1', 7)))
    ).resolves.toEqual(CONFLICT);

    await h.service.terminate(termination(ref, 'admin1', 0));
    await expect(
      refusal(
        h.service.undoTerminate({
          caseRef: ref,
          adminId: 'admin1',
          expectedVersion: 0,
          stepUpToken: 'p',
        })
      )
    ).resolves.toEqual(CONFLICT);
    expect(h.db.rows('user')[0]).toMatchObject({
      accountStatus: 'TERMINATED',
    });
  });
});

describe('UserBanService terminate policy', () => {
  it('records the first of two approvals and leaves the account banned', async () => {
    const { h, ref } = await policyCase([TWO_APPROVALS]);

    const result = await h.service.terminate(termination(ref, 'admin1', 0));

    expect(result).toMatchObject({ outcome: 'requested', caseRef: ref });
    expect(caseRow(h)).toMatchObject({
      status: 'OPEN',
      terminationRequestedBy: 'admin1',
      terminationRequestedAt: expect.any(Date),
      version: 1,
    });
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
    expect(h.db.rows('outboxEvent')).toHaveLength(1);
    expect(h.db.rows('userBanAuditLog').at(-1)).toMatchObject({
      action: 'TERMINATION_REQUESTED',
      actorId: 'admin1',
      detail: { reason: 'repeated attacks', stepUp: true },
    });
  });

  it('does not let the requester approve', async () => {
    const { h, ref } = await policyCase([TWO_APPROVALS]);
    await h.service.terminate(termination(ref, 'admin1', 0));

    await expect(
      refusal(h.service.terminate(termination(ref, 'admin1', 1)))
    ).resolves.toEqual({ status: 409, error: 'SECOND_ADMIN_REQUIRED' });
    expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
  });

  it('terminates on the approval of a different admin', async () => {
    const { h, ref } = await policyCase([TWO_APPROVALS]);
    await h.service.terminate(termination(ref, 'admin1', 0));

    const result = await h.service.terminate(termination(ref, 'admin2', 1));

    expect(result.outcome).toBe('terminated');
    expect(caseRow(h)).toMatchObject({
      status: 'TERMINATED',
      resolvedBy: 'admin2',
      terminationRequestedBy: 'admin1',
      version: 2,
    });
    expect(h.db.rows('userBanAuditLog').at(-1)).toMatchObject({
      action: 'TERMINATE',
      actorId: 'admin2',
      detail: { requestedBy: 'admin1' },
    });
  });

  it.each<[string, Row[], Row[]]>([
    ['there is one admin', [admin('admin1')], []],
    [
      'the other admin has no two-factor',
      [admin('admin1'), admin('admin2', { twoFactorEnabled: false })],
      [],
    ],
    [
      'the other admin is deactivated',
      [admin('admin1'), admin('admin2', { isActive: false })],
      [],
    ],
    [
      'the other admin is deleted',
      [admin('admin1'), admin('admin2', { deletedAt: new Date() })],
      [],
    ],
    [
      'the other admin is not in the allowed list',
      [admin('admin1'), admin('admin2')],
      [setting('terminate.allowed_admin_ids', '["admin1"]')],
    ],
  ])('ignores the two-person rule while %s', async (_name, admins, extra) => {
    const { h, ref } = await policyCase([TWO_APPROVALS, ...extra], admins);

    await expect(
      h.service.terminate(termination(ref, 'admin1', 0))
    ).resolves.toMatchObject({ outcome: 'terminated' });
  });

  it('limits who may request and approve to the allowed list, but not who may undo', async () => {
    const { h, ref } = await policyCase(
      [
        TWO_APPROVALS,
        setting('terminate.allowed_admin_ids', '["admin1","admin2"]'),
      ],
      [admin('admin1'), admin('admin2'), admin('admin3')]
    );
    const NOT_ALLOWED = { status: 403, error: 'ADMIN_NOT_ALLOWED' };

    await expect(
      refusal(h.service.terminate(termination(ref, 'admin3', 0)))
    ).resolves.toEqual(NOT_ALLOWED);
    await h.service.terminate(termination(ref, 'admin1', 0));
    await expect(
      refusal(h.service.terminate(termination(ref, 'admin3', 1)))
    ).resolves.toEqual(NOT_ALLOWED);
    await h.service.terminate(termination(ref, 'admin2', 1));

    await expect(
      h.service.undoTerminate({
        caseRef: ref,
        adminId: 'admin3',
        expectedVersion: 2,
        stepUpToken: 'p',
      })
    ).resolves.toMatchObject({ outcome: 'restored_to_banned' });
  });

  it('cancels a pending request, once', async () => {
    const { h, ref } = await policyCase([TWO_APPROVALS]);
    await h.service.terminate(termination(ref, 'admin1', 0));
    const cancel = { caseRef: ref, adminId: 'admin2', expectedVersion: 1 };

    await expect(
      refusal(
        h.service.cancelTerminationRequest({ ...cancel, expectedVersion: 0 })
      )
    ).resolves.toEqual(CONFLICT);
    await expect(h.service.cancelTerminationRequest(cancel)).resolves.toEqual({
      outcome: 'cancelled',
      caseRef: ref,
    });
    await expect(h.service.cancelTerminationRequest(cancel)).resolves.toEqual({
      outcome: 'cancelled',
      caseRef: ref,
    });

    expect(caseRow(h)).toMatchObject({
      terminationRequestedBy: null,
      terminationRequestedAt: null,
      version: 2,
    });
    expect(actions(h)).toEqual([
      'BAN_APPLIED',
      'TERMINATION_REQUESTED',
      'TERMINATION_REQUEST_CANCELLED',
    ]);
  });

  it('does not report a cancel on a case that is closed', async () => {
    const { h, ref } = await policyCase();
    await h.service.terminate(termination(ref, 'admin1', 0));

    await expect(
      refusal(
        h.service.cancelTerminationRequest({
          caseRef: ref,
          adminId: 'admin1',
          expectedVersion: 1,
        })
      )
    ).resolves.toEqual({ status: 409, error: 'CASE_NOT_OPEN' });
  });

  it('clears a pending request on unban', async () => {
    const { h, ref } = await policyCase([TWO_APPROVALS]);
    await h.service.terminate(termination(ref, 'admin1', 0));

    await h.service.unban({
      caseRef: ref,
      adminId: 'admin1',
      expectedVersion: 1,
    });

    expect(caseRow(h)).toMatchObject({
      terminationRequestedBy: null,
      terminationRequestedAt: null,
    });
  });

  it('clears the request on undo, so a new termination needs two admins again', async () => {
    const { h, ref } = await policyCase([TWO_APPROVALS]);
    await h.service.terminate(termination(ref, 'admin1', 0));
    await h.service.terminate(termination(ref, 'admin2', 1));

    await h.service.undoTerminate({
      caseRef: ref,
      adminId: 'admin1',
      expectedVersion: 2,
      stepUpToken: 'p',
    });

    expect(caseRow(h)).toMatchObject({ terminationRequestedBy: null });
    await expect(
      h.service.terminate(termination(ref, 'admin2', 3))
    ).resolves.toMatchObject({ outcome: 'requested' });
  });
});

describe('UserBanService resync, seen and note', () => {
  it('writes the keys the database asks for, and leaves a latch of an active account', async () => {
    const { h, ref } = await policyCase();
    await h.service.unban({
      caseRef: ref,
      adminId: 'admin1',
      expectedVersion: 0,
    });
    await h.redis.set('ub:ban:u1', '1');
    await h.redis.set('ub:latch:u1', '1');

    await expect(h.service.resync({ caseRef: ref })).resolves.toEqual({
      caseRef: ref,
      gate: 'synced',
    });
    expect([...h.redis.keys.keys()]).toEqual(['ub:latch:u1']);
    expect(actions(h)).toEqual(['BAN_APPLIED', 'UNBAN']);
  });

  it('puts a lost tombstone back, and says so when Redis is down', async () => {
    const { h, ref } = await policyCase();
    h.redis.keys.clear();

    await h.service.resync({ caseRef: ref });
    expect(h.redis.keys.has('ub:ban:u1')).toBe(true);

    h.redis.status = 'reconnecting';
    await expect(h.service.resync({ caseRef: ref })).resolves.toMatchObject({
      gate: 'failed',
    });
  });

  it('marks a case seen once and leaves its version', async () => {
    const { h, ref } = await policyCase();

    await h.service.markSeen({ caseRef: ref });
    const first = caseRow(h)['adminSeenAt'] as Date;
    await h.service.markSeen({ caseRef: ref });

    expect(first).toBeInstanceOf(Date);
    expect(caseRow(h)['adminSeenAt']).toEqual(first);
    expect(caseRow(h)['version']).toBe(0);
  });

  it('adds a note to the audit trail and leaves the version', async () => {
    const { h, ref } = await policyCase();

    await h.service.addNote({
      caseRef: ref,
      adminId: 'admin2',
      text: 'checked by hand',
    });

    expect(h.db.rows('userBanAuditLog').at(-1)).toMatchObject({
      caseId: caseRow(h)['id'],
      actorType: 'ADMIN',
      actorId: 'admin2',
      action: 'NOTE',
      detail: { text: 'checked by hand' },
    });
    expect(caseRow(h)['version']).toBe(0);
  });

  it('refuses all three for an unknown case', async () => {
    const h = fullAccount();
    const unknown = { caseRef: 'BC-000000', adminId: 'admin1', text: 'xyz' };
    const NOT_FOUND = { status: 404, error: 'CASE_NOT_FOUND' };

    await expect(refusal(h.service.resync(unknown))).resolves.toEqual(
      NOT_FOUND
    );
    await expect(refusal(h.service.markSeen(unknown))).resolves.toEqual(
      NOT_FOUND
    );
    await expect(refusal(h.service.addNote(unknown))).resolves.toEqual(
      NOT_FOUND
    );
  });
});

describe('UserBanService and billing (order UB-3e)', () => {
  async function banned() {
    const h = fullAccount();
    const { caseRef } = await h.service.manualBan({
      userId: 'u1',
      adminId: 'admin1',
      reason: 'scripted abuse',
    });
    return { h, caseRef: caseRef as string };
  }
  const caseRow = (h: Harness): Row => h.db.rows('userBanCase')[0];
  const billingOf = (h: Harness): unknown =>
    (caseRow(h)['priorStatuses'] as Row)['billing'];
  const at = (h: Harness, caseRef: string) => ({
    caseRef,
    adminId: 'admin1',
    expectedVersion: caseRow(h)['version'] as number,
  });
  const terminate = (h: Harness, caseRef: string) =>
    h.service.terminate({
      ...at(h, caseRef),
      reason: 'confirmed abuse',
      confirmation: `TERMINATE ${caseRef}`,
      stepUpToken: 'token',
    });

  it('a ban changes nothing in Stripe', async () => {
    const { h } = await banned();

    expect(h.stripe.calls).toEqual([]);
    expect(billingOf(h)).toBeUndefined();
  });

  it('terminate stops the renewal once the case has committed', async () => {
    const { h, caseRef } = await banned();

    await expect(terminate(h, caseRef)).resolves.toMatchObject({
      outcome: 'terminated',
      billing: 'scheduled',
    });

    expect(h.stripe.get().cancel_at_period_end).toBe(true);
    const audit = h.db
      .rows('userBanAuditLog')
      .find((row) => row['action'] === 'TERMINATE');
    expect(audit?.['detail']).toMatchObject({ billing: 'stop_renewal' });
  });

  it('terminate commits although Stripe is down, and says billing is pending', async () => {
    const { h, caseRef } = await banned();
    h.stripe.failNext('retrieve');

    await expect(terminate(h, caseRef)).resolves.toMatchObject({
      outcome: 'terminated',
      billing: 'pending',
    });

    expect(caseRow(h)['status']).toBe('TERMINATED');
    expect(billingOf(h)).toMatchObject({ status: 'pending', failures: 1 });
  });

  it('undo gives the renewal back', async () => {
    const { h, caseRef } = await banned();
    await terminate(h, caseRef);

    await expect(
      h.service.undoTerminate({ ...at(h, caseRef), stepUpToken: 'token' })
    ).resolves.toMatchObject({
      outcome: 'restored_to_banned',
      billing: 'synced',
    });
    expect(h.stripe.get().cancel_at_period_end).toBe(false);
  });

  it('unban resumes what the ban paused', async () => {
    const { h, caseRef } = await banned();
    await h.billing.pause({ ...at(h, caseRef), reason: 'renewal soon' });

    await expect(h.service.unban(at(h, caseRef))).resolves.toMatchObject({
      outcome: 'unbanned',
      billing: 'synced',
    });
    expect(h.stripe.get().pause_collection).toBeNull();
  });

  it('unban of a case that never touched billing asks Stripe nothing', async () => {
    const { h, caseRef } = await banned();

    const result = await h.service.unban(at(h, caseRef));

    expect(result).not.toHaveProperty('billing');
    expect(h.stripe.calls).toEqual([]);
  });

  it('terminate without a Stripe subscription records no billing', async () => {
    const { h, caseRef } = await banned();
    Object.assign(h.db.rows('subscription')[0], { stripeSubscriptionId: null });

    await expect(terminate(h, caseRef)).resolves.not.toHaveProperty('billing');
    expect(billingOf(h)).toBeUndefined();
    expect(h.stripe.calls).toEqual([]);
  });
});

describe('UserBanService and appeals (order UB-4)', () => {
  const act = (ref: string, expectedVersion = 0) => ({
    caseRef: ref,
    adminId: 'admin2',
    expectedVersion,
  });
  const terminate = (ref: string) => ({
    ...act(ref),
    reason: 'repeated attacks',
    confirmation: `TERMINATE ${ref}`,
    stepUpToken: 'step-up-proof',
  });
  const undo = (ref: string) => ({
    ...act(ref, 1),
    stepUpToken: 'another-proof',
  });

  const appealRow = (h: Harness): Row => h.db.rows('userBanAppeal')[0] as Row;
  const caseRow = (h: Harness): Row => h.db.rows('userBanCase')[0] as Row;

  /** A banned account whose appeal is waiting, as `AppealService.submit` leaves it. */
  async function appealedAccount(
    appeal: Row = {}
  ): Promise<{ h: Harness; ref: string }> {
    const h = fullAccount();
    const ref = await banned(h);
    Object.assign(caseRow(h), { status: 'APPEALED' });
    h.db.rows('userBanAppeal').push({
      id: 'appeal-1',
      caseId: caseRow(h)['id'],
      userId: 'u1',
      message: 'Please look at this again.',
      status: 'PENDING',
      submittedAt: new Date(),
      reviewedAt: null,
      reviewedBy: null,
      ...appeal,
    });
    return { h, ref };
  }

  it('unban answers a waiting appeal', async () => {
    const { h, ref } = await appealedAccount();

    await h.service.unban(act(ref));

    expect(appealRow(h)).toMatchObject({
      status: 'REVIEWED',
      reviewedBy: 'admin2',
      reviewedAt: expect.any(Date),
    });
  });

  it('terminate answers it, and undo gives it back', async () => {
    const { h, ref } = await appealedAccount();

    await h.service.terminate(terminate(ref));
    expect(appealRow(h)).toMatchObject({
      status: 'REVIEWED',
      reviewedBy: 'admin2',
    });

    await h.service.undoTerminate(undo(ref));
    expect(appealRow(h)).toMatchObject({
      status: 'PENDING',
      reviewedBy: null,
      reviewedAt: null,
    });
    expect(caseRow(h)['status']).toBe('APPEALED');
  });

  it('undo leaves an appeal that was already answered, and the case appealed', async () => {
    const reviewedAt = new Date('2026-12-02T00:00:00.000Z');
    const { h, ref } = await appealedAccount({
      status: 'REVIEWED',
      reviewedAt,
      reviewedBy: 'admin1',
    });

    await h.service.terminate(terminate(ref));
    await h.service.undoTerminate(undo(ref));

    expect(appealRow(h)).toMatchObject({
      status: 'REVIEWED',
      reviewedBy: 'admin1',
      reviewedAt,
    });
    expect(caseRow(h)['status']).toBe('APPEALED');
  });

  describe('keepSuspended', () => {
    const events = (h: Harness): Row[] =>
      h.db
        .rows('outboxEvent')
        .filter((event) => event['eventType'] === 'USER_APPEAL_KEPT');

    it('answers the appeal and leaves the account banned', async () => {
      const { h, ref } = await appealedAccount();

      const result = await h.service.keepSuspended({
        ...act(ref),
        note: 'the evidence holds',
      });

      expect(result).toEqual({ outcome: 'kept', caseRef: ref });
      expect(h.db.rows('user')[0]).toMatchObject({ accountStatus: 'BANNED' });
      expect(appealRow(h)).toMatchObject({
        status: 'REVIEWED',
        reviewedBy: 'admin2',
      });
      expect(caseRow(h)).toMatchObject({ status: 'APPEALED', version: 1 });
      expect(h.db.rows('userBanAuditLog').at(-1)).toMatchObject({
        actorType: 'ADMIN',
        actorId: 'admin2',
        action: 'APPEAL_KEPT',
        detail: { note: 'the evidence holds' },
      });
      expect(events(h)).toEqual([
        expect.objectContaining({
          aggregateId: 'u1',
          payload: { caseId: caseRow(h)['id'], caseRef: ref },
        }),
      ]);
    });

    it('is done once: a repeat is no conflict and tells nobody again', async () => {
      const { h, ref } = await appealedAccount();
      await h.service.keepSuspended(act(ref));

      await expect(h.service.keepSuspended(act(ref))).resolves.toEqual({
        outcome: 'already_kept',
        caseRef: ref,
      });
      expect(events(h)).toHaveLength(1);
    });

    it('refuses a case that moved on since it was read', async () => {
      const { h, ref } = await appealedAccount();

      await expect(
        refusal(h.service.keepSuspended(act(ref, 7)))
      ).resolves.toEqual({ status: 409, error: 'CASE_VERSION_CONFLICT' });
      expect(appealRow(h)['status']).toBe('PENDING');
    });

    it('refuses a case with no appeal', async () => {
      const h = fullAccount();
      const ref = await banned(h);

      await expect(refusal(h.service.keepSuspended(act(ref)))).resolves.toEqual(
        { status: 409, error: 'NO_WAITING_APPEAL' }
      );
    });

    it('refuses an account that is no longer banned', async () => {
      const { h, ref } = await appealedAccount();
      await h.service.unban(act(ref));

      await expect(
        refusal(h.service.keepSuspended(act(ref, 1)))
      ).resolves.toEqual({ status: 409, error: 'NOT_BANNED' });
    });
  });
});
