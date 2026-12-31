/**
 * UB-2b against a REAL PostgreSQL: what the in-memory fake of `user-ban.service.spec.ts` cannot
 * show. All effects of a ban commit together or not at all, two bans racing each other produce one
 * case (the row lock), and the queries run against the real columns, enums and constraints.
 *
 * SKIPPED unless both are set (same convention as money-service's `*.pg.spec.ts`; the database
 * holds the monolith's migrations):
 *   CYCLE_PG_URL         postgres URL on localhost / 127.0.0.1, as a superuser
 *   CYCLE_PG_ALLOW_WIPE  "yes" (it inserts rows tagged with a random run id and one trigger,
 *                        which it drops)
 *
 * Run: npx jest src/user-ban/user-ban.pg.spec.ts --runInBand
 */

import { randomBytes } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { identityValue } from '@trading-alerts/types/user-ban';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';

import { createFakeRedis } from '../../test/user-ban-db-fake';
import { clearUserActiveCache } from '../auth/user-active.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { AppealService } from './appeal.service';
import type { BanBillingService } from './ban-billing.service';
import { BanGateService } from './ban-gate.service';
import { ResellerProfileStore } from './reseller-profile.store';
import { SignupGuardService } from './signup-guard.service';
import { UserBanConfigService } from './user-ban-config.service';
import { UserBanService } from './user-ban.service';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}

const run = randomBytes(4).toString('hex');

