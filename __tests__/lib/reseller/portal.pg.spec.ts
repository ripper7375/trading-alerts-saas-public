/**
 * @jest-environment node
 */

/**
 * The reseller dashboard DTO against a REAL PostgreSQL (Reseller Milestone 5): the anonymized code
 * list, scoped by the session reseller, with a redeemed code's buyer nowhere in the payload.
 *
 * SKIPPED unless BOTH are set (same scratch-cluster recipe as reseller-migration.pg.spec.ts, with
 * the full monolith schema, not just the eight Reseller tables):
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows tagged with a random run id; it never deletes
 * Run: CYCLE_PG_URL=... CYCLE_PG_ALLOW_WIPE=yes npx jest --testMatch '**\/__tests__/lib/reseller/portal.pg.spec.ts' --coverage=false
 */

import { randomBytes } from 'crypto';

import { Client } from 'pg';

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => {
  const url = process.env['CYCLE_PG_URL'] ?? '';
  if (!url) return { prisma: {} };

  const { PrismaClient } = require('.prisma/non-market-client');
  const { PrismaPg } = require('@prisma/adapter-pg');
  return {
    prisma: new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    }),
  };
});

import { prisma } from '@/lib/db/prisma';
import { buildResellerDashboard } from '@/lib/reseller/portal-ops';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const suite = enabled ? describe : describe.skip;

const RUN = randomBytes(4).toString('hex');
const DAY = 86_400_000;
const NOW = new Date();
const LONG_AGO = new Date(NOW.getTime() - 400 * DAY);
const FUTURE = new Date(NOW.getTime() + 300 * DAY);
const TAIL = '23456789AB';
let seq = 0;
const uid = (kind: string): string => `${RUN}-${kind}-${++seq}`;

let db: Client;
const run = async (sql: string, params: unknown[] = []) =>
  db.query(
    sql,
    params.map((p) => (p instanceof Date ? p.toISOString() : p))
  );

async function insert(table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row);
  await run(
    `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys
      .map((_, i) => `$${i + 1}`)
      .join(', ')})`,
    keys.map((k) =>
      row[k] !== null && typeof row[k] === 'object' && !(row[k] instanceof Date)
        ? JSON.stringify(row[k])
        : row[k]
    )
  );
}

async function seedReseller(handle: string) {
  const userId = uid('user');
  await insert('User', {
    id: userId,
    email: `${userId}@example.test`,
    updatedAt: NOW,
  });
  const resellerId = uid('prof');
  await insert('ResellerProfile', {
    id: resellerId,
    userId,
    partnerHandle: handle,
    fullLegalName: 'Test Creator',
    country: 'TH',
    primaryChannelUrl: 'https://example.test/c',
    primaryPlatform: 'TIKTOK',
    contactEmail: 'creator@example.test',
    messagingChannel: 'LINE',
    messagingHandle: '@c',
    utmUrl: 'https://davintrade.com/?utm_source=t',
    payoutMethod: 'SKRILL',
    status: 'ACTIVE',
    createdBy: 'admin-1',
    updatedAt: NOW,
  });
  const contractId = uid('ctr');
  await insert('ResellerContract', {
    id: contractId,
    contractNumber: uid('DT'),
    resellerId,
    startDate: LONG_AGO,
    endDate: FUTURE,
    status: 'DRAFT',
    pricingMode: 'CONTRACT_LOCKED',
    wholesalePriceUsd: '8.00',
    retailPriceUsd: '20.00',
    codeDurationDays: 30,
    initialBatchSize: 5,
    maxUnpaidCodes: 10,
    pendingCodeTtlDays: 30,
    remittanceSlaHours: 48,
    viewBonusRatePer1kUsd: '1.50',
    viewBonusCapUsd: '30.00',
    viewBonusWindowDays: 30,
    minGeoSharePct: '60.00',
    allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    bonusGeoMode: 'VIEWS_AND_GEO',
    bonusGeoPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    bonusPayoutTerms: 'PER_CLAIM_7BD',
    bonusEvidenceMode: 'IMAGE_SCREENSHOT',
    bonusMinPayoutUsd: '0.00',
    eligibleCountries: ['TH'],
    governingJurisdiction: 'Test',
    localCourtVenue: 'Test',
    agreementTemplateVersion: 'v3.1',
    agreementLanguage: 'EN',
    scheduleASha256: 'a'.repeat(64),
    createdBy: 'admin-1',
    updatedAt: NOW,
  });
  await run(
    `UPDATE "ResellerContract" SET "signedAt" = $2, "signedDocumentKey" = 'reseller-contracts/x/y.pdf', "status" = 'ACTIVE' WHERE "id" = $1`,
    [contractId, LONG_AGO]
  );
  const batchId = uid('batch');
  await insert('ResellerCodeBatch', {
    id: batchId,
    resellerId,
    contractId,
    batchLabel: 'B1',
    codeCount: 3,
    issuedBy: 'admin-1',
  });
  const mk = async (n: number, label: string) => {
    // DAVIN-<handle>-<10 chars of the allowed alphabet>, unique per code
    const code = `DAVIN-${handle}-${TAIL.slice(0, 9)}${'ABCDEFGHJK'[n]}`;
    const id = uid('code');
    await insert('ResellerCode', {
      id,
      code,
      sequenceLabel: `${handle}-${label}`,
      resellerId,
      contractId,
      batchId,
      durationDays: 30,
      pendingExpiresAt: FUTURE,
      updatedAt: NOW,
    });
    return { id, code };
  };
  return { userId, resellerId, contractId, mk };
}

