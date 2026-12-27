/**
 * The reseller hold against a REAL PostgreSQL, as the least-privilege `money_svc` role. The unit
 * specs check the query shape; this proves what happens with the database's triggers and grants in
 * force: a suspended partner is neither paid nor given stock, a paid card checkout is parked, a
 * renewal waits and starts after reactivation with the comp plan back, and nothing needs repair.
 *
 * SKIPPED unless both are set:
 *   CYCLE_PG_URL         postgres URL of a localhost / 127.0.0.1 superuser connection to a database
 *                        holding the whole migration history and `prisma/roles/roles.sql`
 *   CYCLE_PG_ALLOW_WIPE  "yes" (it INSERTS rows tagged with a random run id; it never deletes)
 *   CYCLE_PG_MONEY_URL   (optional) the money_svc URL; defaults to the same host, password m3test
 *
 * Run: npx jest --runInBand --testRegex 'reseller-hold.pg.spec.ts$'
 */

import { randomBytes } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Client } from 'pg';
import type Stripe from 'stripe';

import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';

import { ResellerAdminService } from './reseller-admin.service';
import { ResellerBonusService } from './reseller-bonus.service';
import { ResellerCompService } from './reseller-comp.service';
import { ResellerCronService } from './reseller-cron.service';
import { ResellerStripeSettlementService } from './reseller-stripe-settlement.service';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const MONEY_URL =
  process.env['CYCLE_PG_MONEY_URL'] ??
  URL.replace(/^(postgres(?:ql)?:\/\/)[^@]*@/, '$1money_svc:m3test@');
const suite = enabled ? describe : describe.skip;

const RUN = randomBytes(4).toString('hex');
const DAY = 86_400_000;
const NOW = new Date();
const PAST = new Date(NOW.getTime() - 2 * DAY);
const LONG_AGO = new Date(NOW.getTime() - 400 * DAY);
const FUTURE = new Date(NOW.getTime() + 300 * DAY);
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

type Row = Record<string, unknown>;
let admin: Client;
let prisma: PrismaClient;
let adminSvc: ResellerAdminService;
let bonusSvc: ResellerBonusService;
let stripeSvc: ResellerStripeSettlementService;
let cron: ResellerCronService;
let seq = 0;
const uid = (kind: string): string => `${RUN}-hold-${kind}-${++seq}`;

// `pg` writes a Date in the machine's LOCAL time and the columns are `timestamp` without a zone
const param = (v: unknown): unknown =>
  v instanceof Date
    ? v.toISOString()
    : v !== null && typeof v === 'object'
      ? JSON.stringify(v)
      : v;

async function insert(table: string, row: Row): Promise<void> {
  const keys = Object.keys(row);
  await admin.query(
    `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys
      .map((_, i) => `$${i + 1}`)
      .join(', ')})`,
    keys.map((k) => param(row[k]))
  );
}

async function one(sql: string, params: unknown[] = []): Promise<Row> {
  return (await admin.query(sql, params.map(param))).rows[0] as Row;
}

const setProfile = (resellerId: string, status: string) =>
  admin.query(`UPDATE "ResellerProfile" SET "status" = $2 WHERE "id" = $1`, [
    resellerId,
    status,
  ]);

const statusOf = async (table: string, id: string): Promise<unknown> =>
  (await one(`SELECT "status" FROM "${table}" WHERE "id" = $1`, [id]))[
    'status'
  ];

interface World {
  userId: string;
  resellerId: string;
  contractId: string;
  batchId: string;
  handle: string;
}

const terms = (resellerId: string, over: Row) => ({
  contractNumber: uid('DT-RSL'),
  resellerId,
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
  allowedPlatforms: ['TIKTOK'],
  bonusGeoMode: 'VIEWS_AND_GEO',
  bonusGeoPlatforms: ['TIKTOK'],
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
  ...over,
});

const sign = (contractId: string, status: string) =>
  admin.query(
    `UPDATE "ResellerContract" SET "signedAt" = $2, "signedDocumentKey" = 'reseller-contracts/x/y.pdf', "status" = $3 WHERE "id" = $1`,
    [contractId, LONG_AGO.toISOString(), status]
  );

