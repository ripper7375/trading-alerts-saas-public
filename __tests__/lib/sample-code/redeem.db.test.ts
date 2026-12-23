/**
 * @jest-environment node
 */

/**
 * `redeemSampleCode` against a real PostgreSQL: the serialisation the mocked
 * test cannot show (free samples Milestone 2, blueprint §16).
 *
 *  - one user redeeming two codes at once: one wins, the other code stays ACTIVE;
 *  - two users redeeming one code at once: one wins;
 *  - a sample against the LINE no-card trial at once: exactly one trial;
 *  - two accounts on one device, and a burst from one address, respect the limits;
 *  - a refusal inside the transaction leaves the code ACTIVE and writes nothing;
 *  - the same mailbox is refused after the first account was deleted.
 *
 * Skipped unless SAMPLE_CODE_TEST_DATABASE_URL points at a THROWAWAY database on
 * this machine with every migration applied (`prisma migrate deploy`). Any other
 * host is refused: this test writes.
 */

const TEST_URL = process.env['SAMPLE_CODE_TEST_DATABASE_URL'];
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

if (TEST_URL) {
  if (!LOOPBACK.includes(new URL(TEST_URL).hostname)) {
    throw new Error('SAMPLE_CODE_TEST_DATABASE_URL must be a loopback address');
  }
  process.env['DATABASE_URL'] = TEST_URL;
}

const mockLimits = { device: 1, alert: 3, block: 10 };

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
jest.mock('@/lib/sample-code/config', () => ({
  getSampleCodeSettings: async () => ({
    effectiveEnabled: true,
    settings: {
      maxRedemptionsPerDevice: { value: mockLimits.device },
      ipAlertThreshold24h: { value: mockLimits.alert },
      ipBlockThreshold24h: { value: mockLimits.block },
    },
  }),
}));
// Redis is not under test; the throttle has its own tests.
jest.mock('@/lib/reseller/redeem-throttle', () => {
  const actual = jest.requireActual('@/lib/reseller/redeem-throttle');
  return {
    RedeemThrottleUnavailableError: actual.RedeemThrottleUnavailableError,
    ipThrottleKey: actual.ipThrottleKey,
    reserveRedeemAttempt: async () => ({
      blocked: false,
      reservation: { keys: [] },
    }),
    releaseRedeemAttempt: async () => undefined,
    recordRedeemFailure: async () => undefined,
  };
});

import { randomBytes } from 'crypto';
import { Client } from 'pg';

import { generateSampleCode } from '@/lib/sample-code/code-generator';

const describeDb = TEST_URL ? describe : describe.skip;

