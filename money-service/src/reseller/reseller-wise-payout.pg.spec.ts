/**
 * View Bonus v2 M4 against a REAL PostgreSQL, as the least-privilege `money_svc` role: the monthly
 * planner, the batch lifecycle, the Wise transfer draft and the webhook reducer. Wise itself is a
 * stand-in that answers the API paths the services call; everything written goes to the database.
 *
 * SKIPPED unless both are set:
 *   CYCLE_PG_URL         postgres URL of a localhost / 127.0.0.1 superuser connection to a database
 *                        holding the whole migration history and `prisma/roles/roles.sql`
 *   CYCLE_PG_ALLOW_WIPE  "yes" (it INSERTS rows tagged with a random run id; it never deletes)
 *   CYCLE_PG_MONEY_URL   (optional) the money_svc URL; defaults to the same host, password m3test
 *
 * Run: npx jest --runInBand --testRegex 'reseller-wise-payout.pg.spec.ts$'
 */

import { randomBytes, randomInt } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Client } from 'pg';

import { DisbursementSettingsService } from '../disbursement/disbursement-settings.service';
import { PrismaService } from '../prisma/prisma.service';
import { WiseQuoteService } from '../wise/services/wise-quote.service';
import { WiseStateMapper } from '../wise/services/wise-state.mapper';
import { WiseApiError, type WiseApiClient } from '../wise/wise-api.client';
import type { WiseConfig } from '../wise/wise.config';

import { ResellerAdminService } from './reseller-admin.service';
import { ResellerBonusService } from './reseller-bonus.service';
import { ResellerCompService } from './reseller-comp.service';
import { ResellerCronService } from './reseller-cron.service';
import { ResellerPayoutPlannerService } from './wise-payout/reseller-payout-planner.service';
import { ResellerWiseBatchService } from './wise-payout/reseller-wise-batch.service';
import { ResellerWiseReducer } from './wise-payout/reseller-wise.reducer';
import { ResellerWiseTransferService } from './wise-payout/reseller-wise-transfer.service';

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
const HOUR = 3_600_000;
// every run works in its own far-future year, so month keys never collide with an earlier run
const YEAR = 2100 + randomInt(0, 800);
let seq = 0;
const uid = (kind: string): string => `${RUN}-${kind}-${++seq}`;

type Row = Record<string, unknown>;
let admin: Client;
let prisma: PrismaClient;
let planner: ResellerPayoutPlannerService;
let batches: ResellerWiseBatchService;
let reducer: ResellerWiseReducer;
let bonus: ResellerBonusService;
let adminSvc: ResellerAdminService;
let cron: ResellerCronService;

/** The stand-in for Wise: records every call; `failTransfer` fails the next create for an account. */
const wise = {
  calls: [] as Array<{ path: string; method: string; body: unknown }>,
  failTransfer: null as null | { account: number; error: Error },
  onTransferCreate: null as null | ((account: number) => Promise<void>),
  transferIds: new Map<string, number>(),
  nextTransferId: 1_000_000 + randomInt(0, 1_000_000_000),
  quoteRate: 36,
  /** What a batch group reports; a cancel request is answered with this when it is set. */
  groupStatus: null as string | null,
};

const wiseClient = {
  request: async (
    path: string,
    options: { method?: string; body?: Record<string, unknown> } = {}
  ): Promise<unknown> => {
    const method = options.method ?? 'GET';
    wise.calls.push({ path, method, body: options.body });
    if (path.endsWith('/quotes')) {
      const source = options.body?.['sourceAmount'] as number | undefined;
      const target = options.body?.['targetAmount'] as number | undefined;
      return {
        id: uid('quote'),
        sourceCurrency: 'USD',
        targetCurrency: options.body?.['targetCurrency'],
        sourceAmount: source ?? target,
        targetAmount: target ?? (source as number) * wise.quoteRate,
        rate: wise.quoteRate,
        paymentOptions: [{ fee: { total: 0.5 } }],
      };
    }
    if (path.endsWith('/batch-groups') && method === 'POST') {
      return { id: uid('group'), version: 0 };
    }
    if (path.endsWith('/transfers')) {
      const account = options.body?.['targetAccount'] as number;
      if (wise.onTransferCreate) await wise.onTransferCreate(account);
      const key = options.body?.['customerTransactionId'] as string;
      // Wise's idempotency: one customerTransactionId, one transfer
      const id = wise.transferIds.get(key) ?? ++wise.nextTransferId;
      wise.transferIds.set(key, id);
      if (wise.failTransfer?.account === account) {
        const { error } = wise.failTransfer;
        wise.failTransfer = null;
        throw error;
      }
      return { id };
    }
    if (method === 'GET') return { version: 3, status: wise.groupStatus };
    return {
      version: 4,
      status: wise.groupStatus ?? options.body?.['status'],
      payInDetails: [{ type: 'bank_transfer' }],
    };
  },
};

