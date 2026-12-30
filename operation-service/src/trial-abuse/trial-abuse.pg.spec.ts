/**
 * Order T2a against a REAL PostgreSQL: what the in-memory fake of `trial-abuse.worker.spec.ts`
 * cannot show. The narrow read models match the real columns and enums, the raw statement runs, and
 * an alert is written with nothing but what the model declares.
 *
 * SKIPPED unless both are set, as `user-ban.pg.spec.ts`:
 *   CYCLE_PG_URL         postgres URL on localhost / 127.0.0.1, as a superuser; the database holds
 *                        the monolith's tables
 *   CYCLE_PG_ALLOW_WIPE  "yes" (it empties the sample, trial and alert tables)
 *
 * Run: npx jest src/trial-abuse/trial-abuse.pg.spec.ts --runInBand
 */

import { randomBytes } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

import type { PrismaService } from '../prisma/prisma.service';
import { ResellerProfileStore } from '../user-ban/reseller-profile.store';
import { UserBanConfigService } from '../user-ban/user-ban-config.service';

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
  let seeded = 0;

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: URL }),
    });
    await prisma.$connect();
    const db = prisma as unknown as PrismaService;
    worker = new TrialAbuseWorker(
      db,
      new UserBanConfigService(db),
      new ResellerProfileStore()
    );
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
    await prisma.$executeRaw`DELETE FROM "FraudAlert"`;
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
  async function redeemer(daysAgo: number): Promise<string> {
    seeded += 1;
    const id = `tr-${run}-${seeded}`;
    const at = new Date(Date.now() - daysAgo * DAY_MS);
    await prisma.$executeRaw`
      INSERT INTO "User" ("id", "email", "updatedAt")
      VALUES (${id}, ${`${id}@example.com`}, now())`;
    await prisma.$executeRaw`
      INSERT INTO "SampleCode"
        ("id", "code", "sequenceLabel", "batchId", "holderType", "holderUserId", "status",
         "trialDays", "expiresAt", "redeemedByUserId", "redeemedAt", "redeemerFpHash",
         "redeemerOsFamily", "redeemerIpHash", "updatedAt")
      VALUES (${`c-${id}`}, ${`FREE-${id}`}, ${`L-${id}`}, ${`b-${run}`}, 'ADMIN', 'admin',
        'REDEEMED', 7, ${new Date(Date.now() + DAY_MS)}, ${id}, ${at}, ${`fp-${run}`}, 'windows',
        ${`ip-${run}`}, now())`;
    await prisma.$executeRaw`
      INSERT INTO "TrialGrant" ("id", "userId", "path", "startedAt", "endsAt", "updatedAt")
      VALUES (${`g-${id}`}, ${id}, 'sample_code', ${at},
        ${new Date(at.getTime() + 7 * DAY_MS)}, now())`;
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
});
