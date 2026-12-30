/**
 * Orders T2a and T2c against a REAL PostgreSQL: what the in-memory fakes cannot show. The narrow
 * read models match the real columns and enums, the raw statements run, an automatic action writes
 * through the real ban service, and the listed database grants are enough and are checked.
 *
 * SKIPPED unless both are set, as `user-ban.pg.spec.ts`:
 *   CYCLE_PG_URL         postgres URL on localhost / 127.0.0.1, as a superuser; the database holds
 *                        the monolith's tables
 *   CYCLE_PG_ALLOW_WIPE  "yes" (it empties the sample, trial, alert and ban tables, and creates
 *                        and drops one role)
 *
 * Run: npx jest src/trial-abuse/trial-abuse.pg.spec.ts --runInBand
 */

import { randomBytes } from 'crypto';

import { Logger } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

import { createFakeRedis } from '../../test/user-ban-db-fake';
import { clearUserActiveCache } from '../auth/user-active.util';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';
import type { BanBillingService } from '../user-ban/ban-billing.service';
import { BanGateService } from '../user-ban/ban-gate.service';
import { ResellerProfileStore } from '../user-ban/reseller-profile.store';
import { UserBanConfigService } from '../user-ban/user-ban-config.service';
import { UserBanService } from '../user-ban/user-ban.service';

import { SampleActionExecutor } from './sample-action.executor';
import { REQUIRED_GRANTS, SampleActionStore } from './sample-action.store';
import { TrialAbuseWorker } from './trial-abuse.worker';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}

const run = randomBytes(4).toString('hex');
const DAY_MS = 86_400_000;

