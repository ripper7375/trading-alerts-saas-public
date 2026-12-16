/**
 * Reseller Milestone 3 against a REAL PostgreSQL, connected as the least-privilege `money_svc`
 * role (the Milestone 1 tables, triggers and CHECKs are all in force).
 *
 * What it proves that the unit specs cannot:
 *  - the grant migration is enough: the real services run (confirm, refund, breach, reveal, both
 *    crons) as `money_svc` with ONLY those grants, and are denied what they must not do
 *    (no INSERT on ResellerCode / ResellerSettlement, no DELETE, no ResellerCodeBatch);
 *  - confirm unlocks atomically through `reseller_code_guard` (needs a CONFIRMED settlement at the
 *    same unit price) and a short unlock rolls the CONFIRMED update back;
 *  - the conditional RESELLER_COMP downgrade only touches the comp row (a paid plan is safe);
 *  - the crons finish contracts, hand over to a renewal, serve the deleted-owner notice and reclaim
 *    stale stock without touching funded codes;
 *  - the retention migration lets exactly one more UPDATE through the append-only trigger.
 *
 * SKIPPED unless both are set (see __tests__/lib/reseller/reseller-migration.pg.spec.ts for the
 * scratch-cluster recipe; apply the monolith schema DDL, the hand-written part of the Milestone 1
 * migration and create the role `money_svc` WITH LOGIN, granting it the tables it already holds in
 * production: "User", "Subscription", "OutboxEvent"):
 *   CYCLE_PG_URL         postgres URL of a localhost / 127.0.0.1 superuser connection
 *   CYCLE_PG_ALLOW_WIPE  "yes" (it INSERTS rows tagged with a random run id; it never deletes)
 *   CYCLE_PG_MONEY_URL   (optional) the money_svc URL; defaults to the same host with user money_svc
 *
 * Run: npx jest src/reseller/reseller.pg.spec.ts --runInBand --testRegex 'reseller.pg.spec.ts$'
 */

import { randomBytes } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Client } from 'pg';

import { encryptPaymentDetails } from '../common/payment-details-crypto';
import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';

import { ResellerAdminService } from './reseller-admin.service';
import { ResellerCompService } from './reseller-comp.service';
import { ResellerCronService } from './reseller-cron.service';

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
let cron: ResellerCronService;
let seq = 0;
const uid = (kind: string): string => `${RUN}-${kind}-${++seq}`;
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

async function one(sql: string, params: unknown[] = []): Promise<Row> {
  return (await admin.query(sql, params)).rows[0] as Row;
}

function codeValue(handle: string): string {
  let tail = '';
  for (let i = 0; i < 10; i++)
    tail += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return `DAVIN-${handle}-${tail}`;
}

interface World {
  userId: string;
  resellerId: string;
  contractId: string;
  batchId: string;
  handle: string;
  subId: string | null;
}

/** A creator with an ACTIVE contract, a comp PRO plan and a batch. */
async function world(
  over: {
    contract?: Row;
    comp?: boolean;
    deleted?: boolean;
    endDate?: Date;
    payout?: boolean;
  } = {}
): Promise<World> {
  const userId = uid('user');
  const handle = `W${RUN}${++seq}`.toUpperCase().slice(0, 12);
  await insert('User', {
    id: userId,
    email: `${userId}@example.test`,
    tier: over.comp === false ? 'FREE' : 'PRO',
    updatedAt: NOW,
    ...(over.deleted ? { deletedAt: NOW } : {}),
  });
  const profile = await insert('ResellerProfile', {
    id: uid('prof'),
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
    ...(over.payout
      ? {
          payoutDetailsEncrypted: encryptPaymentDetails({
            account: 'pay@example.test',
          }),
        }
      : {}),
  });
  const contractId = uid('ctr');
  await insert('ResellerContract', {
    id: contractId,
    contractNumber: uid('DT-RSL'),
    resellerId: profile['id'],
    startDate: LONG_AGO,
    endDate: over.endDate ?? FUTURE,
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
    eligibleCountries: ['TH'],
    governingJurisdiction: 'Test',
    localCourtVenue: 'Test',
    agreementTemplateVersion: 'v3.1',
    agreementLanguage: 'EN',
    scheduleASha256: 'a'.repeat(64),
    createdBy: 'admin-1',
    updatedAt: NOW,
    ...over.contract,
  });
  await admin.query(
    `UPDATE "ResellerContract" SET "signedAt" = $2, "signedDocumentKey" = 'reseller-contracts/x/y.pdf', "status" = 'ACTIVE' WHERE "id" = $1`,
    [contractId, LONG_AGO]
  );
  const batch = await insert('ResellerCodeBatch', {
    id: uid('batch'),
    resellerId: profile['id'],
    contractId,
    batchLabel: 'BATCH-01',
    codeCount: 5,
    issuedBy: 'admin-1',
  });
  let subId: string | null = null;
  if (over.comp !== false) {
    subId = uid('sub');
    await insert('Subscription', {
      id: subId,
      userId,
      amountUsd: 0,
      status: 'ACTIVE',
      planType: 'MONTHLY',
      billingProvider: 'RESELLER_COMP',
      prepaidReference: contractId,
      expiresAt: over.endDate ?? FUTURE,
      updatedAt: NOW,
    });
  }
  return {
    userId,
    resellerId: profile['id'] as string,
    contractId,
    batchId: batch['id'] as string,
    handle,
    subId,
  };
}

