/**
 * @jest-environment node
 */

/**
 * `redeemResellerCode` against a REAL PostgreSQL (Reseller Milestone 2): the
 * serialisation the unit test cannot show.
 *
 *  - two codes redeemed AT THE SAME TIME by one user stack cleanly (+30 then +60
 *    days), because the transaction takes `SELECT ... FOR UPDATE` on the User row;
 *  - one code raced by two users has exactly one winner;
 *  - the 365-day cap refuses with the first moment the code fits, and leaves the
 *    code ACTIVE;
 *  - the guard trigger on `ResellerCode` lets the claim, the `subscriptionId`
 *    stamp and the sealed `redeemedAt`/`redeemedByUserId` through;
 *  - a creator cannot redeem their own code.
 *
 * It runs the real service code with the real Prisma client (a plain, non-TLS
 * pool, because `lib/db/prisma` forces TLS); the config reader and the Redis
 * throttle are stubbed (the throttle has its own unit test).
 *
 * SKIPPED unless BOTH are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows (every id and email carries a random run id)
 *
 * Scratch database: the non-Reseller tables from
 * `prisma migrate diff --from-empty --to-schema prisma/non-market-data/schema.prisma --script`
 * (without the Reseller blocks), then
 * every migration that names a Reseller table, in order (later milestones add columns):
 * `grep -rl '"Reseller' prisma/migrations --include=migration.sql | sort`.
 * Run: CYCLE_PG_URL=postgres://postgres@127.0.0.1:55433/rs CYCLE_PG_ALLOW_WIPE=yes \
 *   npx jest --testMatch '**\/__tests__/lib/reseller/redeem.pg.spec.ts' --coverage=false
 */

import { randomBytes, randomInt } from 'crypto';
import { Client } from 'pg';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const suite = enabled ? describe : describe.skip;

jest.mock('server-only', () => ({}));
const mockClaiming = { value: false };
jest.mock('@/lib/reseller/config', () => ({
  isResellerClaimEnabled: async () => mockClaiming.value,
  getResellerSettings: async () => ({
    effectiveEnabled: true,
    settings: {
      claimEnabled: mockClaiming,
      buyerMaxWaitingClaims: { value: 3 },
      codeDurationDays: { value: 30 },
      remittanceSlaHours: { value: 48 },
    },
  }),
}));
jest.mock('@/lib/reseller/redeem-throttle', () => ({
  RedeemThrottleUnavailableError: class extends Error {},
  reserveRedeemAttempt: async () => ({
    blocked: false,
    reservation: { keys: [] },
  }),
  releaseRedeemAttempt: async () => undefined,
  recordRedeemFailure: async () => undefined,
}));
jest.mock('@/lib/db/prisma', () => {
  // A plain pool: the app's own pool forces TLS, the scratch server has none.
  const { PrismaClient } = require('.prisma/non-market-client');
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { Pool } = require('pg');
  return {
    prisma: new PrismaClient({
      adapter: new PrismaPg(
        new Pool({ connectionString: process.env['CYCLE_PG_URL'], max: 10 })
      ),
    }),
  };
});

import { prisma } from '@/lib/db/prisma';
import { activateClaimedCode } from '@/lib/reseller/activation';
import { decideAppeal } from '@/lib/reseller/case-admin-ops';
import { createCodeReport } from '@/lib/reseller/code-reports';
import { redeemReplacementCode } from '@/lib/reseller/replacement-redeem';
import { redeemResellerCode } from '@/lib/reseller/redeem';

const RUN = randomBytes(4).toString('hex');
const DAY = 86_400_000;
const NOW = new Date('2026-12-16T00:00:00.000Z');
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

let db: Client;
let seq = 0;
const uid = (kind: string): string => `${RUN}-${kind}-${++seq}`;

type Row = Record<string, unknown>;

const param = (v: unknown): unknown =>
  v !== null && typeof v === 'object' && !(v instanceof Date)
    ? JSON.stringify(v)
    : v;

async function insert(table: string, row: Row): Promise<Row> {
  const keys = Object.keys(row);
  const sql = `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys
    .map((_, i) => `$${i + 1}`)
    .join(', ')}) RETURNING *`;
  return (
    await db.query(
      sql,
      keys.map((k) => param(row[k]))
    )
  ).rows[0] as Row;
}