/** A creator with an ACTIVE contract and a comp PRO plan. */
async function world(endDate: Date = FUTURE): Promise<World> {
  const userId = uid('user');
  const handle = `H${RUN}${++seq}`.toUpperCase().slice(0, 12);
  await insert('User', {
    id: userId,
    email: `${userId}@example.test`,
    tier: 'PRO',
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
    taxDocStatus: 'VERIFIED',
    status: 'ACTIVE',
    createdBy: 'admin-1',
    updatedAt: NOW,
  });
  const contractId = uid('ctr');
  await insert('ResellerContract', {
    id: contractId,
    startDate: LONG_AGO,
    endDate,
    ...terms(resellerId, {}),
  });
  await sign(contractId, 'ACTIVE');
  const batchId = uid('batch');
  await insert('ResellerCodeBatch', {
    id: batchId,
    resellerId,
    contractId,
    batchLabel: 'BATCH-01',
    codeCount: 5,
    issuedBy: 'admin-1',
  });
  await insert('Subscription', {
    id: uid('sub'),
    userId,
    amountUsd: 0,
    status: 'ACTIVE',
    planType: 'MONTHLY',
    billingProvider: 'RESELLER_COMP',
    prepaidReference: contractId,
    expiresAt: endDate,
    updatedAt: NOW,
  });
  return { userId, resellerId, contractId, batchId, handle };
}

/** Two unpaid codes bound to a waiting settlement. */
async function waitingSettlement(
  w: World,
  over: Row = {}
): Promise<{ id: string; codeIds: string[] }> {
  const id = uid('stl');
  await insert('ResellerSettlement', {
    id,
    reference: `RS${uid('r')}`,
    resellerId: w.resellerId,
    contractId: w.contractId,
    paymentMethod: 'SKRILL',
    externalTransactionRef: uid('tx'),
    codeCount: 2,
    unitWholesalePriceUsd: '8.00',
    totalAmountUsd: '16.00',
    currency: 'USD',
    priceSource: 'CONTRACT_LOCKED',
    priceResolvedAt: NOW,
    updatedAt: NOW,
    ...over,
  });
  const codeIds: string[] = [];
  for (let i = 0; i < 2; i++) {
    const codeId = uid('code');
    let tail = '';
    for (let c = 0; c < 10; c++) {
      tail += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    }
    await insert('ResellerCode', {
      id: codeId,
      code: `DAVIN-${w.handle}-${tail}`,
      sequenceLabel: `${w.handle}-${++seq}`,
      resellerId: w.resellerId,
      contractId: w.contractId,
      batchId: w.batchId,
      settlementId: id,
      durationDays: 30,
      pendingExpiresAt: FUTURE,
      updatedAt: NOW,
    });
    codeIds.push(codeId);
  }
  return { id, codeIds };
}

async function approvedClaim(w: World): Promise<string> {
  const videoId = uid('vid');
  await insert('ResellerVideoSubmission', {
    id: videoId,
    resellerId: w.resellerId,
    contractId: w.contractId,
    platform: 'TIKTOK',
    title: 'Test video',
    updatedAt: NOW,
  });
  const id = uid('clm');
  await insert('ResellerViewBonusClaim', {
    id,
    videoSubmissionId: videoId,
    resellerId: w.resellerId,
    contractId: w.contractId,
    analyticsCapturedAt: NOW,
    screenshotKey: `reseller-analytics/${id}/aaaaaaaaaaaaaaaa.png`,
    screenshotSha256: uid('sha').padEnd(64, '0'),
    reportedOrganicViews: 7_000,
    verifiedOrganicViews: 7_000,
    targetGeoSharePct: '80.00',
    geoVerified: true,
    botCheckPassed: true,
    calculatedBonusUsd: '35.00',
    ratePer1kUsd: '5.00',
    capUsd: '50.00',
    bonusGeoMode: 'VIEWS_AND_GEO',
    status: 'APPROVED',
    updatedAt: NOW,
  });
  return id;
}