describeDb('free sample redemption on PostgreSQL', () => {
  jest.setTimeout(60_000);

  const run = randomBytes(4).toString('hex');
  const DAY = 86_400_000;
  let seq = 0;

  let db: typeof import('@/lib/db/prisma');
  let sample: typeof import('@/lib/sample-code/redeem');
  let line: typeof import('@/lib/trial/start-no-card-trial');
  let review: typeof import('@/lib/transfer/review');

  beforeAll(async () => {
    process.env['TRIAL_IDENTITY_HMAC_KEY'] = 'k'.repeat(32);
    db = await import('@/lib/db/prisma');
    sample = await import('@/lib/sample-code/redeem');
    line = await import('@/lib/trial/start-no-card-trial');
    review = await import('@/lib/transfer/review');
  });

  afterAll(async () => {
    await db?.prisma.$disconnect();
    delete process.env['TRIAL_IDENTITY_HMAC_KEY'];
  });

  beforeEach(() => {
    Object.assign(mockLimits, { device: 1, alert: 3, block: 10 });
  });

  async function newUser(over: Record<string, unknown> = {}): Promise<string> {
    seq += 1;
    const user = await db.prisma.user.create({
      data: {
        email: `s${run}${seq}@example.test`,
        emailVerified: new Date(),
        ...over,
      },
      select: { id: true },
    });
    return user.id;
  }

  async function newCode(): Promise<string> {
    seq += 1;
    const code = generateSampleCode({ type: 'ADMIN' });
    const expiresAt = new Date(Date.now() + 30 * DAY);
    await db.prisma.sampleCodeBatch.create({
      data: {
        batchNumber: `FS-${run}-${seq}`,
        holderType: 'ADMIN',
        holderUserId: `admin-${run}`,
        codeCount: 1,
        trialDays: 7,
        expiresAt,
        createdBy: `admin-${run}`,
        codes: {
          create: {
            code,
            sequenceLabel: `FS-${run}-${seq}-001`,
            holderType: 'ADMIN',
            holderUserId: `admin-${run}`,
            trialDays: 7,
            expiresAt,
          },
        },
      },
    });
    return code;
  }

  const redeem = (userId: string, rawCode: string, extra = {}) =>
    sample.redeemSampleCode({
      userId,
      rawCode,
      ip: null,
      country: 'TH',
      deviceId: randomBytes(16).toString('hex'),
      ...extra,
    });

  const statusOf = async (code: string): Promise<string | undefined> =>
    (
      await db.prisma.sampleCode.findUnique({
        where: { code },
        select: { status: true },
      })
    )?.status;

  const trialsOf = (userId: string): Promise<number> =>
    db.prisma.trialGrant.count({ where: { userId } });

  it('grants the trial on real SQL, with no Subscription row', async () => {
    const userId = await newUser();
    const code = await newCode();
    const result = await redeem(userId, code);
    expect(result).toMatchObject({ ok: true, kind: 'FREE_SAMPLE' });

    const user = await db.prisma.user.findUnique({
      where: { id: userId },
      select: { tier: true, trialStatus: true, trialEndDate: true },
    });
    const grant = await db.prisma.trialGrant.findUnique({
      where: { userId },
    });
    expect(user).toMatchObject({ tier: 'PRO', trialStatus: 'ACTIVE' });
    expect(grant?.path).toBe('sample_code');
    expect(grant?.endsAt).toEqual(user?.trialEndDate);
    expect(await db.prisma.subscription.count({ where: { userId } })).toBe(0);
    expect(await statusOf(code)).toBe('REDEEMED');
    expect(
      await db.prisma.outboxEvent.count({
        where: { aggregateId: userId, eventType: 'SAMPLE_TRIAL_STARTED' },
      })
    ).toBe(1);
  });

  it('one user redeeming two codes at once: one wins, the other stays ACTIVE', async () => {
    const userId = await newUser();
    const codes = [await newCode(), await newCode()];
    const results = await Promise.all(codes.map((c) => redeem(userId, c)));

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({
      code: 'FREE_TRIAL_ALREADY_USED',
    });
    const statuses = await Promise.all(codes.map(statusOf));
    expect(statuses.sort()).toEqual(['ACTIVE', 'REDEEMED']);
    expect(await trialsOf(userId)).toBe(1);
  });

  it('two users redeeming one code at once: exactly one wins', async () => {
    const users = [await newUser(), await newUser()];
    const code = await newCode();
    const results = await Promise.all(users.map((u) => redeem(u, code)));

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({
      code: 'CODE_ALREADY_REDEEMED',
    });
    expect((await trialsOf(users[0]!)) + (await trialsOf(users[1]!))).toBe(1);
  });

  it('a sample against the LINE trial at once: exactly one trial', async () => {
    for (let round = 0; round < 5; round += 1) {
      const userId = await newUser();
      const code = await newCode();
      const [bySample, byLine] = await Promise.all([
        redeem(userId, code),
        line.startNoCardTrial({
          userId,
          subjectHash: `line-${run}-${round}`,
          country: 'TH',
        }),
      ]);

      expect([bySample.ok, byLine.ok].filter(Boolean)).toHaveLength(1);
      expect(await trialsOf(userId)).toBe(1);
      expect(await statusOf(code)).toBe(bySample.ok ? 'REDEEMED' : 'ACTIVE');
    }
  });

  it('waits for a change in progress on the account, and judges what it committed', async () => {
    const userId = await newUser();
    const code = await newCode();
    const other = new Client({ connectionString: TEST_URL });
    await other.connect();
    try {
      await other.query('BEGIN');
      await other.query(
        'UPDATE "User" SET "hasUsedFreeTrial" = true WHERE "id" = $1',
        [userId]
      );
      const pending = redeem(userId, code);
      await new Promise((resolve) => setTimeout(resolve, 500));
      await other.query('COMMIT');

      // Without the row lock the guards would read the old flag and the answer
      // would come from the last-resort check on the flip instead.
      await expect(pending).resolves.toMatchObject({
        code: 'FREE_TRIAL_ALREADY_USED',
      });
      expect(await statusOf(code)).toBe('ACTIVE');
    } finally {
      await other.end();
    }
  });

  it('a transfer approval waits for a sample being redeemed, and keeps its days', async () => {
    const userId = await newUser();
    seq += 1;
    const order = await db.prisma.transferOrder.create({
      data: {
        reference: `T-${run}-${seq}`,
        userId,
        planType: 'FOUR_MONTH',
        priceUsd: 99,
        amountThb: 3500,
        fxRate: 35,
        fxAsOf: new Date(),
        expiresAt: new Date(Date.now() + DAY),
        status: 'PENDING_REVIEW',
        payeeNameShown: 'Test Payee',
        submittedAt: new Date(),
      },
      select: { id: true },
    });
    const sampleEnd = new Date(Date.now() + 7 * DAY);
    // A redemption in progress: the User row is locked, the trial not yet committed.
    const redeeming = new Client({ connectionString: TEST_URL });
    await redeeming.connect();
    try {
      await redeeming.query('BEGIN');
      await redeeming.query(
        'SELECT "id" FROM "User" WHERE "id" = $1 FOR UPDATE',
        [userId]
      );
      await redeeming.query(
        `INSERT INTO "TrialGrant" ("id","userId","path","startedAt","endsAt","updatedAt")
         VALUES ($1,$2,'sample_code',$3,$4,$3)`,
        [
          `tg-${run}-${seq}`,
          userId,
          // ISO text: the columns hold UTC, a Date would be written in local time.
          new Date().toISOString(),
          sampleEnd.toISOString(),
        ]
      );
      const approval = review.approveTransfer({
        orderId: order.id,
        adminId: `admin-${run}`,
        bankReference: `BR-${run}-${seq}`,
        amountReceivedThb: 3500,
        transferredAt: new Date(),
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
      await redeeming.query('COMMIT');

      // Without the lock the approval reads no trial and starts the plan today.
      const result = await approval;
      expect(result).toMatchObject({ ok: true, bonusMonths: 0 });
      expect(result.ok && result.carriedDays).toBe(7);
    } finally {
      await redeeming.end();
    }
  });

  it('two accounts on one device at once: one sample', async () => {
    const users = [await newUser(), await newUser()];
    const codes = [await newCode(), await newCode()];
    const deviceId = randomBytes(16).toString('hex');
    const results = await Promise.all(
      users.map((u, i) => redeem(u, codes[i]!, { deviceId }))
    );

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({
      code: 'SAMPLE_LIMIT_REACHED',
    });
  });

  it('a burst from one address stops at the block threshold and alerts from the alert threshold', async () => {
    Object.assign(mockLimits, { alert: 2, block: 3 });
    const ip = `198.51.100.${1 + (parseInt(run.slice(0, 2), 16) % 250)}`;
    const users: string[] = [];
    const codes: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      users.push(await newUser());
      codes.push(await newCode());
    }
    const results = await Promise.all(
      users.map((u, i) => redeem(u, codes[i]!, { ip }))
    );

    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(
      await db.prisma.fraudAlert.count({
        where: {
          userId: { in: users },
          pattern: sample.SAMPLE_FRAUD_PATTERN,
        },
      })
    ).toBe(2);
  });

  it('a refusal leaves the code ACTIVE and writes nothing', async () => {
    const userId = await newUser();
    await db.prisma.subscription.create({
      data: {
        userId,
        status: 'CANCELED',
        planType: 'MONTHLY',
        amountUsd: 0,
        expiresAt: new Date(Date.now() - DAY),
      },
    });
    const code = await newCode();

    await expect(redeem(userId, code)).resolves.toMatchObject({
      code: 'ACCOUNT_NOT_ELIGIBLE',
    });
    expect(await statusOf(code)).toBe('ACTIVE');
    expect(await trialsOf(userId)).toBe(0);
    expect(
      await db.prisma.outboxEvent.count({ where: { aggregateId: userId } })
    ).toBe(0);
  });

  it('the same mailbox is refused after the first account was deleted', async () => {
    const first = await newUser({ email: `same.box${run}@gmail.com` });
    await expect(redeem(first, await newCode())).resolves.toMatchObject({
      ok: true,
    });
    await db.prisma.user.update({
      where: { id: first },
      data: { isActive: false, deletedAt: new Date() },
    });
    // another address of the same Gmail mailbox
    const second = await newUser({ email: `samebox${run}+again@gmail.com` });
    const code = await newCode();

    await expect(redeem(second, code)).resolves.toMatchObject({
      code: 'FREE_TRIAL_ALREADY_USED',
    });
    expect(await statusOf(code)).toBe('ACTIVE');
  });

  it('the one-sample-per-account index answers as a used trial', async () => {
    const userId = await newUser();
    await expect(redeem(userId, await newCode())).resolves.toMatchObject({
      ok: true,
    });
    // Wipe every trace except the redeemed code: only the index is left.
    await db.prisma.trialGrant.deleteMany({ where: { userId } });
    await db.prisma.verifiedIdentity.deleteMany({ where: { userId } });
    await db.prisma.user.update({
      where: { id: userId },
      data: { tier: 'FREE', trialStatus: 'EXPIRED', hasUsedFreeTrial: false },
    });
    const code = await newCode();

    await expect(redeem(userId, code)).resolves.toMatchObject({
      code: 'FREE_TRIAL_ALREADY_USED',
    });
    expect(await statusOf(code)).toBe('ACTIVE');
  });
});