async function update(table: string, id: string, set: Row): Promise<void> {
  const keys = Object.keys(set);
  await db.query(
    `UPDATE "${table}" SET ${keys.map((k, i) => `"${k}" = $${i + 1}`).join(', ')} WHERE "id" = $${keys.length + 1}`,
    [...keys.map((k) => param(set[k])), id]
  );
}

interface Ground {
  creatorUserId: string;
  resellerId: string;
  contractId: string;
  batchId: string;
  settlementId: string;
  handle: string;
}

async function newUser(): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `${uid('u')}@example.test` },
    select: { id: true },
  });
  return user.id;
}

/** A reseller with a funded (CONFIRMED) settlement: the ground ACTIVE codes stand on. */
async function seedGround(): Promise<Ground> {
  const creatorUserId = await newUser();
  const handle = `P${RUN}${++seq}`.toUpperCase().slice(0, 12);
  const p = await insert('ResellerProfile', {
    id: uid('prof'),
    userId: creatorUserId,
    partnerHandle: handle,
    fullLegalName: 'Test Creator',
    country: 'TH',
    primaryChannelUrl: 'https://example.test/c',
    primaryPlatform: 'TIKTOK',
    contactEmail: 'creator@example.test',
    messagingChannel: 'LINE',
    messagingHandle: '@creator',
    utmUrl: 'https://davintrade.com/?utm_source=t',
    payoutMethod: 'SKRILL',
    createdBy: 'admin-1',
    updatedAt: NOW,
  });
  const c = await insert('ResellerContract', {
    id: uid('ctr'),
    contractNumber: uid('DT-RSL'),
    resellerId: p['id'],
    startDate: new Date('2027-01-01T00:00:00.000Z'),
    endDate: new Date('2027-12-31T00:00:00.000Z'),
    pricingMode: 'CONTRACT_LOCKED',
    wholesalePriceUsd: '8.00',
    retailPriceUsd: '20.00',
    codeDurationDays: 30,
    initialBatchSize: 10,
    maxUnpaidCodes: 10,
    pendingCodeTtlDays: 90,
    remittanceSlaHours: 48,
    viewBonusRatePer1kUsd: '1.50',
    viewBonusCapUsd: '30.00',
    viewBonusWindowDays: 30,
    minGeoSharePct: '50.01',
    allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    bonusGeoMode: 'VIEWS_AND_GEO',
    bonusGeoPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    bonusPayoutTerms: 'PER_CLAIM_7BD',
    bonusEvidenceMode: 'IMAGE_SCREENSHOT',
    bonusMinPayoutUsd: '0.00',
    eligibleCountries: ['TH', 'MY'],
    governingJurisdiction: 'Test Jurisdiction',
    localCourtVenue: 'Test Venue',
    agreementTemplateVersion: 'v3.1',
    agreementLanguage: 'EN',
    scheduleASha256: 'a'.repeat(64),
    createdBy: 'admin-1',
    updatedAt: NOW,
  });
  const b = await insert('ResellerCodeBatch', {
    id: uid('batch'),
    resellerId: p['id'],
    contractId: c['id'],
    batchLabel: 'BATCH-01',
    codeCount: 5,
    issuedBy: 'admin-1',
  });
  const s = await insert('ResellerSettlement', {
    id: uid('stl'),
    reference: `RS${uid('r')}`,
    resellerId: p['id'],
    contractId: c['id'],
    paymentMethod: 'SKRILL',
    codeCount: 5,
    unitWholesalePriceUsd: '8.00',
    totalAmountUsd: '40.00',
    currency: 'USD',
    priceSource: 'CONTRACT_LOCKED',
    priceResolvedAt: NOW,
    updatedAt: NOW,
  });
  await update('ResellerSettlement', s['id'] as string, {
    status: 'CONFIRMED',
    amountReceivedUsd: '40.00',
    paidAt: NOW,
    verifiedBy: 'admin-1',
    verifiedAt: NOW,
    externalTransactionRef: uid('tx'),
  });
  return {
    creatorUserId,
    resellerId: p['id'] as string,
    contractId: c['id'] as string,
    batchId: b['id'] as string,
    settlementId: s['id'] as string,
    handle,
  };
}

