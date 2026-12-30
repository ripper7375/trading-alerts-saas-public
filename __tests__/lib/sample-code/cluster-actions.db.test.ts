/**
 * @jest-environment node
 */

/**
 * Ending and restoring a sample against a real PostgreSQL: the queries as the database runs them,
 * and two presses at the same moment, which the in-memory fake cannot show (order T2b).
 *
 * Skipped unless SAMPLE_CODE_TEST_DATABASE_URL points at a THROWAWAY database on this machine
 * with every migration applied (`prisma migrate deploy`). Any other host is refused: this test
 * writes.
 */

const TEST_URL = process.env['SAMPLE_CODE_TEST_DATABASE_URL'];
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

if (TEST_URL) {
  if (!LOOPBACK.includes(new URL(TEST_URL).hostname)) {
    throw new Error('SAMPLE_CODE_TEST_DATABASE_URL must be a loopback address');
  }
  process.env['DATABASE_URL'] = TEST_URL;
}

jest.mock('server-only', () => ({}));
// the app always asks for TLS; a throwaway loopback server has none
jest.mock('@/lib/db/postgres-tls', () => ({
  __esModule: true,
  buildPostgresSslOptions: () => false,
}));
jest.mock('@vercel/functions', () => ({
  __esModule: true,
  attachDatabasePool: jest.fn(),
}));
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: jest.fn(),
}));

import { randomBytes } from 'crypto';

import { generateSampleCode } from '@/lib/sample-code/code-generator';

const describeDb = TEST_URL ? describe : describe.skip;

describeDb('ending and restoring a sample on PostgreSQL', () => {
  jest.setTimeout(60_000);

  const run = randomBytes(4).toString('hex');
  const DAY = 86_400_000;
  const endsAt = new Date(Date.now() + 5 * DAY);
  let seq = 0;

  let db: typeof import('@/lib/db/prisma');
  let actions: typeof import('@/lib/sample-code/cluster-actions');

  beforeAll(async () => {
    db = await import('@/lib/db/prisma');
    actions = await import('@/lib/sample-code/cluster-actions');
  });

  afterAll(async () => {
    await db?.prisma.$disconnect();
  });

  /** An account in the middle of its sample. */
  async function newSampler(): Promise<string> {
    seq += 1;
    const user = await db.prisma.user.create({
      data: {
        email: `t${run}${seq}@example.test`,
        emailVerified: new Date(),
        tier: 'PRO',
        trialStatus: 'ACTIVE',
        trialStartDate: new Date(),
        trialEndDate: endsAt,
        hasUsedFreeTrial: true,
      },
      select: { id: true },
    });
    await db.prisma.trialGrant.create({
      data: {
        userId: user.id,
        path: 'sample_code',
        startedAt: new Date(),
        endsAt,
      },
    });
    return user.id;
  }

  async function newCluster() {
    const memberIds = [await newSampler(), await newSampler()];
    await db.prisma.sampleCodeBatch.create({
      data: {
        batchNumber: `FS-${run}-${seq}`,
        holderType: 'ADMIN',
        holderUserId: `admin-${run}`,
        codeCount: 2,
        trialDays: 7,
        expiresAt: endsAt,
        createdBy: `admin-${run}`,
        codes: {
          create: memberIds.map((userId, index) => ({
            code: generateSampleCode({ type: 'ADMIN' }),
            sequenceLabel: `FS-${run}-${seq}-00${index + 1}`,
            holderType: 'ADMIN',
            holderUserId: `admin-${run}`,
            trialDays: 7,
            expiresAt: endsAt,
            status: 'REDEEMED',
            redeemedByUserId: userId,
            redeemedAt: new Date(Date.now() - (2 - index) * DAY),
          })),
        },
      },
    });
    const alert = await db.prisma.fraudAlert.create({
      data: {
        userId: memberIds[1] as string,
        pattern: 'SAMPLE_CODE_CLUSTER',
        severity: 'MEDIUM',
        description: 'test',
        additionalData: { memberIds, exemptReasons: [] },
      },
      select: { id: true },
    });
    const input = {
      alertId: alert.id,
      userId: memberIds[1] as string,
      reason: 'second free period',
      adminId: `admin-${run}`,
      ipAddress: null,
    };
    return { memberIds, input };
  }

  const stored = (userId: string) =>
    Promise.all([
      db.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { tier: true, trialStatus: true, trialEndDate: true },
      }),
      db.prisma.trialGrant.findUniqueOrThrow({
        where: { userId },
        select: { excluded: true, endsAt: true },
      }),
      db.prisma.notification.count({ where: { userId } }),
      db.prisma.resellerAuditLog.count({ where: { entityId: userId } }),
    ]);

  it('lets one of two presses at once end it, and restores it once', async () => {
    const { memberIds, input } = await newCluster();

    const presses = await Promise.allSettled([
      actions.endMemberSample(input),
      actions.endMemberSample(input),
    ]);

    expect(presses.map((p) => p.status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(presses.find((p) => p.status === 'rejected')).toMatchObject({
      reason: { code: 'SAMPLE_NOT_RUNNING' },
    });
    expect(await stored(input.userId)).toEqual([
      { tier: 'FREE', trialStatus: 'EXPIRED', trialEndDate: endsAt },
      { excluded: 'duplicate', endsAt },
      1,
      1,
    ]);

    const view = await actions.readSampleCluster(input.alertId);
    expect(view.members.map((m) => [m.userId, m.state])).toEqual([
      [memberIds[0], 'RUNNING'],
      [memberIds[1], 'ENDED'],
    ]);
    expect(view.members[1]).toMatchObject({ canRestore: true });

    await actions.restoreMemberSample(input);
    await expect(actions.restoreMemberSample(input)).rejects.toMatchObject({
      code: 'NOT_ENDED_HERE',
    });

    expect(await stored(input.userId)).toEqual([
      { tier: 'PRO', trialStatus: 'ACTIVE', trialEndDate: endsAt },
      { excluded: null, endsAt },
      2,
      2,
    ]);
  });

  it('ends nothing once another member pays', async () => {
    const { memberIds, input } = await newCluster();
    await db.prisma.subscription.create({
      data: {
        userId: memberIds[0] as string,
        status: 'ACTIVE',
        amountUsd: 10,
      },
    });

    await expect(actions.endMemberSample(input)).rejects.toMatchObject({
      code: 'CLUSTER_EXEMPT',
    });
    expect((await stored(input.userId))[0].tier).toBe('PRO');
  });
});