const param = (v: unknown): unknown =>
  v instanceof Date
    ? v.toISOString()
    : v !== null && typeof v === 'object'
      ? JSON.stringify(v)
      : v;

async function insert(table: string, row: Row): Promise<Row> {
  const keys = Object.keys(row);
  const sql = `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys
    .map((_, i) => `$${i + 1}`)
    .join(', ')}) RETURNING *`;
  return (
    await admin.query(
      sql,
      keys.map((k) => param(row[k]))
    )
  ).rows[0] as Row;
}

async function rows(sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await admin.query(sql, params.map(param))).rows as Row[];
}

async function one(sql: string, params: unknown[] = []): Promise<Row> {
  return (await rows(sql, params))[0] as Row;
}

/** `now` for a scenario: the 5th of a month of this run's year, 02:00 UTC. */
const fifth = (month: number): Date =>
  new Date(Date.UTC(YEAR, month - 1, 5, 2, 0, 0));
/** Approved in the month before `fifth(month)`. */
const lastMonth = (month: number): Date =>
  new Date(Date.UTC(YEAR, month - 2, 15));

interface World {
  userId: string;
  resellerId: string;
  contractId: string;
}

async function world(
  over: {
    tax?: string;
    contract?: Row;
    status?: string;
    endDate?: Date;
    recipient?: Row | null;
    payoutMethod?: string;
  } = {}
): Promise<World> {
  const userId = uid('user');
  await insert('User', {
    id: userId,
    email: `${userId}@example.test`,
    updatedAt: new Date(),
  });
  const resellerId = uid('prof');
  await insert('ResellerProfile', {
    id: resellerId,
    userId,
    partnerHandle: `P${RUN}${++seq}`.toUpperCase().slice(0, 12),
    fullLegalName: 'Test Creator',
    country: 'TH',
    primaryChannelUrl: 'https://example.test/c',
    primaryPlatform: 'TIKTOK',
    contactEmail: 'creator@example.test',
    messagingChannel: 'LINE',
    messagingHandle: '@c',
    utmUrl: 'https://davintrade.com/?utm_source=t',
    payoutMethod: over.payoutMethod ?? 'WISE',
    taxDocStatus: over.tax ?? 'VERIFIED',
    status: 'ACTIVE',
    createdBy: 'admin-1',
    updatedAt: new Date(),
  });
  const contractId = uid('ctr');
  await insert('ResellerContract', {
    id: contractId,
    contractNumber: uid('DT-RSL'),
    resellerId,
    startDate: new Date('2026-01-01T00:00:00Z'),
    endDate: over.endDate ?? new Date(Date.UTC(YEAR + 5, 0, 1)),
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
    bonusGeoMode: 'VIEWS_ONLY',
    bonusGeoPlatforms: [],
    viewBonusGraceDays: 7,
    bonusPayoutTerms: 'MONTHLY_5TH_BY_10TH',
    bonusEvidenceMode: 'VIDEO_RECORDING',
    bonusMinPayoutUsd: '15.00',
    eligibleCountries: ['TH'],
    governingJurisdiction: 'Test',
    localCourtVenue: 'Test',
    agreementTemplateVersion: 'v3.3',
    agreementLanguage: 'EN',
    scheduleASha256: 'a'.repeat(64),
    createdBy: 'admin-1',
    updatedAt: new Date(),
    ...over.contract,
  });
  await admin.query(
    `UPDATE "ResellerContract" SET "signedAt" = now(), "signedDocumentKey" = 'reseller-contracts/x/y.pdf', "status" = 'ACTIVE' WHERE "id" = $1`,
    [contractId]
  );
  if (over.status && over.status !== 'ACTIVE') {
    await admin.query(
      `UPDATE "ResellerContract" SET "status" = $2 WHERE "id" = $1`,
      [contractId, over.status]
    );
  }
  if (over.recipient !== null) {
    await insert('ResellerWiseRecipient', {
      id: uid('rcp'),
      resellerId,
      wiseRecipientId: String(randomInt(1, 2 ** 40)),
      wiseProfileId: '1',
      accountHolderName: 'Test Creator',
      targetCurrency: 'THB',
      recipientCountry: 'TH',
      legalType: 'PRIVATE',
      requirementsType: 'thailand',
      status: 'ACTIVE',
      updatedAt: new Date(),
      ...over.recipient,
    });
  }
  return { userId, resellerId, contractId };
}