/** An ACTIVE (funded, unlocked) code of this ground. */
async function activeCode(g: Ground, durationDays = 30): Promise<string> {
  let tail = '';
  for (let i = 0; i < 10; i += 1) tail += ALPHABET[randomInt(ALPHABET.length)];
  const code = `DAVIN-${g.handle}-${tail}`;
  const row = await insert('ResellerCode', {
    id: uid('code'),
    code,
    sequenceLabel: `${g.handle}-${++seq}`,
    resellerId: g.resellerId,
    contractId: g.contractId,
    batchId: g.batchId,
    durationDays,
    pendingExpiresAt: new Date('2027-12-31T00:00:00.000Z'),
    updatedAt: NOW,
  });
  await update('ResellerCode', row['id'] as string, {
    status: 'ACTIVE',
    settlementId: g.settlementId,
    settledWholesalePriceUsd: '8.00',
    unlockedAt: NOW,
    unlockedBy: 'admin-1',
  });
  return code;
}

async function codeRow(code: string): Promise<Row> {
  return (
    await db.query(`SELECT * FROM "ResellerCode" WHERE "code" = $1`, [code])
  ).rows[0] as Row;
}

/** A code nobody has paid for yet. */
async function pendingCode(g: Ground): Promise<string> {
  let tail = '';
  for (let i = 0; i < 10; i += 1) tail += ALPHABET[randomInt(ALPHABET.length)];
  const code = `DAVIN-${g.handle}-${tail}`;
  await insert('ResellerCode', {
    id: uid('code'),
    code,
    sequenceLabel: `${g.handle}-${++seq}`,
    resellerId: g.resellerId,
    contractId: g.contractId,
    batchId: g.batchId,
    durationDays: 30,
    pendingExpiresAt: new Date('2027-12-31T00:00:00.000Z'),
    updatedAt: NOW,
  });
  return code;
}

