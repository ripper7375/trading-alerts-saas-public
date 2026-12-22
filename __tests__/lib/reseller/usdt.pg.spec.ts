/**
 * @jest-environment node
 */

/**
 * Milestone 6a against a REAL PostgreSQL, through the real route handlers, ops and Prisma client:
 * a USDT/TRC-20 submission, the duplicate TXID refused by the partial unique index (409), the
 * 09:00 / 10:00 ICT batch, the card-checkout switch (403 STRIPE_CHECKOUT_DISABLED), the new CHECK
 * constraints, the activation queue and the CSV export. Only the session guard, the rate limiter
 * and the money-service call are mocked.
 *
 * SKIPPED unless BOTH are set (same scratch-cluster recipe as reseller-migration.pg.spec.ts, with
 * the whole non-market schema, the hand-written part of the Milestone 1 migration, then the
 * Milestone 6a migration file):
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows tagged with a random run id; it deletes only the
 *                        one SystemConfig switch row it writes
 * Run: CYCLE_PG_URL=... CYCLE_PG_ALLOW_WIPE=yes npx jest --testMatch '**\/__tests__/lib/reseller/usdt.pg.spec.ts' --coverage=false
 */

import { randomBytes, randomInt } from 'crypto';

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
const mockReseller = jest.fn();
jest.mock('@/lib/reseller/guard', () => ({
  requireReseller: () => mockReseller(),
}));
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: async () => ({ success: true }),
}));
const mockForward = jest.fn();
jest.mock('@/lib/money-service/write-routes', () => ({
  MoneyServiceError: class extends Error {},
  forwardWriteRequestToMoneyService: (...a: unknown[]) => mockForward(...a),
}));
jest.mock('@/lib/storage/r2', () => ({ getSignedObjectUrl: jest.fn() }));

import { NextRequest } from 'next/server';

import { POST as checkoutPOST } from '@/app/api/reseller/settlements/stripe-checkout/route';
import { POST as usdtPOST } from '@/app/api/reseller/settlements/usdt-submit/route';
import { prisma } from '@/lib/db/prisma';
import { buildSalesCsv } from '@/lib/reseller/export-ops';
import { buildResellerReport } from '@/lib/reseller/report-ops';
import { createSettlement } from '@/lib/reseller/settlement-ops';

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
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const WALLET = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const OTHER_WALLET = 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj';
const SWITCH = 'reseller_stripe_checkout_enabled';

let db: Client;
let seq = 0;
const uid = (kind: string): string => `${RUN}-${kind}-${++seq}`;
const txid = (): string => randomBytes(32).toString('hex');
const chars = (n: number): string =>
  Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join(
    ''
  );

async function insert(table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row);
  await db.query(
    `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys
      .map((_, i) => `$${i + 1}`)
      .join(', ')})`,
    keys.map((k) => {
      const v = row[k];
      if (v instanceof Date) return v.toISOString();
      return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    })
  );
}

interface World {
  userId: string;
  resellerId: string;
  contractId: string;
  handle: string;
  codeIds: string[];
}