(enabled ? describe : describe.skip)('free sample review on PostgreSQL', () => {
  let prisma: PrismaClient;
  let worker: TrialAbuseWorker;
  let redis: ReturnType<typeof createFakeRedis>;
  let seeded = 0;

  /** The hourly worker over one database connection, with the real ban service. */
  function workerFor(client: PrismaClient): TrialAbuseWorker {
    const db = client as unknown as PrismaService;
    const redisService = redis.service as unknown as RedisService;
    const banConfig = new UserBanConfigService(db);
    const bans = new UserBanService(
      db,
      banConfig,
      new BanGateService(db, redisService),
      new ResellerProfileStore(),
      // a ban starts no billing work
      {} as unknown as BanBillingService
    );
    return new TrialAbuseWorker(
      db,
      banConfig,
      new ResellerProfileStore(),
      new SampleActionExecutor(db, redisService, bans, new SampleActionStore())
    );
  }

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: URL }),
    });
    await prisma.$connect();
    redis = createFakeRedis();
    worker = workerFor(prisma);
    await prisma.$executeRaw`
      INSERT INTO "SampleCodeBatch"
        ("id", "batchNumber", "holderType", "holderUserId", "codeCount", "trialDays", "expiresAt",
         "createdBy")
      VALUES (${`b-${run}`}, ${`FS-${run}`}, 'ADMIN', 'admin', 20, 7,
        ${new Date(Date.now() + 30 * DAY_MS)}, 'admin')`;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  beforeEach(async () => {
    clearUserActiveCache();
    redis.client.keys.clear();
    await prisma.$executeRaw`DELETE FROM "FraudAlert"`;
    await prisma.$executeRaw`DELETE FROM "user_ban_audit_log"`;
    await prisma.$executeRaw`DELETE FROM "user_ban_cases"`;
    await prisma.$executeRaw`DELETE FROM "OutboxEvent"`;
    await prisma.$executeRaw`DELETE FROM "Notification"`;
    await prisma.$executeRaw`DELETE FROM "SampleCode"`;
    await prisma.$executeRaw`DELETE FROM "TrialGrant"`;
    await prisma.$executeRaw`
      DELETE FROM "SystemConfig" WHERE "key" = 'trial_abuse.mode'`;
  });

  async function setMode(value: string): Promise<void> {
    await prisma.$executeRaw`
      INSERT INTO "SystemConfig" ("id", "key", "value", "category", "updatedAt")
      VALUES (${`cfg-${run}`}, 'trial_abuse.mode', ${value}, 'sample_code', now())`;
  }

  /** A user who redeemed a sample `daysAgo` days ago, on one shared computer and network. */
  async function redeemer(
    daysAgo: number,
    device: string | null = null
  ): Promise<string> {
    seeded += 1;
    const id = `tr-${run}-${seeded}`;
    const at = new Date(Date.now() - daysAgo * DAY_MS);
    const ends = new Date(at.getTime() + 7 * DAY_MS);
    // the column's format check: ten characters of the code alphabet, one per digit
    const suffix = [...String(seeded).padStart(10, '0')]
      .map((digit) => 'ABCDEFGHJK'[Number(digit)])
      .join('');
    await prisma.$executeRaw`
      INSERT INTO "User" ("id", "email", "tier", "trialStatus", "trialEndDate", "updatedAt")
      VALUES (${id}, ${`${id}@example.com`}, 'PRO', 'ACTIVE', ${ends}, now())`;
    await prisma.$executeRaw`
      INSERT INTO "SampleCode"
        ("id", "code", "sequenceLabel", "batchId", "holderType", "holderUserId", "status",
         "trialDays", "expiresAt", "redeemedByUserId", "redeemedAt", "redeemerFpHash",
         "redeemerOsFamily", "redeemerIpHash", "redeemerDeviceHash", "updatedAt")
      VALUES (${`c-${id}`}, ${`FREE-${run.toUpperCase()}-${suffix}`}, ${`L-${id}`}, ${`b-${run}`}, 'ADMIN', 'admin',
        'REDEEMED', 7, ${new Date(Date.now() + DAY_MS)}, ${id}, ${at}, ${`fp-${run}`}, 'windows',
        ${`ip-${run}`}, ${device}, now())`;
    await prisma.$executeRaw`
      INSERT INTO "TrialGrant" ("id", "userId", "path", "startedAt", "endsAt", "updatedAt")
      VALUES (${`g-${id}`}, ${id}, 'sample_code', ${at}, ${ends}, now())`;
    return id;
  }

  const findings = () =>
    prisma.fraudAlert.findMany({
      where: { pattern: 'SAMPLE_CODE_CLUSTER' },
      orderBy: { createdAt: 'asc' },
    });

  it('writes nothing while the mode is off', async () => {
    await redeemer(10);
    await redeemer(8);

    await expect(worker.run()).resolves.toMatchObject({ mode: 'off' });

    expect(await findings()).toEqual([]);
  });

  it('records a cluster once, against the real columns and enums', async () => {
    await setMode('shadow');
    const first = await redeemer(10);
    const second = await redeemer(8);

    await expect(worker.run()).resolves.toMatchObject({ recorded: 1 });
    await expect(worker.run()).resolves.toMatchObject({ recorded: 0 });

    const [alert, ...rest] = await findings();
    expect(rest).toEqual([]);
    expect(alert).toMatchObject({
      userId: second,
      severity: 'MEDIUM',
      status: 'PENDING',
      additionalData: expect.objectContaining({
        memberIds: [first, second],
        exemptReasons: [],
      }),
    });
  });

  it('finds a reseller, a payment and a subscription', async () => {
    await setMode('shadow');
    const first = await redeemer(10);
    const second = await redeemer(8);
    await prisma.$executeRaw`
      INSERT INTO "ResellerProfile"
        ("id", "userId", "partnerHandle", "fullLegalName", "country", "primaryChannelUrl",
         "primaryPlatform", "contactEmail", "messagingChannel", "messagingHandle", "utmUrl",
         "payoutMethod", "status", "createdBy", "updatedAt")
      VALUES (${`x-${first}`}, ${first}, ${`T${run.slice(0, 6).toUpperCase()}${seeded}`}, 'Test',
        'TH', 'https://example.com/c', 'TIKTOK', 'test@example.com', 'LINE', 'handle',
        'https://example.com/?u=1', 'WISE', 'ACTIVE', 'seed', now())`;
    await prisma.$executeRaw`
      INSERT INTO "Subscription" ("id", "userId", "amountUsd", "status", "updatedAt")
      VALUES (${`s-${second}`}, ${second}, 29, 'CANCELED', now())`;
    await prisma.$executeRaw`
      INSERT INTO "Payment"
        ("id", "userId", "provider", "providerPaymentId", "providerStatus", "amount", "amountUSD",
         "currency", "status", "updatedAt")
      VALUES (${`p-${second}`}, ${second}, 'DLOCAL', ${`pp-${second}`}, 'PAID', 1, 1, 'USD',
        'COMPLETED', now())`;

    await worker.run();

    const [alert] = await findings();
    expect(
      (alert!.additionalData as { exemptReasons: string[] }).exemptReasons
    ).toEqual(['paying account', 'reseller account']);
  });

  /** Three running samples that the stricter rule joins, oldest first. */
  async function farm(): Promise<[string, string, string]> {
    const device = `dev-${run}-${seeded}`;
    return [
      await redeemer(3, device),
      await redeemer(2, device),
      await redeemer(1, device),
    ];
  }

  const accounts = (ids: string[]) =>
    prisma.user.findMany({
      where: { id: { in: ids } },
      select: { tier: true, trialStatus: true, accountStatus: true },
      orderBy: { createdAt: 'asc' },
    });
  const FREE_AND_SUSPENDED = {
    tier: 'FREE',
    trialStatus: 'EXPIRED',
    accountStatus: 'BANNED',
  };
  const UNTOUCHED = {
    tier: 'PRO',
    trialStatus: 'ACTIVE',
    accountStatus: 'ACTIVE',
  };

  it('ends and suspends through the real tables, once', async () => {
    await setMode('enforce');
    const ids = await farm();

    await expect(worker.run()).resolves.toMatchObject({ ended: 2, banned: 2 });

    expect(await accounts(ids)).toEqual([
      UNTOUCHED,
      FREE_AND_SUSPENDED,
      FREE_AND_SUSPENDED,
    ]);
    const grants = await prisma.$queryRaw<{ excluded: string | null }[]>`
      SELECT "excluded" FROM "TrialGrant" ORDER BY "startedAt"`;
    expect(grants.map((g) => g.excluded)).toEqual([
      null,
      'duplicate',
      'duplicate',
    ]);
    expect(
      await prisma.notification.count({ where: { userId: { in: ids } } })
    ).toBe(2);
    const cases = await prisma.userBanCase.findMany({
      where: { userId: { in: ids } },
      select: { trigger: true, ruleIds: true, bannedBy: true },
    });
    expect(cases).toEqual(
      Array(2).fill({
        trigger: 'AUTO_CRITICAL',
        ruleIds: ['UB-TRIAL-003'],
        bannedBy: null,
      })
    );
    expect(
      await prisma.outboxEvent.count({
        where: { aggregateId: { in: ids }, eventType: 'USER_BANNED' },
      })
    ).toBe(2);
    const [alert] = await findings();
    expect(
      (alert!.additionalData as { automatic: unknown[] }).automatic
    ).toHaveLength(4);

    await expect(worker.run()).resolves.toMatchObject({ ended: 0, banned: 0 });
  });

  it('leaves an account an Admin has restored, and a slip in review', async () => {
    await setMode('enforce');
    const [, second, third] = await farm();
    await prisma.$executeRaw`
      INSERT INTO "ResellerAuditLog"
        ("id", "actorId", "actorRole", "action", "entityType", "entityId")
      VALUES (${`l-${second}`}, 'admin', 'ADMIN', 'SAMPLE_TRIAL_RESTORED', 'User', ${second})`;
    await prisma.$executeRaw`
      INSERT INTO "TransferOrder"
        ("id", "reference", "userId", "planType", "priceUsd", "amountThb", "fxRate", "fxAsOf",
         "expiresAt", "status", "payeeNameShown", "updatedAt")
      VALUES (${`o-${third}`}, ${`REF-${third}`}, ${third}, 'YEARLY', 1, 1, 1, now(), now(),
        'PENDING_REVIEW', 'Test', now())`;

    await expect(worker.run()).resolves.toMatchObject({ ended: 0, banned: 0 });
    await prisma.$executeRaw`DELETE FROM "TransferOrder"`;
    await expect(worker.run()).resolves.toMatchObject({ ended: 1, banned: 1 });

    expect(await accounts([second, third])).toEqual([
      UNTOUCHED,
      FREE_AND_SUSPENDED,
    ]);
  });

  it('acts with exactly the listed grants, and not without one of them', async () => {
    await setMode('enforce');
    const ids = await farm();
    const role = `trial_job_${run}`;
    await prisma.$executeRawUnsafe(
      `CREATE ROLE "${role}" LOGIN PASSWORD 'scratch-${run}'`
    );
    const granted = async (verb: 'GRANT' | 'REVOKE', only?: string) => {
      for (const { table, privileges, anyColumn } of REQUIRED_GRANTS) {
        for (const privilege of privileges) {
          if (only && only !== `${privilege} ${table}`) continue;
          // a row lock needs the privilege on one column only
          const what = anyColumn ? `${privilege} ("status")` : privilege;
          await prisma.$executeRawUnsafe(
            `${verb} ${what} ON TABLE "${table}" ${verb === 'GRANT' ? 'TO' : 'FROM'} "${role}"`
          );
        }
      }
    };
    const url = new globalThis.URL(URL);
    url.username = role;
    url.password = `scratch-${run}`;
    const limited = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url.toString() }),
    });
    const error = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    try {
      await granted('GRANT');
      await granted('REVOKE', 'UPDATE TrialGrant');

      await expect(workerFor(limited).run()).resolves.toMatchObject({
        ended: 0,
        banned: 0,
      });
      expect(await accounts(ids)).toEqual([UNTOUCHED, UNTOUCHED, UNTOUCHED]);
      expect(JSON.stringify(error.mock.calls)).toContain(
        'the database role lacks UPDATE on TrialGrant'
      );

      await granted('GRANT', 'UPDATE TrialGrant');
      await expect(workerFor(limited).run()).resolves.toMatchObject({
        ended: 2,
        banned: 2,
      });
    } finally {
      error.mockRestore();
      await limited.$disconnect();
      await prisma.$executeRawUnsafe(`DROP OWNED BY "${role}"`);
      await prisma.$executeRawUnsafe(`DROP ROLE "${role}"`);
    }
  });
});