async function claim(
  w: World,
  month: number,
  usd: string,
  over: Row = {}
): Promise<string> {
  const videoId = uid('vid');
  await insert('ResellerVideoSubmission', {
    id: videoId,
    resellerId: w.resellerId,
    contractId: w.contractId,
    platform: 'TIKTOK',
    title: 'Test video',
    updatedAt: new Date(),
  });
  const id = uid('clm');
  await insert('ResellerViewBonusClaim', {
    id,
    videoSubmissionId: videoId,
    resellerId: w.resellerId,
    contractId: w.contractId,
    analyticsCapturedAt: new Date(),
    screenshotKey: `reseller-analytics/${id}/a.png`,
    screenshotSha256: uid('sha').padEnd(64, '0'),
    reportedOrganicViews: 10_000,
    verifiedOrganicViews: 10_000,
    botCheckPassed: true,
    calculatedBonusUsd: usd,
    ratePer1kUsd: '1.50',
    capUsd: '30.00',
    bonusGeoMode: 'VIEWS_ONLY',
    status: 'APPROVED',
    reviewedBy: 'admin-1',
    reviewedAt: lastMonth(month),
    payoutDueAt: new Date(Date.UTC(YEAR, month - 1, 10)),
    updatedAt: new Date(),
    ...over,
  });
  return id;
}

const claimRow = (id: string): Promise<Row> =>
  one(`SELECT * FROM "ResellerViewBonusClaim" WHERE "id" = $1`, [id]);

const itemOf = (resellerId: string): Promise<Row> =>
  one(
    `SELECT i.*, b."id" AS "bId" FROM "ResellerPayoutItem" i JOIN "ResellerPayoutBatch" b ON b."id" = i."batchId"
      WHERE i."resellerId" = $1 ORDER BY i."createdAt" DESC LIMIT 1`,
    [resellerId]
  );

const transferOf = (itemId: unknown): Promise<Row> =>
  one(`SELECT * FROM "ResellerWiseTransfer" WHERE "payoutItemId" = $1`, [
    itemId,
  ]);

const wiseAccountOf = async (resellerId: string): Promise<number> =>
  Number(
    (
      await one(
        `SELECT "wiseRecipientId" FROM "ResellerWiseRecipient" WHERE "resellerId" = $1`,
        [resellerId]
      )
    )['wiseRecipientId']
  );

/** Delivers one Wise webhook through the reducer, as the processor would. */
async function deliver(
  wiseTransferId: unknown,
  state: string,
  occurredAt: Date
): Promise<Row> {
  const event = await prisma.wiseWebhookEvent.create({
    data: {
      deliveryId: uid('delivery'),
      eventType: 'transfers#state-change',
      payload: {
        data: {
          resource: { id: Number(wiseTransferId), type: 'transfer' },
          current_state: state,
          occurred_at: occurredAt.toISOString(),
        },
      },
    },
  });
  await expect(reducer.handle(event)).resolves.toBe(true);
  return one(`SELECT * FROM "WiseWebhookEvent" WHERE "id" = $1`, [event.id]);
}

/** Cron, prepare, complete, mark funded: the batch holding this reseller, up to "waiting on Wise". */
async function fundedBatch(month: number, w: World): Promise<Row> {
  const created = await planner.createBatch({ now: fifth(month) });
  expect(['created', 'exists']).toContain(created.outcome);
  const item = await itemOf(w.resellerId);
  const batchId = item['bId'] as string;
  await batches.prepare(batchId);
  await batches.complete(batchId, 'admin-9');
  await batches.markFunded(batchId, {
    fundedAt: new Date(),
    adminId: 'admin-9',
  });
  return itemOf(w.resellerId);
}