async function codes(w: World, n: number, over: Row = {}): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const row = await insert('ResellerCode', {
      id: uid('code'),
      code: codeValue(w.handle),
      sequenceLabel: `${w.handle}-${++seq}`,
      resellerId: w.resellerId,
      contractId: w.contractId,
      batchId: w.batchId,
      durationDays: 30,
      pendingExpiresAt: FUTURE,
      updatedAt: NOW,
      ...over,
    });
    ids.push(row['id'] as string);
  }
  return ids;
}

async function settlement(
  w: World,
  codeIds: string[],
  over: Row = {}
): Promise<string> {
  const id = uid('stl');
  await insert('ResellerSettlement', {
    id,
    reference: `RS${uid('r')}`,
    resellerId: w.resellerId,
    contractId: w.contractId,
    paymentMethod: 'SKRILL',
    externalTransactionRef: uid('tx'),
    codeCount: codeIds.length,
    unitWholesalePriceUsd: '8.00',
    totalAmountUsd: (8 * codeIds.length).toFixed(2),
    currency: 'USD',
    priceSource: 'CONTRACT_LOCKED',
    priceResolvedAt: NOW,
    updatedAt: NOW,
    ...over,
  });
  await admin.query(
    `UPDATE "ResellerCode" SET "settlementId" = $1 WHERE "id" = ANY($2)`,
    [id, codeIds]
  );
  return id;
}

const status = async (table: string, id: string): Promise<string> =>
  (await one(`SELECT "status" FROM "${table}" WHERE "id" = $1`, [id]))[
    'status'
  ] as string;

const confirmInput = (id: string, over: Record<string, unknown> = {}) => ({
  settlementId: id,
  adminId: 'admin-9',
  expectedUnitPriceUsd: 8,
  amountReceivedUsd: 40,
  paidAt: new Date(Date.now() - 3_600_000),
  receivedCurrency: 'USD',
  ...over,
});