(enabled ? describe : describe.skip)('UserBanService on PostgreSQL', () => {
  let prisma: PrismaClient;
  let service: UserBanService;
  let appeals: AppealService;
  let redis: ReturnType<typeof createFakeRedis>['client'];
  let seeded = 0;

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: URL }),
    });
    await prisma.$connect();
    const fake = createFakeRedis();
    redis = fake.client;
    const db = prisma as unknown as PrismaService;
    service = new UserBanService(
      db,
      new UserBanConfigService(db),
      new BanGateService(db, fake.service as unknown as RedisService),
      new ResellerProfileStore(),
      // These cases have no Stripe subscription: ban-billing.service.spec.ts covers billing.
      { reconcile: async () => 'none' } as unknown as BanBillingService
    );
    // No seeded account has two-factor, so no code is counted in Redis.
    appeals = new AppealService(db, fake.service as unknown as RedisService);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  beforeEach(() => clearUserActiveCache());

  /** A PRO user who is an affiliate and a reseller, signed in on one device. */
  async function seed(prefix = 'ub'): Promise<string> {
    seeded += 1;
    const id = `${prefix}-${run}-${seeded}`;
    const later = new Date(Date.now() + 86_400_000);
    await prisma.$executeRaw`
      INSERT INTO "User" ("id", "email", "tier", "updatedAt")
      VALUES (${id}, ${`${id}@example.com`}, 'PRO', now())`;
    await prisma.$executeRaw`
      INSERT INTO "Session" ("id", "sessionToken", "userId", "expires")
      VALUES (${`s-${id}`}, ${`st-${id}`}, ${id}, ${later})`;
    await prisma.$executeRaw`
      INSERT INTO "RefreshToken" ("id", "hashedToken", "userId", "expiresAt")
      VALUES (${`r-${id}`}, ${`h-${id}`}, ${id}, ${later})`;
    await prisma.$executeRaw`
      INSERT INTO "user_sessions" ("id", "userId", "expiresAt")
      VALUES (${`d-${id}`}, ${id}, ${later})`;
    await prisma.$executeRaw`
      INSERT INTO "Subscription" ("id", "userId", "amountUsd", "status", "updatedAt")
      VALUES (${`sub-${id}`}, ${id}, 29, 'ACTIVE', now())`;
    await prisma.$executeRaw`
      INSERT INTO "AffiliateProfile"
        ("id", "userId", "fullName", "country", "paymentMethod", "paymentDetails", "status", "updatedAt")
      VALUES (${`a-${id}`}, ${id}, 'Test', 'TH', 'PAYPAL', '{}', 'ACTIVE', now())`;
    await prisma.$executeRaw`
      INSERT INTO "ResellerProfile"
        ("id", "userId", "partnerHandle", "fullLegalName", "country", "primaryChannelUrl",
         "primaryPlatform", "contactEmail", "messagingChannel", "messagingHandle", "utmUrl",
         "payoutMethod", "status", "createdBy", "updatedAt")
      VALUES (${`x-${id}`}, ${id}, ${`U${run.slice(0, 6).toUpperCase()}${seeded}`}, 'Test', 'TH',
        'https://example.com/c', 'TIKTOK', ${`${id}@example.com`}, 'LINE', 'handle',
        'https://example.com/?u=1', 'WISE', 'ACTIVE', 'seed', now())`;
    return id;
  }

  async function state(userId: string) {
    const [user, sessions, tokens, devices, affiliate, reseller, cases] =
      await Promise.all([
        prisma.user.findUniqueOrThrow({
          where: { id: userId },
          select: {
            accountStatus: true,
            isActive: true,
            sessionVersion: true,
          },
        }),
        prisma.session.count({ where: { userId } }),
        prisma.refreshToken.count({ where: { userId } }),
        prisma.userSession.count({ where: { userId, isActive: true } }),
        prisma.affiliateProfile.findUniqueOrThrow({
          where: { userId },
          select: { status: true },
        }),
        prisma.$queryRaw<{ status: string; suspendedAt: Date | null }[]>`
          SELECT "status", "suspendedAt" FROM "ResellerProfile" WHERE "userId" = ${userId}`,
        prisma.userBanCase.findMany({
          where: { userId },
          select: { ref: true, status: true },
        }),
      ]);
    const events = await prisma.outboxEvent.findMany({
      where: { aggregateId: userId },
      orderBy: { createdAt: 'asc' },
      select: { eventType: true },
    });
    return {
      user,
      sessions,
      tokens,
      devices,
      affiliate: affiliate.status,
      reseller: reseller[0]?.status,
      cases,
      events: events.map((e) => e.eventType),
    };
  }

  const untouched = {
    user: { accountStatus: 'ACTIVE', isActive: true, sessionVersion: 0 },
    sessions: 1,
    tokens: 1,
    devices: 1,
    affiliate: 'ACTIVE',
    reseller: 'ACTIVE',
    cases: [],
    events: [],
  };

  /** The seeded account is a partner, which `manualBan` refuses (order UB-3, K2). */
  const ban = (userId: string) =>
    service.ban({
      userId,
      actor: { type: 'ADMIN', id: 'admin-1' },
      trigger: 'MANUAL_ADMIN',
      mode: 'manual',
      summary: 'Manual ban: pg spec',
      reason: 'pg spec',
    });

  it('commits every effect of a ban together, and unban restores the account', async () => {
    const id = await seed();

    const result = await ban(id);

    await expect(state(id)).resolves.toEqual({
      user: { accountStatus: 'BANNED', isActive: true, sessionVersion: 1 },
      sessions: 0,
      tokens: 0,
      devices: 0,
      affiliate: 'SUSPENDED',
      reseller: 'SUSPENDED',
      cases: [{ ref: result.caseRef, status: 'OPEN' }],
      events: ['USER_BANNED'],
    });
    expect(redis.keys.has(`ub:ban:${id}`)).toBe(true);
    // the raw statement stores the instant in UTC, like every Prisma write (no zone shift)
    const [suspended] = await prisma.$queryRaw<{ suspendedAt: Date }[]>`
      SELECT "suspendedAt" FROM "ResellerProfile" WHERE "userId" = ${id}`;
    expect(
      Math.abs(Date.now() - (suspended?.suspendedAt.getTime() ?? 0))
    ).toBeLessThan(60_000);

    await service.unban({
      caseRef: result.caseRef as string,
      adminId: 'a',
      expectedVersion: 0,
    });

    await expect(state(id)).resolves.toMatchObject({
      user: { accountStatus: 'ACTIVE' },
      affiliate: 'ACTIVE',
      reseller: 'ACTIVE',
      cases: [{ ref: result.caseRef, status: 'UNBANNED' }],
      events: ['USER_BANNED', 'USER_UNBANNED'],
    });
    expect(redis.keys.has(`ub:ban:${id}`)).toBe(false);
  });

  it('commits nothing when the last statements fail, and leaves the latch', async () => {
    const id = await seed('ubfail');
    await prisma.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION ub_spec_refuse() RETURNS trigger AS $$
      BEGIN
        IF NEW."aggregateId" LIKE 'ubfail-%' THEN RAISE EXCEPTION 'ub spec'; END IF;
        RETURN NEW;
      END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`
      CREATE TRIGGER ub_spec_refuse BEFORE INSERT ON "OutboxEvent"
      FOR EACH ROW EXECUTE FUNCTION ub_spec_refuse()`);
    await redis.set(`ub:latch:${id}`, '1');

    try {
      await expect(ban(id)).rejects.toThrow();

      await expect(state(id)).resolves.toEqual(untouched);
      expect(redis.keys.has(`ub:latch:${id}`)).toBe(true);
      expect(redis.keys.has(`ub:ban:${id}`)).toBe(false);
    } finally {
      await prisma.$executeRawUnsafe(
        'DROP TRIGGER ub_spec_refuse ON "OutboxEvent"'
      );
      await prisma.$executeRawUnsafe('DROP FUNCTION ub_spec_refuse()');
    }
  });

  it('turns two bans at once into one case: the row lock', async () => {
    const id = await seed();

    const results = await Promise.all([ban(id), ban(id), ban(id)]);

    expect(results.map((r) => r.outcome).sort()).toEqual([
      'already_banned',
      'already_banned',
      'banned',
    ]);
    const after = await state(id);
    expect(after.cases).toHaveLength(1);
    expect(after.events).toEqual(['USER_BANNED']);
    expect(after.user.sessionVersion).toBe(1);
  });

  it('refuses an admin and changes nothing', async () => {
    const id = await seed();
    await prisma.$executeRaw`UPDATE "User" SET "role" = 'ADMIN' WHERE "id" = ${id}`;

    // the refusal comes out of the transaction with its HTTP status intact
    await expect(ban(id)).rejects.toMatchObject({ status: 409 });

    await expect(state(id)).resolves.toEqual(untouched);
    expect(redis.keys.has(`ub:ban:${id}`)).toBe(false);
  });

  it('terminates, undoes and keeps the audit trail', async () => {
    const id = await seed();
    const { caseRef } = await ban(id);
    const ref = caseRef as string;
    await prisma.$executeRaw`
      INSERT INTO "AccountDeletionRequest"
        ("id", "userId", "token", "status", "expiresAt", "updatedAt")
      VALUES (${`del-${id}`}, ${id}, ${`tok-${id}`}, 'PENDING', now() + interval '1 day', now())`;

    await service.terminate({
      caseRef: ref,
      adminId: 'admin-1',
      reason: 'pg spec',
      confirmation: `TERMINATE ${ref}`,
      stepUpToken: 'proof',
      expectedVersion: 0,
    });

    await expect(state(id)).resolves.toMatchObject({
      user: { accountStatus: 'TERMINATED', isActive: false },
      affiliate: 'INACTIVE',
      reseller: 'SUSPENDED',
      cases: [{ ref, status: 'TERMINATED' }],
    });
    await expect(
      prisma.accountDeletionRequest.findUniqueOrThrow({
        where: { id: `del-${id}` },
        select: { status: true },
      })
    ).resolves.toEqual({ status: 'CANCELLED' });

    await service.undoTerminate({
      caseRef: ref,
      adminId: 'admin-2',
      stepUpToken: 'proof',
      expectedVersion: 1,
    });

    await expect(state(id)).resolves.toMatchObject({
      user: { accountStatus: 'BANNED', isActive: true },
      affiliate: 'SUSPENDED',
      cases: [{ ref, status: 'OPEN' }],
    });
    await expect(
      prisma.accountDeletionRequest.findUniqueOrThrow({
        where: { id: `del-${id}` },
        select: { status: true, cancelledAt: true },
      })
    ).resolves.toEqual({ status: 'PENDING', cancelledAt: null });
    const audit = await prisma.userBanAuditLog.findMany({
      where: { actorId: { in: ['admin-1', 'admin-2'] } },
      select: { action: true },
    });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['BAN_APPLIED', 'TERMINATE', 'UNDO_TERMINATE'])
    );
  });

  it('lets only one of an unban and a terminate win', async () => {
    const id = await seed();
    const { caseRef } = await ban(id);
    const ref = caseRef as string;

    const results = await Promise.allSettled([
      service.unban({
        caseRef: ref,
        adminId: 'admin-1',
        expectedVersion: 0,
      }),
      service.terminate({
        caseRef: ref,
        adminId: 'admin-2',
        reason: 'pg spec',
        confirmation: `TERMINATE ${ref}`,
        stepUpToken: 'proof',
        expectedVersion: 0,
      }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const { user, cases } = await state(id);
    const terminated = user.accountStatus === 'TERMINATED';
    expect(cases).toEqual([
      { ref, status: terminated ? 'TERMINATED' : 'UNBANNED' },
    ]);
    expect(redis.keys.has(`ub:ban:${id}`)).toBe(terminated);
  });

  /** An administrator the two-person rule can count (UB-D21). */
  async function seedAdmin(): Promise<string> {
    seeded += 1;
    const id = `ubadmin-${run}-${seeded}`;
    await prisma.$executeRaw`
      INSERT INTO "User" ("id", "email", "role", "twoFactorEnabled", "updatedAt")
      VALUES (${id}, ${`${id}@example.com`}, 'ADMIN', true, now())`;
    return id;
  }

  it('terminates once when two approvals arrive at once', async () => {
    const id = await seed();
    const [requester, second, third] = [
      await seedAdmin(),
      await seedAdmin(),
      await seedAdmin(),
    ];
    const { caseRef } = await ban(id);
    const ref = caseRef as string;
    const terminate = (adminId: string, expectedVersion: number) =>
      service.terminate({
        caseRef: ref,
        adminId,
        expectedVersion,
        reason: 'pg spec',
        confirmation: `TERMINATE ${ref}`,
        stepUpToken: 'proof',
      });
    await prisma.systemConfig.create({
      data: {
        key: 'user_ban.terminate.required_approvals',
        value: '2',
        valueType: 'number',
        category: 'user_ban',
      },
    });

    try {
      await expect(terminate(requester, 0)).resolves.toMatchObject({
        outcome: 'requested',
      });

      const results = await Promise.all([
        terminate(second, 1),
        terminate(third, 1),
      ]);

      expect(results.map((r) => r.outcome).sort()).toEqual([
        'already_terminated',
        'terminated',
      ]);
      await expect(state(id)).resolves.toMatchObject({
        user: { accountStatus: 'TERMINATED' },
        events: ['USER_BANNED', 'USER_TERMINATED'],
      });
      await expect(
        prisma.userBanAuditLog.count({
          where: { action: 'TERMINATE', actorId: { in: [second, third] } },
        })
      ).resolves.toBe(1);
    } finally {
      await prisma.systemConfig.delete({
        where: { key: 'user_ban.terminate.required_approvals' },
      });
    }
  });

  it('honours the allow-list row', async () => {
    const id = await seed();
    const value = JSON.stringify([
      {
        kind: 'user',
        value: id,
        reason: 'pg spec',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    ]);
    await prisma.systemConfig.create({
      data: {
        key: 'user_ban.allowlist',
        value,
        valueType: 'json',
        category: 'user_ban',
      },
    });
    try {
      await expect(ban(id)).rejects.toThrow();
      await expect(state(id)).resolves.toEqual(untouched);
    } finally {
      await prisma.systemConfig.delete({
        where: { key: 'user_ban.allowlist' },
      });
    }
  });

  /** A banned account and what its appeal ticket would name. */
  async function bannedSubject() {
    const userId = await seed();
    const { caseRef } = await ban(userId);
    const { id: caseId } = await prisma.userBanCase.findUniqueOrThrow({
      where: { ref: caseRef as string },
      select: { id: true },
    });
    return { userId, caseId, caseRef: caseRef as string };
  }

  const caseAndAppeal = async (caseId: string) => ({
    banCase: await prisma.userBanCase.findUniqueOrThrow({
      where: { id: caseId },
      select: { status: true, version: true },
    }),
    appeal: await prisma.userBanAppeal.findUnique({
      where: { caseId },
      select: { status: true },
    }),
  });

  const message = 'I believe this was a mistake, please look again.';

  it('files one appeal when two arrive at once', async () => {
    const { userId, caseId } = await bannedSubject();

    const results = await Promise.allSettled([
      appeals.submit({ userId, caseId }, { message }),
      appeals.submit({ userId, caseId }, { message }),
    ]);

    expect(results.filter((one) => one.status === 'fulfilled')).toHaveLength(1);
    await expect(
      prisma.userBanAppeal.count({ where: { caseId } })
    ).resolves.toBe(1);
    await expect(
      prisma.outboxEvent.count({
        where: { aggregateId: userId, eventType: 'USER_APPEAL_SUBMITTED' },
      })
    ).resolves.toBe(1);
  });

  it('never leaves a waiting appeal on an account an unban reached first or last', async () => {
    const { userId, caseId, caseRef } = await bannedSubject();

    const [appeal, unban] = await Promise.allSettled([
      appeals.submit({ userId, caseId }, { message }),
      service.unban({ caseRef, adminId: 'a', expectedVersion: 0 }),
    ]);
    const after = await caseAndAppeal(caseId);

    if (unban.status === 'fulfilled') {
      // The unban went first: the appeal was refused.
      expect(appeal.status).toBe('rejected');
      expect(after).toEqual({
        banCase: { status: 'UNBANNED', version: 1 },
        appeal: null,
      });
    } else {
      // The appeal went first: the unban was made against an old page.
      expect(appeal.status).toBe('fulfilled');
      expect(after).toEqual({
        banCase: { status: 'APPEALED', version: 1 },
        appeal: { status: 'PENDING' },
      });
    }
  });

  it('keeps, terminates and undoes on the real columns and constraints', async () => {
    const { userId, caseId, caseRef } = await bannedSubject();
    await appeals.submit({ userId, caseId }, { message, locale: 'th' });

    await service.keepSuspended({
      caseRef,
      adminId: 'a',
      expectedVersion: 1,
      note: 'pg spec',
    });
    await expect(caseAndAppeal(caseId)).resolves.toEqual({
      banCase: { status: 'APPEALED', version: 2 },
      appeal: { status: 'REVIEWED' },
    });

    await service.terminate({
      caseRef,
      adminId: 'a',
      expectedVersion: 2,
      reason: 'pg spec',
      confirmation: `TERMINATE ${caseRef}`,
      stepUpToken: 'checked-by-the-guard',
    });
    await service.undoTerminate({
      caseRef,
      adminId: 'a',
      expectedVersion: 3,
      stepUpToken: 'checked-by-the-guard',
    });

    await expect(caseAndAppeal(caseId)).resolves.toEqual({
      banCase: { status: 'APPEALED', version: 4 },
      appeal: { status: 'REVIEWED' },
    });
    await expect(appeals.status({ userId, caseId })).resolves.toMatchObject({
      state: 'kept',
    });
  });

  // UB-5b: the block list and the sign-up guard on the real columns, constraints and SQL.
  it('writes the block list at terminate, the guard reads it, and undo revokes it', async () => {
    const keyring = JSON.stringify({
      active: 'k1',
      keys: { k1: randomBytes(32).toString('base64') },
    });
    process.env['UB_KEYRING'] = keyring;
    const ring = parseKeyring({ UB_KEYRING: keyring });
    const { userId, caseId, caseRef } = await bannedSubject();
    const other = await seed('other');
    const address = `gm.${run}+tag@gmail.com`;
    await prisma.$executeRaw`
      UPDATE "User" SET "email" = ${address} WHERE "id" = ${userId}`;
    await prisma.$executeRaw`
      INSERT INTO "Account" ("id", "userId", "type", "provider", "providerAccountId")
      VALUES (${`acc-${userId}`}, ${userId}, 'oauth', 'google', ${`sub-${userId}`})`;
    const deviceId = randomBytes(16).toString('base64url');
    const didHash = ring.hmacIdentifier(identityValue('did', deviceId)).hash;
    const ipHash = ring.hmacIdentifier(identityValue('ip', userId)).hash;
    await prisma.deviceRecord.create({
      data: {
        didHash,
        kid: 'k1',
        fpHash: `fp-${run}`,
        osFamily: 'windows',
        browser: 'chrome',
      },
    });
    for (const id of [userId, other]) {
      await prisma.deviceUserLink.create({
        data: { didHash, userId: id, kid: 'k1', kind: 'LOGIN', ipHash },
      });
    }

    await expect(service.blockCandidates({ caseRef })).resolves.toEqual({
      candidates: [
        { kind: 'DEVICE_ID', others: 1, suggested: true },
        { kind: 'DEVICE_FP', others: 1, suggested: true },
        { kind: 'EMAIL', others: 0, suggested: true },
        { kind: 'OAUTH_SUBJECT', others: 0, suggested: true },
        { kind: 'IP', others: 1, suggested: false },
      ],
    });

    const terminate = (expectedVersion: number) =>
      service.terminate({
        caseRef,
        adminId: 'a',
        expectedVersion,
        reason: 'pg spec',
        confirmation: `TERMINATE ${caseRef}`,
        stepUpToken: 'checked-by-the-guard',
        block: ['DEVICE_ID', 'EMAIL', 'OAUTH_SUBJECT', 'IP'],
      });
    await terminate(0);

    const live = () =>
      prisma.blockedIdentity.findMany({
        where: { caseId, revokedAt: null },
        orderBy: { kind: 'asc' },
        select: { kind: true, shared: true },
      });
    await expect(live()).resolves.toEqual([
      { kind: 'DEVICE_ID', shared: false },
      { kind: 'EMAIL', shared: false },
      { kind: 'IP', shared: false },
      { kind: 'OAUTH_SUBJECT', shared: false },
    ]);

    await prisma.$executeRaw`
      INSERT INTO "SystemConfig"
        ("id", "key", "value", "valueType", "category", "updatedBy", "updatedAt")
      VALUES (${`cfg-${run}`}, 'user_ban.signup_guard', 'enforce', 'string', 'user_ban', 'pg spec', now())`;
    const guard = new SignupGuardService(
      prisma as unknown as PrismaService,
      createFakeRedis().service as unknown as RedisService
    );
    try {
      const verdict = await guard.check({
        provider: 'credentials',
        email: `g.m${run}@googlemail.com`,
      });
      expect(verdict).toMatchObject({ refused: true });
      const event = await prisma.signupBlockEvent.findUniqueOrThrow({
        where: { ref: (verdict as { ref: string }).ref },
      });
      expect(event).toMatchObject({
        decision: 'BLOCK',
        score: 100,
        caseIds: [caseId],
        status: 'OPEN',
        userId: null,
      });
      await guard.linkUser(event.ref, other);

      await service.undoTerminate({
        caseRef,
        adminId: 'a',
        expectedVersion: 1,
        stepUpToken: 'checked-by-the-guard',
      });
      await expect(live()).resolves.toEqual([]);
      await expect(
        guard.check({ provider: 'credentials', email: address })
      ).resolves.toEqual({ refused: false });

      // The unique key holds: a second termination revives the same rows.
      await terminate(2);
      await expect(
        prisma.blockedIdentity.count({ where: { caseId } })
      ).resolves.toBe(4);
      await expect(live()).resolves.toHaveLength(4);
    } finally {
      await prisma.$executeRaw`DELETE FROM "SystemConfig" WHERE "id" = ${`cfg-${run}`}`;
      delete process.env['UB_KEYRING'];
    }
  });

  // UB-5c: an admin's allowance and the removal of one entry, on the real columns and SQL.
  it('lets a refused address sign up once allowed, and after its entry is removed', async () => {
    const keyring = JSON.stringify({
      active: 'k1',
      keys: { k1: randomBytes(32).toString('base64') },
    });
    process.env['UB_KEYRING'] = keyring;
    const address = `allow.${run}@example.com`;
    const caseId = `case-${run}`;
    const entry = await prisma.blockedIdentity.create({
      data: {
        caseId,
        kind: 'EMAIL',
        valueHash: parseKeyring({ UB_KEYRING: keyring }).hmacIdentifier(
          identityValue('email', address)
        ).hash,
        kid: 'k1',
        createdBy: 'a',
      },
    });
    await prisma.$executeRaw`
      INSERT INTO "SystemConfig"
        ("id", "key", "value", "valueType", "category", "updatedBy", "updatedAt")
      VALUES (${`cfg-allow-${run}`}, 'user_ban.signup_guard', 'enforce', 'string', 'user_ban', 'pg spec', now())`;
    const guard = new SignupGuardService(
      prisma as unknown as PrismaService,
      createFakeRedis().service as unknown as RedisService
    );
    const signUp = () =>
      guard.check({ provider: 'credentials', email: address });

    try {
      const refused = (await signUp()) as { refused: true; ref: string };
      expect(refused.refused).toBe(true);

      const allow = () =>
        service.allowSignup({
          signupRef: refused.ref,
          adminId: 'a',
          reason: 'pg spec',
        });
      await expect(allow()).resolves.toMatchObject({ outcome: 'allowed' });
      await expect(allow()).resolves.toMatchObject({
        outcome: 'already_allowed',
      });

      const passed = (await signUp()) as {
        refused: false;
        eventRef: string;
      };
      expect(passed.refused).toBe(false);
      await expect(
        prisma.signupBlockEvent.findUniqueOrThrow({
          where: { ref: passed.eventRef },
          select: { decision: true, status: true },
        })
      ).resolves.toEqual({ decision: 'BLOCK', status: 'ALLOWED' });

      await prisma.signupAllowance.updateMany({
        where: { createdBy: 'a' },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      });
      await expect(signUp()).resolves.toMatchObject({ refused: true });

      await expect(
        service.removeBlockEntry({
          entryId: entry.id,
          adminId: 'a',
          reason: 'pg spec',
          stepUpToken: 'checked-by-the-guard',
        })
      ).resolves.toEqual({ outcome: 'removed' });
      await expect(signUp()).resolves.toEqual({ refused: false });

      await expect(
        prisma.userBanAuditLog.findMany({
          where: { caseId },
          orderBy: { createdAt: 'asc' },
          select: { action: true },
        })
      ).resolves.toEqual([
        { action: 'SIGNUP_ALLOWED' },
        { action: 'BLOCK_ENTRY_REMOVED' },
      ]);
    } finally {
      await prisma.$executeRaw`DELETE FROM "SystemConfig" WHERE "id" = ${`cfg-allow-${run}`}`;
      delete process.env['UB_KEYRING'];
    }
  });
});