suite('View Bonus v2 M4 monthly Wise payouts on a real PostgreSQL', () => {
  const previousFlag = process.env['RESELLER_WISE_PAYOUT_ENABLED'];

  beforeAll(async () => {
    process.env['RESELLER_WISE_PAYOUT_ENABLED'] = 'true';
    admin = new Client({ connectionString: URL });
    await admin.connect();
    const query = admin.query.bind(admin) as (
      ...a: unknown[]
    ) => Promise<unknown>;
    (admin as unknown as { query: unknown }).query = (
      sql: unknown,
      params?: unknown[]
    ) =>
      query(
        sql,
        params?.map((p) => (p instanceof Date ? p.toISOString() : p))
      );
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: MONEY_URL }),
    });
    const db = prisma as unknown as PrismaService;
    const config = { profileId: '1' } as WiseConfig;
    const client = wiseClient as unknown as WiseApiClient;
    planner = new ResellerPayoutPlannerService(db);
    batches = new ResellerWiseBatchService(
      db,
      client,
      config,
      new WiseQuoteService(client, config),
      new ResellerWiseTransferService(db, client, config)
    );
    reducer = new ResellerWiseReducer(db, new WiseStateMapper());
    bonus = new ResellerBonusService(db);
    const comp = new ResellerCompService({
      recordInTransaction: async () => undefined,
    } as never);
    adminSvc = new ResellerAdminService(db, comp);
    cron = new ResellerCronService(db, comp);
  }, 60_000);

  afterAll(async () => {
    if (previousFlag === undefined) {
      delete process.env['RESELLER_WISE_PAYOUT_ENABLED'];
    } else {
      process.env['RESELLER_WISE_PAYOUT_ENABLED'] = previousFlag;
    }
    await prisma?.$disconnect();
    await admin?.end();
  });

  it('money_svc may SELECT / INSERT / UPDATE the payout tables and nothing more', async () => {
    const money = new Client({ connectionString: MONEY_URL });
    await money.connect();
    const code = async (sql: string): Promise<string> => {
      try {
        await money.query(sql);
        return 'ok';
      } catch (error) {
        return (error as { code?: string }).code ?? 'unknown';
      }
    };
    for (const table of [
      'ResellerWiseRecipient',
      'ResellerPayoutBatch',
      'ResellerPayoutItem',
      'ResellerWiseTransfer',
    ]) {
      expect(await code(`SELECT 1 FROM "${table}" LIMIT 1`)).toBe('ok');
      expect(await code(`DELETE FROM "${table}"`)).toBe('42501');
      expect(await code(`TRUNCATE "${table}" CASCADE`)).toBe('42501');
    }
    for (const table of [
      'ResellerVideoSubmission',
      'ResellerBonusAiReview',
      'ResellerPlatformConnection',
    ]) {
      expect(await code(`SELECT 1 FROM "${table}" LIMIT 1`)).toBe('42501');
    }
    await money.end();
  });

  it('gates before linking: tax, recipient, 72-hour hold and the minimum leave claims unlinked; the sweep waives the minimum', async () => {
    const now = fifth(2);
    const paid = await world();
    await claim(paid, 2, '10.00');
    await claim(paid, 2, '8.00');
    const noTax = await world({ tax: 'PENDING' });
    const noTaxClaim = await claim(noTax, 2, '20.00');
    const noRecipient = await world({ recipient: null });
    await claim(noRecipient, 2, '20.00');
    const changed = await world({
      recipient: { detailsChangedAt: new Date(now.getTime() - HOUR) },
    });
    await claim(changed, 2, '20.00');
    const small = await world();
    const smallClaim = await claim(small, 2, '14.99');
    const over = await world({
      status: 'EXPIRED',
      endDate: new Date(now.getTime() - 60 * DAY),
    });
    await claim(over, 2, '3.00');
    // contract over, but a claim window (endDate + 30 + 7) may still be open
    const stillOpen = await world({
      status: 'EXPIRED',
      endDate: new Date(now.getTime() - 20 * DAY),
    });
    await claim(stillOpen, 2, '3.00');
    const usdt = await world({ payoutMethod: 'USDT_TRC20' });
    const usdtClaim = await claim(usdt, 2, '25.00');
    const notYet = await world();
    const notYetClaim = await claim(notYet, 2, '25.00', {
      reviewedAt: new Date(Date.UTC(YEAR, 1, 2)),
    });

    const plan = await planner.plan(now);
    const planned = new Map(plan.payouts.map((p) => [p.resellerId, p]));
    const held = new Map(plan.held.map((h) => [h.resellerId, h.reason]));
    expect(planned.get(paid.resellerId)?.amountCents).toBe(1800);
    expect(planned.get(over.resellerId)?.finalSweep).toBe(true);
    expect(held.get(noTax.resellerId)).toBe('HELD_TAX_DOC');
    expect(held.get(noRecipient.resellerId)).toBe('HELD_NO_RECIPIENT');
    expect(held.get(changed.resellerId)).toBe('HELD_BANK_CHANGE_72H');
    expect(held.get(small.resellerId)).toBe('ROLLED_OVER_BELOW_MIN');
    expect(held.get(stillOpen.resellerId)).toBe('ROLLED_OVER_BELOW_MIN');
    expect(planned.has(usdt.resellerId)).toBe(false);
    expect(planned.has(notYet.resellerId)).toBe(false);

    const created = await planner.createBatch({ now });
    expect(created.outcome).toBe('created');
    for (const id of [noTaxClaim, smallClaim, usdtClaim, notYetClaim]) {
      expect((await claimRow(id))['payoutItemId']).toBeNull();
    }
    expect((await itemOf(paid.resellerId))['amountUsd']).toBe('18.00');

    // one batch per month, in the database too (R16)
    await expect(planner.createBatch({ now })).resolves.toMatchObject({
      outcome: 'exists',
    });
    await expect(
      admin.query(
        `INSERT INTO "ResellerPayoutBatch" ("id","batchNumber","periodKey","method","status","totalUsd","itemCount","createdBy","updatedAt")
         SELECT $1, $1, "periodKey", "method", 'DRAFT', 1, 1, 'x', now() FROM "ResellerPayoutBatch" WHERE "id" = $2`,
        [uid('dup'), (created as { batchId: string }).batchId]
      )
    ).rejects.toMatchObject({ code: '23505' });

    // the held claim is picked up next month once the tax document is verified
    await admin.query(
      `UPDATE "ResellerProfile" SET "taxDocStatus" = 'VERIFIED' WHERE "id" = $1`,
      [noTax.resellerId]
    );
    const next = await planner.plan(fifth(3));
    expect(next.payouts.map((p) => p.resellerId)).toContain(noTax.resellerId);
  }, 60_000);

  it('pays one transfer across several claims (R5), once, in one transaction; replays change nothing', async () => {
    const w = await world();
    const first = await claim(w, 4, '10.00');
    const second = await claim(w, 4, '9.50');
    const item = await fundedBatch(4, w);
    expect(item['status']).toBe('PROCESSING');
    const transfer = await transferOf(item['id']);
    const wiseId = transfer['wiseTransferId'];

    // while batched: no manual PAY or REJECT, and a breach leaves the claim alone (R6)
    await expect(
      bonus.decideBonusClaim({
        claimId: first,
        adminId: 'admin-9',
        action: 'REJECT',
        rejectReason: 'x',
      })
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'CLAIM_IN_PAYOUT_BATCH' }),
    });
    const breach = await adminSvc.terminateForBreach({
      contractId: w.contractId,
      adminId: 'admin-9',
      reason: 'test breach while a transfer is moving',
      revokeUnredeemedActive: false,
    });
    expect(breach.bonusClaimsInPayout).toBe(2);
    expect((await claimRow(first))['status']).toBe('APPROVED');

    const sentAt = new Date();
    await deliver(wiseId, 'outgoing_payment_sent', sentAt);
    for (const id of [first, second]) {
      const paid = await claimRow(id);
      expect(paid['status']).toBe('PAID');
      expect(paid['payoutMethod']).toBe('WISE');
      expect(paid['payoutReference']).toBe(wiseId);
    }
    expect((await itemOf(w.resellerId))['status']).toBe('PAID');

    const replay = await deliver(wiseId, 'outgoing_payment_sent', sentAt);
    expect(replay['skippedReason']).toBe('stale-order');
    await deliver(
      wiseId,
      'outgoing_payment_sent',
      new Date(sentAt.getTime() + 1000)
    );
    const audits = await rows(
      `SELECT 1 FROM "ResellerAuditLog" WHERE "resellerId" = $1 AND "action" = 'BONUS_CLAIM_PAID'`,
      [w.resellerId]
    );
    expect(audits).toHaveLength(2);
  }, 60_000);

  it('a bounce after payment returns the claims, holds the reseller, and a re-delivery pays them again', async () => {
    const w = await world();
    const id = await claim(w, 5, '20.00');
    const item = await fundedBatch(5, w);
    const wiseId = (await transferOf(item['id']))['wiseTransferId'];
    const t0 = Date.now();
    await deliver(wiseId, 'outgoing_payment_sent', new Date(t0));
    await deliver(wiseId, 'bounced_back', new Date(t0 + 1000));

    let row = await claimRow(id);
    expect(row).toMatchObject({
      status: 'APPROVED',
      payoutItemId: null,
      paidAt: null,
      payoutReference: null,
    });
    expect((await itemOf(w.resellerId))['status']).toBe('REVERSED');
    const plan = await planner.plan(fifth(6));
    expect(plan.held.find((h) => h.resellerId === w.resellerId)?.reason).toBe(
      'HELD_BOUNCE_UNRESOLVED'
    );
    await expect(
      bonus.decideBonusClaim({
        claimId: id,
        adminId: 'admin-9',
        action: 'PAY',
        payoutMethod: 'WISE',
        payoutReference: uid('manual'),
        paidAt: new Date(),
      })
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'PAYOUT_BOUNCE_UNRESOLVED' }),
    });

    // Wise delivers after all
    await deliver(wiseId, 'outgoing_payment_sent', new Date(t0 + 2000));
    row = await claimRow(id);
    expect(row).toMatchObject({
      status: 'PAID',
      payoutItemId: item['id'],
      payoutReference: wiseId,
    });
  }, 60_000);

  it('a refund returns the claims to APPROVED for a later batch; a cancellation before payment releases them', async () => {
    const refunded = await world();
    const refundedClaim = await claim(refunded, 7, '20.00');
    const cancelled = await world();
    const cancelledClaim = await claim(cancelled, 7, '20.00');
    const item = await fundedBatch(7, refunded);
    const t0 = Date.now();
    const refundedWiseId = (await transferOf(item['id']))['wiseTransferId'];
    await deliver(refundedWiseId, 'outgoing_payment_sent', new Date(t0));
    await deliver(refundedWiseId, 'funds_refunded', new Date(t0 + 1000));
    expect((await claimRow(refundedClaim))['status']).toBe('APPROVED');
    expect((await itemOf(refunded.resellerId))['status']).toBe('FAILED');

    const other = await itemOf(cancelled.resellerId);
    const otherWiseId = (await transferOf(other['id']))['wiseTransferId'];
    await deliver(otherWiseId, 'cancelled', new Date(t0));
    expect(await claimRow(cancelledClaim)).toMatchObject({
      status: 'APPROVED',
      payoutItemId: null,
    });
    const plan = await planner.plan(fifth(8));
    const planned = plan.payouts.map((p) => p.resellerId);
    expect(planned).toEqual(
      expect.arrayContaining([refunded.resellerId, cancelled.resellerId])
    );
  }, 60_000);

  it('resumes a lost transfer call with the same key and the fresh quote (R20); complete waits for it', async () => {
    const w = await world();
    const id = await claim(w, 9, '20.00');
    await planner.createBatch({ now: fifth(9) });
    const item = await itemOf(w.resellerId);
    const batchId = item['bId'] as string;

    const account = await wiseAccountOf(w.resellerId);
    wise.failTransfer = { account, error: new Error('socket timeout') };
    const first = await batches.prepare(batchId);
    expect(first.failures.map((f) => f.resellerId)).toContain(w.resellerId);
    const placeholder = await transferOf(item['id']);
    expect(placeholder['wiseTransferId']).toBe(
      placeholder['customerTransactionId']
    );
    await expect(batches.complete(batchId, 'admin-9')).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'PAYOUT_TRANSFER_UNRESOLVED',
      }),
    });

    wise.quoteRate = 37;
    let atCallTime: Row | undefined;
    wise.onTransferCreate = async (target) => {
      if (target === account) atCallTime = await transferOf(item['id']);
    };
    await batches.prepare(batchId);
    wise.onTransferCreate = null;
    wise.quoteRate = 36;
    const resumed = await transferOf(item['id']);
    expect(resumed['customerTransactionId']).toBe(
      placeholder['customerTransactionId']
    );
    expect(resumed['wiseQuoteId']).not.toBe(placeholder['wiseQuoteId']);
    expect(atCallTime?.['wiseQuoteId']).toBe(resumed['wiseQuoteId']);
    expect(Number(atCallTime?.['rate'])).toBe(37);
    expect(resumed['wiseTransferId']).not.toBe(
      resumed['customerTransactionId']
    );
    expect((await claimRow(id))['payoutItemId']).toBe(item['id']);
  }, 60_000);

  it('a refused transfer is released on complete; cancel releases everything before funding only', async () => {
    const refused = await world();
    const refusedClaim = await claim(refused, 10, '20.00');
    const fine = await world();
    const fineClaim = await claim(fine, 10, '20.00');
    await planner.createBatch({ now: fifth(10) });
    const item = await itemOf(refused.resellerId);
    const batchId = item['bId'] as string;
    wise.failTransfer = {
      account: await wiseAccountOf(refused.resellerId),
      error: new WiseApiError('bad recipient', 422),
    };
    await batches.prepare(batchId);
    await batches.complete(batchId, 'admin-9');
    expect((await claimRow(refusedClaim))['payoutItemId']).toBeNull();
    expect((await itemOf(refused.resellerId))['status']).toBe('CANCELLED');

    await batches.cancel(batchId, 'admin-9');
    expect((await claimRow(fineClaim))['payoutItemId']).toBeNull();
    await expect(
      batches.markFunded(batchId, {
        fundedAt: new Date(),
        adminId: 'admin-9',
      })
    ).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'PAYOUT_BATCH_STATE_INVALID',
      }),
    });
  }, 60_000);

  it('the cron does nothing while payouts are paused or the feature is off', async () => {
    const w = await world();
    await claim(w, 11, '20.00');
    await admin.query(
      `INSERT INTO "SystemConfig" ("id","key","value","valueType","category","updatedAt")
       VALUES ($1,'disbursement_enabled','false','boolean','disbursement',now())
       ON CONFLICT ("key") DO UPDATE SET "value" = 'false'`,
      [uid('cfg')]
    );
    try {
      await expect(
        new DisbursementSettingsService(
          prisma as unknown as PrismaService
        ).get()
      ).resolves.toMatchObject({ effectiveEnabled: false });
      await expect(
        cron.createResellerBonusPayoutBatch(fifth(11))
      ).resolves.toEqual({ outcome: 'paused' });
    } finally {
      await admin.query(
        `UPDATE "SystemConfig" SET "value" = 'true' WHERE "key" = 'disbursement_enabled'`
      );
    }
    process.env['RESELLER_WISE_PAYOUT_ENABLED'] = 'false';
    await expect(
      cron.createResellerBonusPayoutBatch(fifth(11))
    ).resolves.toEqual({ outcome: 'disabled' });
    process.env['RESELLER_WISE_PAYOUT_ENABLED'] = 'true';
    await expect(
      cron.createResellerBonusPayoutBatch(fifth(11))
    ).resolves.toMatchObject({ outcome: 'created' });
  }, 60_000);

  it('keeps the claims while Wise is still cancelling the group, and releases them once it has', async () => {
    const w = await world();
    const claimId = await claim(w, 12, '20.00');
    await planner.createBatch({ now: fifth(12) });
    const item = await itemOf(w.resellerId);
    const batchId = item['bId'] as string;
    await batches.prepare(batchId);
    await batches.complete(batchId, 'admin-9');
    const batchRow = (): Promise<Row> =>
      one(`SELECT * FROM "ResellerPayoutBatch" WHERE "id" = $1`, [batchId]);
    const pending = {
      response: expect.objectContaining({
        code: 'PAYOUT_BATCH_CANCEL_PENDING',
      }),
    };

    wise.groupStatus = 'PROCESSING_CANCEL';
    try {
      await expect(batches.cancel(batchId, 'admin-9')).rejects.toMatchObject(
        pending
      );
      expect((await claimRow(claimId))['payoutItemId']).toBe(item['id']);
      expect(await batchRow()).toMatchObject({
        status: 'AWAITING_MANUAL_FUNDING',
        cancelledAt: expect.any(Date),
      });
      await expect(
        batches.markFunded(batchId, {
          fundedAt: new Date(),
          adminId: 'admin-9',
        })
      ).rejects.toMatchObject(pending);

      wise.groupStatus = 'CANCELLED';
      await batches.cancel(batchId, 'admin-9');
    } finally {
      wise.groupStatus = null;
    }
    expect((await claimRow(claimId))['payoutItemId']).toBeNull();
    expect((await batchRow())['status']).toBe('CANCELLED');
  }, 60_000);
});