suite('Reseller Milestone 3 on a real PostgreSQL, as money_svc', () => {
  beforeAll(async () => {
    admin = new Client({ connectionString: URL });
    await admin.connect();
    // `pg` writes a Date in the machine's LOCAL time, and the columns are `timestamp` without a
    // time zone (Prisma reads and writes UTC): send every Date as a UTC ISO string instead.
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

    // apply the two Milestone 3 migration FILES themselves (guarded DO block / CREATE OR REPLACE)
    const root = join(__dirname, '..', '..', '..', 'prisma', 'migrations');
    await admin.query(
      readFileSync(
        join(
          root,
          '20261216010000_grant_money_svc_reseller_m3',
          'migration.sql'
        ),
        'utf8'
      )
    );

    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: MONEY_URL }),
    });
    const outbox = new OutboxService();
    const comp = new ResellerCompService(outbox);
    adminSvc = new ResellerAdminService(
      prisma as unknown as PrismaService,
      comp
    );
    cron = new ResellerCronService(prisma as unknown as PrismaService, comp);
  });
  afterAll(async () => {
    await prisma?.$disconnect();
    await admin?.end();
  });

  describe('least-privilege grants (money_svc)', () => {
    const money = async (sql: string): Promise<string> => {
      const c = new Client({ connectionString: MONEY_URL });
      await c.connect();
      try {
        await c.query(sql);
        return 'ok';
      } catch (e) {
        return (e as { code?: string }).code ?? 'unknown';
      } finally {
        await c.end();
      }
    };

    it('grants exactly the M3 set on the five tables and nothing else', async () => {
      const { rows } = await admin.query(
        `SELECT table_name, privilege_type FROM information_schema.role_table_grants
          WHERE grantee = 'money_svc' AND table_name LIKE 'Reseller%' ORDER BY 1, 2`
      );
      expect(rows.map((r) => `${r.table_name}:${r.privilege_type}`)).toEqual([
        'ResellerAuditLog:INSERT',
        'ResellerAuditLog:SELECT',
        'ResellerCode:SELECT',
        'ResellerCode:UPDATE',
        'ResellerContract:SELECT',
        'ResellerContract:UPDATE',
        'ResellerProfile:SELECT',
        'ResellerSettlement:SELECT',
        'ResellerSettlement:UPDATE',
      ]);
    });

    it('is denied (42501) what it must not do', async () => {
      const denied = '42501';
      expect(await money(`SELECT 1 FROM "ResellerCodeBatch" LIMIT 1`)).toBe(
        denied
      );
      expect(
        await money(`SELECT 1 FROM "ResellerVideoSubmission" LIMIT 1`)
      ).toBe(denied);
      expect(
        await money(`SELECT 1 FROM "ResellerViewBonusClaim" LIMIT 1`)
      ).toBe(denied);
      expect(await money(`DELETE FROM "ResellerCode" WHERE false`)).toBe(
        denied
      );
      expect(await money(`DELETE FROM "ResellerContract" WHERE false`)).toBe(
        denied
      );
      expect(
        await money(`UPDATE "ResellerProfile" SET "notes" = 'x' WHERE false`)
      ).toBe(denied);
      expect(
        await money(`INSERT INTO "ResellerCode" ("id") VALUES ('x')`)
      ).toBe(denied);
      expect(
        await money(`INSERT INTO "ResellerSettlement" ("id") VALUES ('x')`)
      ).toBe(denied);
      expect(await money(`TRUNCATE "ResellerAuditLog"`)).toBe(denied);
    });

    it('can do what the services need', async () => {
      expect(await money(`SELECT 1 FROM "ResellerProfile" LIMIT 1`)).toBe('ok');
      expect(
        await money(
          `UPDATE "ResellerCode" SET "revokeReason" = 'x' WHERE false`
        )
      ).toBe('ok');
      expect(
        await money(`UPDATE "ResellerSettlement" SET "notes" = 'x' WHERE false`)
      ).toBe('ok');
    });
  });

  describe('confirmSettlement', () => {
    it('confirms and unlocks every bound code through the database guards', async () => {
      const w = await world();
      const ids = await codes(w, 5);
      const stl = await settlement(w, ids);

      await expect(
        adminSvc.confirmSettlement(confirmInput(stl))
      ).resolves.toEqual({
        settlementId: stl,
        status: 'CONFIRMED',
        unlockedCodes: 5,
      });
      expect(await status('ResellerSettlement', stl)).toBe('CONFIRMED');
      const rows = (
        await admin.query(
          `SELECT "status", "settledWholesalePriceUsd"::text AS p, "retailReferencePriceUsd"::text AS r, "unlockedBy", "unlockedAt" FROM "ResellerCode" WHERE "settlementId" = $1`,
          [stl]
        )
      ).rows;
      expect(rows).toHaveLength(5);
      for (const r of rows) {
        expect(r).toMatchObject({
          status: 'ACTIVE',
          p: '8.00',
          r: '20.00',
          unlockedBy: 'admin-9',
        });
        expect(r.unlockedAt).toBeInstanceOf(Date);
      }
      const audit = await one(
        `SELECT count(*)::int AS n FROM "ResellerAuditLog" WHERE "entityId" = $1 AND "action" = 'SETTLEMENT_CONFIRMED'`,
        [stl]
      );
      expect(audit['n']).toBe(1);
    });

    it('422 UNDERPAID leaves everything untouched; a repeat is 409', async () => {
      const w = await world();
      const ids = await codes(w, 5);
      const stl = await settlement(w, ids);
      await expect(
        adminSvc.confirmSettlement(
          confirmInput(stl, { amountReceivedUsd: 39.99 })
        )
      ).rejects.toMatchObject({ status: 422 });
      expect(await status('ResellerSettlement', stl)).toBe(
        'PENDING_VERIFICATION'
      );
      await adminSvc.confirmSettlement(confirmInput(stl));
      await expect(
        adminSvc.confirmSettlement(confirmInput(stl))
      ).rejects.toMatchObject({
        status: 409,
      });
    });

    it('rolls the CONFIRMED update back when one bound code is no longer unpaid', async () => {
      const w = await world();
      const ids = await codes(w, 5);
      const stl = await settlement(w, ids);
      await admin.query(
        `UPDATE "ResellerCode" SET "status" = 'REVOKED' WHERE "id" = $1`,
        [ids[0]]
      );

      await expect(
        adminSvc.confirmSettlement(confirmInput(stl))
      ).rejects.toMatchObject({
        status: 409,
        response: { code: 'UNLOCK_COUNT_MISMATCH' },
      });
      expect(await status('ResellerSettlement', stl)).toBe(
        'PENDING_VERIFICATION'
      );
      const active = await one(
        `SELECT count(*)::int AS n FROM "ResellerCode" WHERE "settlementId" = $1 AND "status" = 'ACTIVE'`,
        [stl]
      );
      expect(active['n']).toBe(0);
    });

    it('409 PRICE_CHANGED / CONTRACT_NOT_ACTIVE', async () => {
      const w = await world();
      const ids = await codes(w, 5);
      const stl = await settlement(w, ids);
      await expect(
        adminSvc.confirmSettlement(
          confirmInput(stl, { expectedUnitPriceUsd: 9 })
        )
      ).rejects.toMatchObject({ response: { code: 'PRICE_CHANGED' } });
      await admin.query(
        `UPDATE "ResellerContract" SET "status" = 'EXPIRED' WHERE "id" = $1`,
        [w.contractId]
      );
      await expect(
        adminSvc.confirmSettlement(confirmInput(stl))
      ).rejects.toMatchObject({
        response: { code: 'CONTRACT_NOT_ACTIVE' },
      });
    });
  });

  describe('refundSettlement', () => {
    it('refunds, revokes ACTIVE codes and keeps a REDEEMED code', async () => {
      const w = await world();
      const ids = await codes(w, 5);
      const stl = await settlement(w, ids);
      await adminSvc.confirmSettlement(confirmInput(stl));
      await admin.query(
        `UPDATE "ResellerCode" SET "status" = 'REDEEMED', "redeemedByUserId" = 'u', "redeemedAt" = now() WHERE "id" = $1`,
        [ids[0]]
      );

      // FRAUD is refused once a code was redeemed ...
      await expect(
        adminSvc.refundSettlement({
          settlementId: stl,
          adminId: 'a',
          reason: 'FRAUD',
          refundNotes: 'x',
        })
      ).rejects.toMatchObject({ response: { code: 'CODES_ALREADY_REDEEMED' } });
      expect(await status('ResellerSettlement', stl)).toBe('CONFIRMED');

      // ... a technical defect with evidence goes through
      const result = await adminSvc.refundSettlement({
        settlementId: stl,
        adminId: 'a',
        reason: 'TECHNICAL_DEFECT',
        refundNotes: 'Activation failed for the redeemer, ticket 4411 attached',
      });
      expect(result).toMatchObject({
        status: 'REFUNDED',
        revokedCodes: 4,
        redeemedCodesKept: 1,
      });
      expect(await status('ResellerCode', ids[0]!)).toBe('REDEEMED');
      expect(await status('ResellerCode', ids[1]!)).toBe('REVOKED');
    });
  });

  describe('terminateForBreach and the conditional comp downgrade', () => {
    it('terminates, revokes unfunded stock, cancels the comp plan, downgrades once, queues the event', async () => {
      const w = await world();
      const pending = await codes(w, 3);
      const funded = await codes(w, 2);
      const stl = await settlement(w, funded);
      await adminSvc.confirmSettlement(
        confirmInput(stl, { amountReceivedUsd: 16 })
      );

      const result = await adminSvc.terminateForBreach({
        contractId: w.contractId,
        adminId: 'adm',
        reason: 'Posted a profit guarantee',
        revokeUnredeemedActive: false,
      });
      expect(result).toMatchObject({
        revokedPendingCodes: 3,
        revokedActiveCodes: 0,
        compRevoked: true,
      });
      expect(await status('ResellerContract', w.contractId)).toBe(
        'TERMINATED_BREACH'
      );
      expect(await status('ResellerCode', pending[0]!)).toBe('REVOKED');
      expect(await status('ResellerCode', funded[0]!)).toBe('ACTIVE'); // funded stays
      expect(await status('Subscription', w.subId!)).toBe('CANCELED');
      expect(
        (
          await one(`SELECT "tier"::text AS t FROM "User" WHERE "id" = $1`, [
            w.userId,
          ])
        )['t']
      ).toBe('FREE');
      const ev = await one(
        `SELECT count(*)::int AS n FROM "OutboxEvent" WHERE "aggregateId" = $1 AND "eventType" = 'TIER_DOWNGRADED'`,
        [w.userId]
      );
      expect(ev['n']).toBe(1);
      expect(
        (
          await one(
            `SELECT "compProRevokedAt" IS NOT NULL AS r FROM "ResellerContract" WHERE "id" = $1`,
            [w.contractId]
          )
        )['r']
      ).toBe(true);
    });

    it('never downgrades a creator who has moved to a paid plan (no comp row for this contract)', async () => {
      const w = await world();
      await admin.query(
        `UPDATE "Subscription" SET "billingProvider" = 'STRIPE', "prepaidReference" = NULL, "stripeSubscriptionId" = $2 WHERE "id" = $1`,
        [w.subId, uid('sub_')]
      );
      const result = await adminSvc.terminateForBreach({
        contractId: w.contractId,
        adminId: 'adm',
        reason: 'Posted a profit guarantee',
        revokeUnredeemedActive: false,
      });
      expect(result.compRevoked).toBe(false);
      expect(await status('Subscription', w.subId!)).toBe('ACTIVE');
      expect(
        (
          await one(`SELECT "tier"::text AS t FROM "User" WHERE "id" = $1`, [
            w.userId,
          ])
        )['t']
      ).toBe('PRO');
    });

    it('the fraud override also revokes funded, unredeemed ACTIVE codes', async () => {
      const w = await world();
      const funded = await codes(w, 2);
      const stl = await settlement(w, funded);
      await adminSvc.confirmSettlement(
        confirmInput(stl, { amountReceivedUsd: 16 })
      );
      const result = await adminSvc.terminateForBreach({
        contractId: w.contractId,
        adminId: 'adm',
        reason: 'Fraudulent resale of codes',
        revokeUnredeemedActive: true,
      });
      expect(result.revokedActiveCodes).toBe(2);
    });

    it('parks a settlement that was waiting for verification', async () => {
      const w = await world();
      const ids = await codes(w, 2);
      const stl = await settlement(w, ids);
      await adminSvc.terminateForBreach({
        contractId: w.contractId,
        adminId: 'adm',
        reason: 'Posted a profit guarantee',
        revokeUnredeemedActive: false,
      });
      expect(await status('ResellerSettlement', stl)).toBe('NEEDS_REVIEW');
    });
  });

  describe('revealPayoutDetails', () => {
    it('decrypts for the admin and appends an audit row without the plaintext', async () => {
      const w = await world({ payout: true });
      await expect(
        adminSvc.revealPayoutDetails({
          resellerId: w.resellerId,
          adminId: 'adm',
        })
      ).resolves.toEqual({
        payoutMethod: 'SKRILL',
        details: { account: 'pay@example.test' },
      });
      const audit = await one(
        `SELECT "metadata"::text AS m FROM "ResellerAuditLog" WHERE "entityId" = $1 AND "action" = 'PAYOUT_DETAILS_REVEALED'`,
        [w.resellerId]
      );
      expect(audit['m']).not.toContain('pay@example.test');
    });
  });

  describe('expire-reseller-contracts', () => {
    it('expires an ended contract: revokes unpaid stock, keeps funded codes, ends the comp plan', async () => {
      const w = await world({ endDate: new Date(Date.now() - 1000) });
      const pending = await codes(w, 3);
      const result = await cron.expireResellerContracts();

      expect(result.errors).toEqual([]);
      expect(await status('ResellerContract', w.contractId)).toBe('EXPIRED');
      expect(await status('ResellerCode', pending[0]!)).toBe('REVOKED');
      expect(await status('Subscription', w.subId!)).toBe('CANCELED');
      expect(
        (
          await one(`SELECT "tier"::text AS t FROM "User" WHERE "id" = $1`, [
            w.userId,
          ])
        )['t']
      ).toBe('FREE');
    });

    it('hands over to a due renewal: comp plan re-pointed, creator stays PRO, no outbox downgrade', async () => {
      const w = await world({ endDate: new Date(Date.now() - 1000) });
      const renewalId = uid('ctr');
      await insert('ResellerContract', {
        id: renewalId,
        contractNumber: uid('DT-RSL'),
        resellerId: w.resellerId,
        startDate: new Date(Date.now() - 500),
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
        eligibleCountries: ['TH'],
        governingJurisdiction: 'Test',
        localCourtVenue: 'Test',
        agreementTemplateVersion: 'v3.1',
        agreementLanguage: 'EN',
        scheduleASha256: 'b'.repeat(64),
        renewedFromContractId: w.contractId,
        createdBy: 'admin-1',
        updatedAt: NOW,
      });
      await admin.query(
        `UPDATE "ResellerContract" SET "signedAt" = now(), "signedDocumentKey" = 'reseller-contracts/x/z.pdf', "status" = 'SCHEDULED' WHERE "id" = $1`,
        [renewalId]
      );

      const result = await cron.expireResellerContracts();
      expect(result.errors).toEqual([]);
      expect(await status('ResellerContract', w.contractId)).toBe('EXPIRED');
      expect(await status('ResellerContract', renewalId)).toBe('ACTIVE');
      const sub = await one(
        `SELECT "status", "prepaidReference", "expiresAt" FROM "Subscription" WHERE "id" = $1`,
        [w.subId]
      );
      expect(sub).toMatchObject({
        status: 'ACTIVE',
        prepaidReference: renewalId,
      });
      expect(
        (
          await one(`SELECT "tier"::text AS t FROM "User" WHERE "id" = $1`, [
            w.userId,
          ])
        )['t']
      ).toBe('PRO');
      const ev = await one(
        `SELECT count(*)::int AS n FROM "OutboxEvent" WHERE "aggregateId" = $1 AND "eventType" = 'TIER_DOWNGRADED'`,
        [w.userId]
      );
      expect(ev['n']).toBe(0);
    });

    it('finalizes a convenience termination only after the 7-day notice has run out', async () => {
      const w = await world();
      const notice = new Date(Date.now() - 8 * DAY);
      await admin.query(
        `UPDATE "ResellerContract" SET "terminationNoticeAt" = $2, "terminationEffectiveAt" = $3, "terminatingParty" = 'COMPANY' WHERE "id" = $1`,
        [w.contractId, notice, new Date(notice.getTime() + 7 * DAY)]
      );
      const result = await cron.expireResellerContracts();
      expect(result.errors).toEqual([]);
      expect(await status('ResellerContract', w.contractId)).toBe(
        'TERMINATED_CONVENIENCE'
      );
    });

    it('leaves a contract whose notice has NOT run out yet', async () => {
      const w = await world();
      await admin.query(
        `UPDATE "ResellerContract" SET "terminationNoticeAt" = now(), "terminationEffectiveAt" = now() + interval '7 days', "terminatingParty" = 'COMPANY' WHERE "id" = $1`,
        [w.contractId]
      );
      await cron.expireResellerContracts();
      expect(await status('ResellerContract', w.contractId)).toBe('ACTIVE');
    });

    it('serves the 7-day notice for a contract whose owner deleted their account (the CHECK is satisfied)', async () => {
      const w = await world({ deleted: true });
      const result = await cron.expireResellerContracts();
      expect(result.errors).toEqual([]);
      const row = await one(
        `SELECT "status", "terminatingParty", "terminationReason", ("terminationEffectiveAt" - "terminationNoticeAt") AS gap FROM "ResellerContract" WHERE "id" = $1`,
        [w.contractId]
      );
      expect(row).toMatchObject({
        status: 'ACTIVE',
        terminatingParty: 'RESELLER',
        terminationReason: 'ACCOUNT_DELETED',
      });
      expect(JSON.stringify(row['gap'])).toContain('7');
    });
  });

  describe('expire-pending-reseller-codes', () => {
    it('reclaims stale unfunded stock and leaves funded, fresh and in-flight codes alone', async () => {
      const w = await world();
      const stale = await codes(w, 3, { pendingExpiresAt: PAST });
      const fresh = await codes(w, 1);
      const funded = await codes(w, 2, { pendingExpiresAt: PAST });
      const stlFunded = await settlement(w, funded);
      await adminSvc.confirmSettlement(
        confirmInput(stlFunded, { amountReceivedUsd: 16 })
      );
      const inFlight = await codes(w, 2, { pendingExpiresAt: PAST });
      await settlement(w, inFlight);

      const result = await cron.expirePendingResellerCodes();
      expect(result.errors).toEqual([]);
      for (const id of stale)
        expect(await status('ResellerCode', id)).toBe('EXPIRED');
      expect(await status('ResellerCode', fresh[0]!)).toBe('PENDING_PAYMENT');
      for (const id of funded)
        expect(await status('ResellerCode', id)).toBe('ACTIVE'); // never expires
      for (const id of inFlight)
        expect(await status('ResellerCode', id)).toBe('PENDING_PAYMENT');
      const audit = await one(
        `SELECT count(*)::int AS n FROM "ResellerAuditLog" WHERE "entityId" = $1 AND "action" = 'CODES_EXPIRED'`,
        [w.contractId]
      );
      expect(audit['n']).toBe(1);
    });
  });

  describe('the audit-address retention migration', () => {
    const migration = readFileSync(
      join(
        __dirname,
        '..',
        '..',
        '..',
        'prisma',
        'migrations',
        '20261216020000_reseller_audit_ip_retention',
        'migration.sql'
      ),
      'utf8'
    );
    const SQLSTATE_RESTRICT = '23001';
    const sqlstate = async (
      sql: string,
      params: unknown[] = []
    ): Promise<string> => {
      try {
        await admin.query(sql, params);
        return 'ok';
      } catch (e) {
        return (e as { code?: string }).code ?? 'unknown';
      }
    };

    it('refuses the address purge before it is applied, allows ONLY value-to-NULL after', async () => {
      // start from the Milestone 1 function so the spec can be run again on the same database
      const m1 = readFileSync(
        join(
          __dirname,
          '..',
          '..',
          '..',
          'prisma',
          'migrations',
          '20261216000000_add_reseller_program_tables',
          'migration.sql'
        ),
        'utf8'
      ).replace(/\r\n/g, '\n');
      const original =
        /CREATE FUNCTION "reseller_audit_append_only"\(\)[\s\S]*?\n\$\$;/.exec(
          m1
        );
      expect(original).not.toBeNull();
      await admin.query(
        original![0].replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
      );

      const id = uid('aud');
      await insert('ResellerAuditLog', {
        id,
        actorId: 'a',
        actorRole: 'ADMIN',
        action: 'X',
        entityType: 'T',
        entityId: 'e',
        ipAddress: '203.0.113.9',
      });
      expect(
        await sqlstate(
          `UPDATE "ResellerAuditLog" SET "ipAddress" = NULL WHERE "id" = $1`,
          [id]
        )
      ).toBe(SQLSTATE_RESTRICT);

      await admin.query(migration);

      expect(
        await sqlstate(
          `UPDATE "ResellerAuditLog" SET "ipAddress" = NULL WHERE "id" = $1`,
          [id]
        )
      ).toBe('ok');
      // everything else stays refused
      expect(
        await sqlstate(
          `UPDATE "ResellerAuditLog" SET "action" = 'Y' WHERE "id" = $1`,
          [id]
        )
      ).toBe(SQLSTATE_RESTRICT);
      expect(
        await sqlstate(
          `UPDATE "ResellerAuditLog" SET "ipAddress" = '1.1.1.1' WHERE "id" = $1`,
          [id]
        )
      ).toBe(SQLSTATE_RESTRICT);
      expect(
        await sqlstate(`DELETE FROM "ResellerAuditLog" WHERE "id" = $1`, [id])
      ).toBe(SQLSTATE_RESTRICT);
      expect(await sqlstate(`TRUNCATE "ResellerAuditLog"`)).toBe(
        SQLSTATE_RESTRICT
      );

      const id2 = uid('aud');
      await insert('ResellerAuditLog', {
        id: id2,
        actorId: 'a',
        actorRole: 'ADMIN',
        action: 'X',
        entityType: 'T',
        entityId: 'e',
        ipAddress: '203.0.113.10',
      });
      // a combined change (address + action) is still refused
      expect(
        await sqlstate(
          `UPDATE "ResellerAuditLog" SET "ipAddress" = NULL, "action" = 'Z' WHERE "id" = $1`,
          [id2]
        )
      ).toBe(SQLSTATE_RESTRICT);
    });
  });
});