suite('the reseller dashboard on a real PostgreSQL', () => {
  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
  });
  afterAll(async () => {
    await (prisma as { $disconnect?: () => Promise<void> }).$disconnect?.();
    await db?.end();
  });

  it('anonymizes codes, hides the buyer and ciphertext, and is scoped to the session reseller', async () => {
    const mine = await seedReseller(`M${RUN}`.toUpperCase().slice(0, 12));
    const theirs = await seedReseller(`T${RUN}`.toUpperCase().slice(0, 12));
    const unpaid = await mine.mk(1, '001');
    const funded = await mine.mk(2, '002');
    const redeemed = await mine.mk(3, '003');
    const foreign = await theirs.mk(4, '001');

    // fund two of mine through a CONFIRMED settlement, then redeem one
    const stl = uid('stl');
    await insert('ResellerSettlement', {
      id: stl,
      reference: `RS${randomBytes(4).toString('hex').toUpperCase()}`,
      resellerId: mine.resellerId,
      contractId: mine.contractId,
      paymentMethod: 'STRIPE_CHECKOUT',
      codeCount: 2,
      unitWholesalePriceUsd: '8.00',
      totalAmountUsd: '16.00',
      currency: 'USD',
      priceSource: 'CONTRACT_LOCKED',
      priceResolvedAt: NOW,
      updatedAt: NOW,
    });
    await run(
      `UPDATE "ResellerCode" SET "settlementId" = $1 WHERE "id" = ANY($2)`,
      [stl, [funded.id, redeemed.id]]
    );
    await run(
      `UPDATE "ResellerSettlement" SET "status" = 'CONFIRMED', "amountReceivedUsd" = '16.00', "paidAt" = $2, "verifiedBy" = 'WEBHOOK:STRIPE', "verifiedAt" = $2, "externalTransactionRef" = $3 WHERE "id" = $1`,
      [stl, NOW, `cs_${RUN}`]
    );
    await run(
      `UPDATE "ResellerCode" SET "status" = 'ACTIVE', "settledWholesalePriceUsd" = '8.00', "unlockedAt" = $2, "unlockedBy" = 'WEBHOOK:STRIPE' WHERE "id" = ANY($1)`,
      [[funded.id, redeemed.id], NOW]
    );
    const buyer = uid('buyer');
    await insert('User', {
      id: buyer,
      email: `${buyer}@example.test`,
      updatedAt: NOW,
    });
    await run(
      `UPDATE "ResellerCode" SET "status" = 'REDEEMED', "redeemedByUserId" = $2, "redeemedAt" = $3, "redeemerCountry" = 'TH', "subscriptionId" = $4 WHERE "id" = $1`,
      [redeemed.id, buyer, NOW, 'sub-secret-1']
    );

    const dto = await buildResellerDashboard({
      session: { user: { id: mine.userId } },
      reseller: {
        id: mine.resellerId,
        userId: mine.userId,
        partnerHandle: 'M',
        status: 'ACTIVE',
        complianceStrikes: 0,
        taxDocStatus: 'PENDING',
        utmUrl: 'https://davintrade.com/',
      },
    } as never);

    const byId = new Map(dto.codes.map((c) => [c.id, c]));
    expect(dto.codes).toHaveLength(3);
    expect(byId.get(unpaid.id)).toMatchObject({
      status: 'PENDING_PAYMENT',
      code: unpaid.code,
    });
    expect(byId.get(funded.id)).toMatchObject({
      status: 'ACTIVE',
      code: funded.code,
    });
    expect(byId.get(redeemed.id)).toMatchObject({
      status: 'REDEEMED',
      code: null,
    });
    expect(byId.get(redeemed.id)!.redeemedAt).toBe(NOW.toISOString());
    expect(byId.has(foreign.id)).toBe(false);

    const json = JSON.stringify(dto);
    expect(json).not.toContain(buyer);
    expect(json).not.toContain('sub-secret-1');
    expect(json).not.toContain(foreign.code);
    expect(json).not.toMatch(/redeemedByUserId|redeemerCountry|subscriptionId/);
    expect(dto.inventory).toMatchObject({
      pendingPayment: 1,
      active: 1,
      redeemed: 1,
    });
    expect(dto.contract).toMatchObject({
      codePriceUsd: '8',
      status: 'ACTIVE',
    });
    expect(dto.settlements).toEqual([
      expect.objectContaining({
        id: stl,
        status: 'CONFIRMED',
        totalUsd: '16',
        hasSlip: false,
      }),
    ]);
  });
});