suite('the reseller hold on a real PostgreSQL, as money_svc', () => {
  beforeAll(async () => {
    admin = new Client({ connectionString: URL });
    await admin.connect();
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: MONEY_URL }),
    });
    const db = prisma as unknown as PrismaService;
    const comp = new ResellerCompService(new OutboxService());
    adminSvc = new ResellerAdminService(db, comp);
    bonusSvc = new ResellerBonusService(db);
    stripeSvc = new ResellerStripeSettlementService(db);
    cron = new ResellerCronService(db, comp);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await admin?.end();
  });

  it('holds a bonus payment and pays it unchanged after reactivation', async () => {
    const w = await world();
    const claimId = await approvedClaim(w);
    const pay = {
      claimId,
      adminId: 'admin-9',
      action: 'PAY' as const,
      payoutMethod: 'SKRILL' as const,
      payoutReference: uid('pay'),
      paidAt: new Date(Date.now() - 3_600_000),
    };
    await setProfile(w.resellerId, 'SUSPENDED');

    await expect(bonusSvc.decideBonusClaim(pay)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'RESELLER_NOT_ACTIVE' }),
    });
    expect(await statusOf('ResellerViewBonusClaim', claimId)).toBe('APPROVED');

    await setProfile(w.resellerId, 'ACTIVE');
    await expect(bonusSvc.decideBonusClaim(pay)).resolves.toMatchObject({
      status: 'PAID',
      calculatedBonusUsd: '35.00',
    });
  });

  it('keeps a settlement waiting and confirms it after reactivation', async () => {
    const w = await world();
    const { id, codeIds } = await waitingSettlement(w);
    const confirm = () =>
      adminSvc.confirmSettlement({
        settlementId: id,
        adminId: 'admin-9',
        expectedUnitPriceUsd: 8,
        amountReceivedUsd: 16,
        paidAt: new Date(Date.now() - 3_600_000),
        receivedCurrency: 'USD',
      });
    await setProfile(w.resellerId, 'SUSPENDED');

    await expect(confirm()).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'RESELLER_NOT_ACTIVE' }),
    });
    expect(await statusOf('ResellerSettlement', id)).toBe(
      'PENDING_VERIFICATION'
    );
    expect(await statusOf('ResellerCode', codeIds[0]!)).toBe('PENDING_PAYMENT');

    await setProfile(w.resellerId, 'ACTIVE');
    await expect(confirm()).resolves.toMatchObject({ unlockedCodes: 2 });
    expect(await statusOf('ResellerCode', codeIds[0]!)).toBe('ACTIVE');
  });

  it('parks a paid card checkout for review and unlocks nothing', async () => {
    const w = await world();
    const sessionId = `cs_${uid('s')}`;
    const { id, codeIds } = await waitingSettlement(w, {
      paymentMethod: 'STRIPE_CHECKOUT',
      stripeCheckoutSessionId: sessionId,
      externalTransactionRef: null,
    });
    await setProfile(w.resellerId, 'SUSPENDED');

    await expect(
      stripeSvc.handleWholesaleCheckoutCompleted({
        id: sessionId,
        mode: 'payment',
        payment_status: 'paid',
        currency: 'usd',
        amount_total: 1600,
        payment_intent: `pi_${uid('p')}`,
        subscription: null,
        metadata: { kind: 'reseller_wholesale', settlementId: id },
      } as unknown as Stripe.Checkout.Session)
    ).resolves.toBe('NEEDS_REVIEW');

    expect(
      await one(
        `SELECT "status", "needsReviewReason" FROM "ResellerSettlement" WHERE "id" = $1`,
        [id]
      )
    ).toEqual({
      status: 'NEEDS_REVIEW',
      needsReviewReason: 'RESELLER_NOT_ACTIVE',
    });
    expect(await statusOf('ResellerCode', codeIds[0]!)).toBe('PENDING_PAYMENT');
  });

  it('keeps a renewal waiting while held, then starts it with the comp plan back', async () => {
    const w = await world(PAST);
    const renewalId = uid('ctr');
    await insert('ResellerContract', {
      id: renewalId,
      startDate: PAST,
      endDate: FUTURE,
      renewedFromContractId: w.contractId,
      ...terms(w.resellerId, {}),
    });
    await sign(renewalId, 'SCHEDULED');
    const user = () =>
      one(`SELECT "tier" FROM "User" WHERE "id" = $1`, [w.userId]);
    const plan = () =>
      one(
        `SELECT "status", "billingProvider", "prepaidReference" FROM "Subscription" WHERE "userId" = $1`,
        [w.userId]
      );
    await setProfile(w.resellerId, 'SUSPENDED');

    await cron.expireResellerContracts(NOW);

    expect(await statusOf('ResellerContract', w.contractId)).toBe('EXPIRED');
    expect(await statusOf('ResellerContract', renewalId)).toBe('SCHEDULED');
    expect(await user()).toEqual({ tier: 'FREE' });
    expect(await plan()).toMatchObject({ status: 'CANCELED' });

    await setProfile(w.resellerId, 'ACTIVE');
    const result = await cron.expireResellerContracts(NOW);

    expect(result.errors).toEqual([]);
    expect(await statusOf('ResellerContract', renewalId)).toBe('ACTIVE');
    expect(await user()).toEqual({ tier: 'PRO' });
    expect(await plan()).toEqual({
      status: 'ACTIVE',
      billingProvider: 'RESELLER_COMP',
      prepaidReference: renewalId,
    });
    expect(
      await one(
        `SELECT "compProGrantedAt" IS NOT NULL AS granted FROM "ResellerContract" WHERE "id" = $1`,
        [renewalId]
      )
    ).toEqual({ granted: true });
  });
});