suite('redeemResellerCode on a real PostgreSQL', () => {
  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
  });
  afterAll(async () => {
    await db?.end();
    await prisma.$disconnect();
  });

  it('two codes redeemed at the same moment by one user stack cleanly: +30 then +60 days', async () => {
    const g = await seedGround();
    const userId = await newUser();
    const codeA = await activeCode(g);
    const codeB = await activeCode(g);

    const [a, b] = await Promise.all([
      redeemResellerCode({ userId, rawCode: codeA, now: NOW, country: 'TH' }),
      redeemResellerCode({ userId, rawCode: codeB, now: NOW, country: 'TH' }),
    ]);

    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    const ends = [a, b]
      .map((r) => (r.ok ? r.expiresAt.getTime() : 0))
      .sort((x, y) => x - y);
    expect(ends).toEqual([NOW.getTime() + 30 * DAY, NOW.getTime() + 60 * DAY]);
    // Exactly one of the two found the other's days already there.
    expect([a, b].filter((r) => r.ok && r.stacked)).toHaveLength(1);

    const sub = await prisma.subscription.findUnique({ where: { userId } });
    expect(sub).toMatchObject({
      billingProvider: 'RESELLER_CODE',
      status: 'ACTIVE',
      amountUsd: 0,
      planType: 'MONTHLY',
      stripeSubscriptionId: null,
    });
    expect(sub?.expiresAt?.getTime()).toBe(NOW.getTime() + 60 * DAY);
    expect(
      await prisma.user.findUnique({ where: { id: userId } })
    ).toMatchObject({ tier: 'PRO', hasUsedFreeTrial: true });
    expect(await prisma.notification.count({ where: { userId } })).toBe(2);

    for (const code of [codeA, codeB]) {
      const row = await codeRow(code);
      expect(row['status']).toBe('REDEEMED');
      expect(row['redeemedByUserId']).toBe(userId);
      // (pg reads a timestamp without time zone in local time: ask Prisma)
      expect(
        (await prisma.resellerCode.findUnique({ where: { code } }))?.redeemedAt
      ).toEqual(NOW);
      expect(row['redeemerCountry']).toBe('TH');
      // The second UPDATE (the subscription stamp) passed the guard trigger.
      expect(row['subscriptionId']).toBe(sub?.id);
    }

    // M2b: one outbox row per redemption, written in the same transaction.
    const outbox = await db.query(
      `SELECT "eventType","payload" FROM "OutboxEvent" WHERE "aggregateType" = 'User' AND "aggregateId" = $1 ORDER BY "createdAt"`,
      [userId]
    );
    expect(outbox.rows).toHaveLength(2);
    expect(
      outbox.rows.every((r) => r.eventType === 'RESELLER_CODE_REDEEMED')
    ).toBe(true);
    expect(JSON.stringify(outbox.rows)).not.toContain(codeA);
    expect(
      outbox.rows.map(
        (r) => (r.payload as { durationDays: number }).durationDays
      )
    ).toEqual([30, 30]);

    const audit = await db.query(
      `SELECT "action","actorRole","metadata" FROM "ResellerAuditLog" WHERE "actorId" = $1`,
      [userId]
    );
    expect(audit.rows).toHaveLength(2);
    expect(audit.rows.every((r) => r.action === 'CODE_REDEEMED')).toBe(true);
    expect(JSON.stringify(audit.rows)).not.toContain(codeA);
  });

  it('one code raced by two users has exactly one winner', async () => {
    const g = await seedGround();
    const [u1, u2] = [await newUser(), await newUser()];
    const code = await activeCode(g);

    const results = await Promise.all([
      redeemResellerCode({ userId: u1, rawCode: code, now: NOW }),
      redeemResellerCode({ userId: u2, rawCode: code, now: NOW }),
    ]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const loser = results.find((r) => !r.ok);
    expect(loser).toMatchObject({
      ok: false,
      code: 'CODE_ALREADY_REDEEMED',
      status: 409,
    });
    const row = await codeRow(code);
    expect([u1, u2]).toContain(row['redeemedByUserId']);
    // The loser got nothing: one of the two users has no subscription.
    const subs = await prisma.subscription.count({
      where: { userId: { in: [u1, u2] } },
    });
    expect(subs).toBe(1);
  });

  it('the same user firing the same code twice at once redeems it once', async () => {
    const g = await seedGround();
    const userId = await newUser();
    const code = await activeCode(g);
    const results = await Promise.all([
      redeemResellerCode({ userId, rawCode: code, now: NOW }),
      redeemResellerCode({ userId, rawCode: code, now: NOW }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toMatchObject({
      code: 'CODE_ALREADY_REDEEMED',
    });
    const sub = await prisma.subscription.findUnique({ where: { userId } });
    expect(sub?.expiresAt?.getTime()).toBe(NOW.getTime() + 30 * DAY);
  });

  it('the 365-day cap refuses with the first moment the code fits, and the code stays ACTIVE', async () => {
    const g = await seedGround();
    const userId = await newUser();
    await prisma.subscription.create({
      data: {
        userId,
        status: 'ACTIVE',
        planType: 'MONTHLY',
        amountUsd: 0,
        billingProvider: 'RESELLER_CODE',
        prepaidReference: 'DAVIN-OLD-2222222222',
        expiresAt: new Date(NOW.getTime() + 340 * DAY),
      },
    });
    const code = await activeCode(g);

    const result = await redeemResellerCode({
      userId,
      rawCode: code,
      now: NOW,
    });

    expect(result).toEqual({
      ok: false,
      code: 'MAX_STACK_EXCEEDED',
      status: 409,
      earliestRedeemAt: new Date(NOW.getTime() + 5 * DAY),
    });
    expect((await codeRow(code))['status']).toBe('ACTIVE');
    const sub = await prisma.subscription.findUnique({ where: { userId } });
    expect(sub?.expiresAt?.getTime()).toBe(NOW.getTime() + 340 * DAY);
  });

  it('a pass ending 335 days ahead takes one more 30-day code, to exactly 365 days', async () => {
    const g = await seedGround();
    const userId = await newUser();
    await prisma.subscription.create({
      data: {
        userId,
        status: 'ACTIVE',
        planType: 'MONTHLY',
        amountUsd: 0,
        billingProvider: 'RESELLER_CODE',
        prepaidReference: 'DAVIN-OLD-2222222222',
        expiresAt: new Date(NOW.getTime() + 335 * DAY),
      },
    });
    const code = await activeCode(g);
    const result = await redeemResellerCode({
      userId,
      rawCode: code,
      now: NOW,
    });
    expect(result).toMatchObject({
      ok: true,
      stacked: true,
      expiresAt: new Date(NOW.getTime() + 365 * DAY),
    });
  });

  it('a creator cannot redeem their own code', async () => {
    const g = await seedGround();
    const code = await activeCode(g);
    const result = await redeemResellerCode({
      userId: g.creatorUserId,
      rawCode: code,
      now: NOW,
    });
    expect(result).toMatchObject({
      ok: false,
      code: 'SELF_REDEMPTION_FORBIDDEN',
      status: 403,
    });
    expect((await codeRow(code))['status']).toBe('ACTIVE');
  });

  it('a PENDING_PAYMENT code is refused as not activated and nothing is written', async () => {
    const g = await seedGround();
    const userId = await newUser();
    const row = await insert('ResellerCode', {
      id: uid('code'),
      code: `DAVIN-${g.handle}-2222222222`,
      sequenceLabel: `${g.handle}-${++seq}`,
      resellerId: g.resellerId,
      contractId: g.contractId,
      batchId: g.batchId,
      durationDays: 30,
      pendingExpiresAt: new Date('2027-12-31T00:00:00.000Z'),
      updatedAt: NOW,
    });
    const result = await redeemResellerCode({
      userId,
      rawCode: row['code'],
      now: NOW,
    });
    expect(result).toMatchObject({ code: 'CODE_NOT_ACTIVATED', status: 409 });
    expect(await prisma.subscription.count({ where: { userId } })).toBe(0);
  });

  it('an active bank-transfer plan and a live card plan block the code and keep their rows', async () => {
    const g = await seedGround();
    const bankUser = await newUser();
    const cardUser = await newUser();
    const bankEnds = new Date(NOW.getTime() + 20 * DAY);
    await prisma.subscription.create({
      data: {
        userId: bankUser,
        status: 'ACTIVE',
        planType: 'MONTHLY',
        amountUsd: 29,
        billingProvider: 'BANK_TRANSFER',
        expiresAt: bankEnds,
      },
    });
    await prisma.subscription.create({
      data: {
        userId: cardUser,
        status: 'UNPAID',
        planType: 'MONTHLY',
        amountUsd: 29,
        stripeSubscriptionId: `sub_${RUN}`,
        expiresAt: new Date(NOW.getTime() - DAY),
      },
    });
    const c1 = await activeCode(g);
    const c2 = await activeCode(g);

    expect(
      await redeemResellerCode({ userId: bankUser, rawCode: c1, now: NOW })
    ).toMatchObject({ code: 'OTHER_PREPAID_PLAN_ACTIVE' });
    expect(
      await redeemResellerCode({ userId: cardUser, rawCode: c2, now: NOW })
    ).toMatchObject({ code: 'LIVE_CARD_SUBSCRIPTION' });

    expect(
      (await prisma.subscription.findUnique({ where: { userId: bankUser } }))
        ?.billingProvider
    ).toBe('BANK_TRANSFER');
    expect((await codeRow(c1))['status']).toBe('ACTIVE');
    expect((await codeRow(c2))['status']).toBe('ACTIVE');
  });

  it('two buyers registering one unfunded code at once: one wins, and only that buyer redeems it', async () => {
    const g = await seedGround();
    await update('ResellerProfile', g.resellerId, { status: 'ACTIVE' });
    await update('ResellerContract', g.contractId, {
      status: 'ACTIVE',
      signedAt: NOW,
      signedDocumentKey: 'reseller-contracts/test.pdf',
    });
    mockClaiming.value = true;
    const code = await pendingCode(g);
    const buyers = [await newUser(), await newUser()];

    const results = await Promise.all(
      buyers.map((userId) =>
        redeemResellerCode({ userId, rawCode: code, now: NOW, country: 'TH' })
      )
    );

    const won = results.findIndex((r) => r.ok && r.waiting === true);
    expect(won).toBeGreaterThanOrEqual(0);
    const lost = results[1 - won];
    expect(lost).toMatchObject({ ok: false, code: 'CODE_CLAIMED_BY_ANOTHER' });
    const winner = buyers[won]!;
    const loser = buyers[1 - won]!;
    const claimed = await codeRow(code);
    expect(claimed['status']).toBe('PENDING_PAYMENT');
    expect(claimed['claimedByUserId']).toBe(winner);
    expect(claimed['soldReportedAt']).not.toBeNull();
    // One open problem case, for the winner only: the appeal date is already set.
    const cases = await db.query(
      'SELECT "buyerUserId", "status", "kind" FROM "ResellerProblemCase" WHERE "codeId" = $1',
      [claimed['id']]
    );
    expect(cases.rows).toEqual([
      { buyerUserId: winner, status: 'OPEN', kind: 'LOCKED' },
    ]);

    // Funded: the other buyer is still refused, the claimant redeems.
    await update('ResellerCode', claimed['id'] as string, {
      status: 'ACTIVE',
      settlementId: g.settlementId,
      settledWholesalePriceUsd: '8.00',
      unlockedAt: NOW,
      unlockedBy: 'admin-1',
    });
    expect(
      await redeemResellerCode({ userId: loser, rawCode: code, now: NOW })
    ).toMatchObject({ ok: false, code: 'CODE_CLAIMED_BY_ANOTHER' });
    expect(
      await redeemResellerCode({ userId: winner, rawCode: code, now: NOW })
    ).toMatchObject({ ok: true, tier: 'PRO' });
    expect((await codeRow(code))['redeemedByUserId']).toBe(winner);
  });

  it('activates a paid claim for its claimant, and takes no claim past the payment deadline', async () => {
    const g = await seedGround();
    await update('ResellerProfile', g.resellerId, { status: 'ACTIVE' });
    await update('ResellerContract', g.contractId, {
      status: 'ACTIVE',
      signedAt: NOW,
      signedDocumentKey: 'reseller-contracts/test.pdf',
    });
    mockClaiming.value = true;
    const buyer = await newUser();

    const late = await pendingCode(g);
    await update('ResellerCode', (await codeRow(late))['id'] as string, {
      pendingExpiresAt: new Date(NOW.getTime() - DAY),
    });
    expect(
      await redeemResellerCode({ userId: buyer, rawCode: late, now: NOW })
    ).toMatchObject({ ok: false, code: 'CODE_UNAVAILABLE' });
    expect((await codeRow(late))['claimedByUserId']).toBeNull();

    const code = await pendingCode(g);
    expect(
      await redeemResellerCode({ userId: buyer, rawCode: code, now: NOW })
    ).toMatchObject({ ok: true, waiting: true });
    const id = (await codeRow(code))['id'] as string;
    await update('ResellerCode', id, {
      status: 'ACTIVE',
      settlementId: g.settlementId,
      settledWholesalePriceUsd: '8.00',
      unlockedAt: NOW,
      unlockedBy: 'admin-1',
    });
    expect(await activateClaimedCode(id, NOW)).toEqual({
      outcome: 'ACTIVATED',
    });
    const row = await codeRow(code);
    expect(row['status']).toBe('REDEEMED');
    expect(row['redeemedByUserId']).toBe(buyer);
  });

  it('an accepted appeal cancels the old code and records the debt, and its DTR code gives PRO once', async () => {
    const g = await seedGround();
    await update('ResellerProfile', g.resellerId, { status: 'ACTIVE' });
    await update('ResellerContract', g.contractId, {
      status: 'ACTIVE',
      signedAt: NOW,
      signedDocumentKey: 'reseller-contracts/test.pdf',
    });
    mockClaiming.value = true;
    const buyer = await newUser();
    const admin = await newUser();
    const code = await pendingCode(g);
    await redeemResellerCode({ userId: buyer, rawCode: code, now: NOW });

    const caseRows = async (): Promise<Row[]> =>
      (
        await db.query(
          'SELECT * FROM "ResellerProblemCase" WHERE "buyerUserId" = $1',
          [buyer]
        )
      ).rows as Row[];
    const id = (await caseRows())[0]!['id'] as string;
    await update('ResellerProblemCase', id, {
      status: 'APPEALED',
      appealedAt: NOW,
      appealMessage: 'still locked',
    });

    const { replacementCode } = await decideAppeal({
      caseId: id,
      adminId: admin,
      decision: 'GRANT',
      reason: '',
      ipAddress: null,
    });

    // The guard trigger and the CHECK constraints let all of it through.
    expect(await codeRow(code)).toMatchObject({
      status: 'REVOKED',
      claimedByUserId: null,
      claimedAt: null,
    });
    const [granted] = await caseRows();
    expect(granted).toMatchObject({
      status: 'GRANTED',
      replacementCode,
      replacementDays: 30,
    });
    expect(String(granted!['debtUsd'])).toBe('8.00');

    const redeemIt = () =>
      redeemReplacementCode({
        userId: buyer,
        rawCode: replacementCode!,
        now: NOW,
      });
    expect(await redeemIt()).toMatchObject({ ok: true, durationDays: 30 });
    expect(await redeemIt()).toMatchObject({
      ok: false,
      code: 'CODE_ALREADY_REDEEMED',
    });
  });

  it('an accepted appeal cancels every locked code the buyer registered, so no second pass follows', async () => {
    const g = await seedGround();
    await update('ResellerProfile', g.resellerId, { status: 'ACTIVE' });
    await update('ResellerContract', g.contractId, {
      status: 'ACTIVE',
      signedAt: NOW,
      signedDocumentKey: 'reseller-contracts/test.pdf',
    });
    mockClaiming.value = true;
    const buyer = await newUser();
    const admin = await newUser();
    const first = await pendingCode(g);
    const replacement = await pendingCode(g);
    await redeemResellerCode({ userId: buyer, rawCode: first, now: NOW });
    await redeemResellerCode({ userId: buyer, rawCode: replacement, now: NOW });

    const cases = (
      await db.query(
        'SELECT * FROM "ResellerProblemCase" WHERE "buyerUserId" = $1',
        [buyer]
      )
    ).rows as Row[];
    // one live case per reseller, however many codes are locked
    expect(cases).toHaveLength(1);
    const id = cases[0]!['id'] as string;
    await update('ResellerProblemCase', id, {
      status: 'APPEALED',
      appealedAt: NOW,
      appealMessage: 'both still locked',
    });

    await decideAppeal({
      caseId: id,
      adminId: admin,
      decision: 'GRANT',
      reason: '',
      ipAddress: null,
    });

    for (const code of [first, replacement]) {
      expect(await codeRow(code)).toMatchObject({
        status: 'REVOKED',
        claimedByUserId: null,
      });
    }
  });

  it('never records a debt against a name whose contract was not signed', async () => {
    const g = await seedGround(); // the contract stays a draft
    mockClaiming.value = true;
    const admin = await newUser();
    const reportFake = async (tail: string): Promise<Row> => {
      const buyer = await newUser();
      await createCodeReport({
        userId: buyer,
        rawCode: `DAVIN-${g.handle}-${tail}`,
        sellerContact: 'a chat account',
      });
      return (
        await db.query(
          'SELECT * FROM "ResellerProblemCase" WHERE "buyerUserId" = $1',
          [buyer]
        )
      ).rows[0] as Row;
    };

    const unsigned = await reportFake('ZZZZZZZZZZ');
    expect(unsigned['resellerId']).toBeNull();
    await update('ResellerProblemCase', unsigned['id'] as string, {
      status: 'APPEALED',
      appealedAt: NOW,
      appealMessage: 'fake code',
    });
    await decideAppeal({
      caseId: unsigned['id'] as string,
      adminId: admin,
      decision: 'GRANT',
      reason: '',
      ipAddress: null,
    });
    const granted = (
      await db.query('SELECT * FROM "ResellerProblemCase" WHERE "id" = $1', [
        unsigned['id'],
      ])
    ).rows[0] as Row;
    expect(granted).toMatchObject({ status: 'GRANTED', debtUsd: null });

    // once they have signed, the same name is theirs to answer for
    await update('ResellerContract', g.contractId, {
      status: 'ACTIVE',
      signedAt: NOW,
      signedDocumentKey: 'reseller-contracts/test.pdf',
    });
    const signed = await reportFake('YYYYYYYYYY');
    expect(signed['resellerId']).toBe(g.resellerId);
  });
});