async function world(codeCount: number): Promise<World> {
  const userId = uid('user');
  const resellerId = uid('prof');
  const contractId = uid('ctr');
  const batchId = uid('batch');
  const handle = `U${RUN}${++seq}`.toUpperCase().slice(0, 12);
  await insert('User', {
    id: userId,
    email: `${userId}@example.test`,
    updatedAt: NOW,
  });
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
    payoutMethod: 'USDT_TRC20',
    registeredTronWallet: WALLET,
    status: 'ACTIVE',
    createdBy: 'admin-1',
    updatedAt: NOW,
  });
  await insert('ResellerContract', {
    id: contractId,
    contractNumber: uid('DT'),
    resellerId,
    startDate: new Date(NOW.getTime() - 100 * DAY),
    endDate: new Date(NOW.getTime() + 300 * DAY),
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
  await db.query(
    `UPDATE "ResellerContract" SET "signedAt" = now(), "signedDocumentKey" = 'reseller-contracts/x/y.pdf', "status" = 'ACTIVE' WHERE "id" = $1`,
    [contractId]
  );
  await insert('ResellerCodeBatch', {
    id: batchId,
    resellerId,
    contractId,
    batchLabel: 'BATCH-01',
    codeCount: 5,
    issuedBy: 'admin-1',
  });
  const codeIds: string[] = [];
  for (let i = 0; i < codeCount; i += 1) {
    const id = uid('code');
    await insert('ResellerCode', {
      id,
      code: `DAVIN-${handle}-${chars(10)}`,
      sequenceLabel: `${handle}-${i + 1}`,
      resellerId,
      contractId,
      batchId,
      durationDays: 30,
      pendingExpiresAt: new Date(NOW.getTime() + 300 * DAY),
      updatedAt: NOW,
    });
    codeIds.push(id);
  }
  return { userId, resellerId, contractId, handle, codeIds };
}

const signIn = (w: World): void => {
  mockReseller.mockResolvedValue({
    session: { user: { id: w.userId } },
    reseller: { id: w.resellerId, status: 'ACTIVE' },
  });
};

const post = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const submit = async (w: World, body: Record<string, unknown>) => {
  signIn(w);
  const response = await usdtPOST(
    post('/api/reseller/settlements/usdt-submit', body)
  );
  return { status: response.status, body: await response.json() };
};

const row = async (id: string): Promise<Record<string, unknown>> =>
  (await db.query(`SELECT * FROM "ResellerSettlement" WHERE "id" = $1`, [id]))
    .rows[0] as Record<string, unknown>;

/** Sets "now" for `new Date()` only; the timers the driver needs stay real. */
function freezeClock(iso: string): void {
  jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}

suite('Milestone 6a on a real PostgreSQL', () => {
  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
  });
  afterAll(async () => {
    await db.query(`DELETE FROM "SystemConfig" WHERE "key" = $1`, [SWITCH]);
    await (prisma as unknown as { $disconnect(): Promise<void> }).$disconnect();
    await db.end();
  });
  afterEach(() => jest.useRealTimers());

  it('records a USDT submission with the exact total, the TXID in lower case and the network', async () => {
    const w = await world(3);
    const id = txid();

    const { status, body } = await submit(w, {
      codeIds: w.codeIds,
      txid: id.toUpperCase(),
      sourceAddress: WALLET,
    });

    expect(status).toBe(201);
    expect(body.warnings).toEqual([]);
    const stored = await row(body.settlementId);
    expect(stored).toMatchObject({
      paymentMethod: 'USDT_TRC20',
      externalTransactionRef: id,
      cryptoNetwork: 'TRC20',
      txSourceAddress: WALLET,
      codeCount: 3,
      totalAmountUsd: '24.00',
      status: 'PENDING_VERIFICATION',
      needsReviewReason: null,
    });
    const bound = await db.query(
      `SELECT count(*)::int AS n FROM "ResellerCode" WHERE "settlementId" = $1 AND "status" = 'PENDING_PAYMENT'`,
      [body.settlementId]
    );
    expect(bound.rows[0]['n']).toBe(3);
  });

  it('refuses the same TXID twice (409), even upper-cased and from another reseller, and frees it on rejection', async () => {
    const first = await world(2);
    const second = await world(1);
    const id = txid();
    const ok = await submit(first, { codeIds: [first.codeIds[0]], txid: id });
    expect(ok.status).toBe(201);

    for (const [w, codeIds] of [
      [first, [first.codeIds[1]]],
      [second, second.codeIds],
    ] as const) {
      const again = await submit(w, { codeIds, txid: id.toUpperCase() });
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('DUPLICATE_PAYMENT_PROOF');
    }
    // the refused attempt left its code free
    const free = await db.query(
      `SELECT "settlementId" FROM "ResellerCode" WHERE "id" = $1`,
      [second.codeIds[0]]
    );
    expect(free.rows[0]['settlementId']).toBeNull();

    await db.query(
      `UPDATE "ResellerSettlement" SET "status" = 'REJECTED' WHERE "id" = $1`,
      [ok.body.settlementId]
    );
    expect(
      (await submit(second, { codeIds: second.codeIds, txid: id })).status
    ).toBe(201);
  });

  it('flags a different sending wallet without refusing the transfer', async () => {
    const w = await world(1);

    const { status, body } = await submit(w, {
      codeIds: w.codeIds,
      txid: txid(),
      sourceAddress: OTHER_WALLET,
    });

    expect(status).toBe(201);
    expect(body.warnings).toEqual(['SOURCE_WALLET_MISMATCH']);
    expect((await row(body.settlementId))['needsReviewReason']).toBe(
      'SOURCE_WALLET_MISMATCH'
    );
  });

  it.each([
    [
      '09:00:00.000 ICT',
      '2026-12-20T02:00:00.000Z',
      '2026-12-20T03:00:00.000Z',
    ],
    [
      '09:00:00.001 ICT',
      '2026-12-20T02:00:00.001Z',
      '2026-12-21T03:00:00.000Z',
    ],
    ['23:30 ICT', '2026-12-20T16:30:00.000Z', '2026-12-21T03:00:00.000Z'],
  ])(
    'stamps the 10:00 ICT batch of a submission made at %s',
    async (_at, submittedAt, batch) => {
      const w = await world(1);
      freezeClock(submittedAt);

      const { status, body } = await submit(w, {
        codeIds: w.codeIds,
        txid: txid(),
      });

      expect(status).toBe(201);
      expect(body.cutoffBatchDate).toBe(batch);
      // the column itself holds 03:00 UTC, whatever the server's zone
      const stored = await db.query(
        `SELECT to_char("cutoffBatchDate", 'YYYY-MM-DD"T"HH24:MI:SS') AS t FROM "ResellerSettlement" WHERE "id" = $1`,
        [body.settlementId]
      );
      expect(stored.rows[0]['t']).toBe(batch.slice(0, 19));
    }
  );

  it('stamps an admin-recorded Wise remittance too, and lists it in the activation queue', async () => {
    const w = await world(1);
    freezeClock('2026-12-20T01:00:00.000Z');

    const settlement = await createSettlement(
      w.resellerId,
      {
        contractId: w.contractId,
        paymentMethod: 'WISE',
        externalTransactionRef: uid('wise'),
        codeIds: w.codeIds,
      },
      null,
      'admin-1',
      null
    );
    expect(settlement.cutoffBatchDate).toBe('2026-12-20T03:00:00.000Z');
    const report = await buildResellerReport(
      new Date('2026-12-20T03:00:00.000Z')
    );
    expect(
      report.activationQueue.find((q) => q.settlementId === settlement.id)
    ).toMatchObject({ partnerHandle: w.handle, due: true });
  });

  it('the database refuses an unknown method and a malformed wallet', async () => {
    const w = await world(0);
    await expect(
      db.query(
        `UPDATE "ResellerProfile" SET "payoutWalletTrc20" = '0xabc' WHERE "id" = $1`,
        [w.resellerId]
      )
    ).rejects.toThrow(/ResellerProfile_payout_tron_chk/);
    await expect(
      db.query(
        `INSERT INTO "ResellerSettlement" ("id","reference","resellerId","contractId","paymentMethod","codeCount","unitWholesalePriceUsd","totalAmountUsd","currency","priceSource","priceResolvedAt","updatedAt")
         VALUES ($1,$1,$2,$3,'USDT_ERC20',1,8,8,'USD','CONTRACT_LOCKED',now(),now())`,
        [uid('stl'), w.resellerId, w.contractId]
      )
    ).rejects.toThrow(/ResellerSettlement_method_chk/);
  });

  it('answers 403 STRIPE_CHECKOUT_DISABLED until the switch row says true', async () => {
    const w = await world(1);
    signIn(w);
    mockForward.mockResolvedValue({
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_1',
      settlementId: 's1',
      reference: 'RSX',
    });
    const call = () =>
      checkoutPOST(
        post('/api/reseller/settlements/stripe-checkout', {
          codeIds: w.codeIds,
        })
      );
    const set = (value: string) =>
      db.query(
        `INSERT INTO "SystemConfig" ("id","key","value","category","updatedAt") VALUES ($1,$2,$3,'reseller',now())
         ON CONFLICT ("key") DO UPDATE SET "value" = $3`,
        [uid('cfg'), SWITCH, value]
      );
    await db.query(`DELETE FROM "SystemConfig" WHERE "key" = $1`, [SWITCH]);

    for (const arrange of [async () => undefined, () => set('false')]) {
      await arrange();
      const refused = await call();
      expect(refused.status).toBe(403);
      expect((await refused.json()).code).toBe('STRIPE_CHECKOUT_DISABLED');
    }
    expect(mockForward).not.toHaveBeenCalled();

    await set('true');
    expect((await call()).status).toBe(200);
  });

  it('exports a confirmed sale with its labels, THB value and batch', async () => {
    const w = await world(2);
    const id = txid();
    const { body } = await submit(w, {
      codeIds: w.codeIds,
      txid: id,
      sourceAddress: WALLET,
    });
    await db.query(
      `UPDATE "ResellerSettlement" SET "status" = 'CONFIRMED', "amountReceivedUsd" = 16, "valueThb" = 541.20,
         "paidAt" = '2031-03-31T16:59:00', "verifiedBy" = 'admin-1' WHERE "id" = $1`,
      [body.settlementId]
    );

    const march = await buildSalesCsv({ from: '2031-03-31', to: '2031-03-31' });
    const april = await buildSalesCsv({ from: '2031-04-01', to: '2031-04-01' });

    const line = march.csv.split('\r\n').find((l) => l.includes(id))!;
    expect(line.split(',')).toEqual([
      expect.stringContaining('DT'),
      w.handle,
      body.reference,
      'CONFIRMED',
      'USDT_TRC20',
      id,
      WALLET,
      '2',
      '8',
      '16',
      '541.2',
      '2031-03-31T16:59:00.000Z',
      expect.stringMatching(/T03:00:00\.000Z$/),
      '',
      `${w.handle}-1 ${w.handle}-2`,
    ]);
    expect(april.csv).not.toContain(id);
  });
});
