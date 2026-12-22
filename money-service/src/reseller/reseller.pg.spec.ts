/**
 * Reseller Milestones 3 and 4 against a REAL PostgreSQL, connected as the least-privilege
 * `money_svc` role (the Milestone 1 tables, triggers and CHECKs are all in force).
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
 *  - the retention migration lets exactly one more UPDATE through the append-only trigger;
 *  - Milestone 4: the View Bonus decision (integer-cent bonus, geo / bot gate, W-8BEN gate,
 *    duplicate payout reference, atomic audit row) runs as `money_svc` holding only SELECT and
 *    UPDATE on "ResellerViewBonusClaim"; a breach holds unpaid claims; the SLA alert cron dedupes
 *    through "ReminderSend" and writes the audit row. money_svc never sees the video table.
 *
 * SKIPPED unless both are set (see __tests__/lib/reseller/reseller-migration.pg.spec.ts for the
 * scratch-cluster recipe; apply the monolith schema DDL, the hand-written part of the Milestone 1
 * migration and create the role `money_svc` WITH LOGIN, granting it the tables it already holds in
 * production: "User", "Subscription", "OutboxEvent", "ReminderSend"):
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
import { ResellerBonusService } from './reseller-bonus.service';
import { ResellerCompService } from './reseller-comp.service';
import { ResellerCheckoutService } from './reseller-checkout.service';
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

/** A draft video row (only so a claim has something to point at; money_svc never reads it). */
async function video(w: World): Promise<string> {
  const id = uid('vid');
  await insert('ResellerVideoSubmission', {
    id,
    resellerId: w.resellerId,
    contractId: w.contractId,
    platform: 'TIKTOK',
    title: 'Test video',
    updatedAt: NOW,
  });
  return id;
}

/** A Day-30 bonus claim stamped with the contract's rate and cap (the monolith does the same). */
async function claim(w: World, over: Row = {}): Promise<string> {
  const id = uid('clm');
  await insert('ResellerViewBonusClaim', {
    id,
    videoSubmissionId: await video(w),
    resellerId: w.resellerId,
    contractId: w.contractId,
    analyticsCapturedAt: NOW,
    screenshotKey: `reseller-analytics/${id}/aaaaaaaaaaaaaaaa.png`,
    screenshotSha256: uid('sha').padEnd(64, '0'),
    reportedOrganicViews: 10_000,
    ratePer1kUsd: '5.00',
    capUsd: '50.00',
    bonusGeoMode: 'VIEWS_AND_GEO',
    updatedAt: NOW,
    ...over,
  });
  return id;
}

const approveBonus = (id: string, over: Record<string, unknown> = {}) => ({
  claimId: id,
  adminId: 'admin-9',
  action: 'APPROVE' as const,
  verifiedOrganicViews: 7_400,
  targetGeoSharePct: 72.5,
  botCheckPassed: true,
  ...over,
});

const payBonus = (id: string, over: Record<string, unknown> = {}) => ({
  claimId: id,
  adminId: 'admin-9',
  action: 'PAY' as const,
  payoutMethod: 'WISE' as const,
  payoutReference: uid('wise'),
  paidAt: new Date(Date.now() - 3_600_000),
  ...over,
});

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

suite(
  'Reseller Milestones 3, 4 and 5 on a real PostgreSQL, as money_svc',
  () => {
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

      // apply the Milestone 3 and 4 migration FILES themselves (guarded DO block / CREATE OR REPLACE)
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
      await admin.query(
        readFileSync(
          join(
            root,
            '20261216030000_grant_money_svc_reseller_m4',
            'migration.sql'
          ),
          'utf8'
        )
      );
      await admin.query(
        readFileSync(
          join(
            root,
            '20261216040000_grant_money_svc_reseller_m5',
            'migration.sql'
          ),
          'utf8'
        )
      );

      // hardening 2026-12-21: the one column grant of the Step-Up payout-wallet endpoint
      await admin.query(
        readFileSync(
          join(
            root,
            '20261221010000_grant_money_svc_reseller_payout_wallet',
            'migration.sql'
          ),
          'utf8'
        )
      );

      // View Bonus v2 M1 changes tables (columns, the contract guard): apply its migration FILE
      // unless the database already has the whole history
      const { rows: applied } = await admin.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_name = 'ResellerContract' AND column_name = 'bonusPayoutTerms'`
      );
      if (applied.length === 0) {
        await admin.query(
          readFileSync(
            join(
              root,
              '20261222000000_reseller_view_bonus_v2_m1',
              'migration.sql'
            ),
            'utf8'
          )
        );
      }

      // View Bonus v2 M2: the claim's nullable views and the two monolith-only tables
      const { rows: evidenceApplied } = await admin.query(
        `SELECT 1 FROM information_schema.tables
          WHERE table_name = 'ResellerBonusAiReview'`
      );
      if (evidenceApplied.length === 0) {
        await admin.query(
          readFileSync(
            join(
              root,
              '20261222010000_reseller_view_bonus_v2_m2',
              'migration.sql'
            ),
            'utf8'
          )
        );
      }

      // View Bonus v2 M4: the payout tables, the claim link and the rebuilt reference index, then
      // their grant (guarded: a no-op without the role)
      const { rows: payoutApplied } = await admin.query(
        `SELECT 1 FROM information_schema.tables WHERE table_name = 'ResellerPayoutBatch'`
      );
      if (payoutApplied.length === 0) {
        await admin.query(
          readFileSync(
            join(
              root,
              '20261222030000_reseller_view_bonus_v2_m4',
              'migration.sql'
            ),
            'utf8'
          )
        );
      }
      await admin.query(
        readFileSync(
          join(
            root,
            '20261222040000_grant_money_svc_reseller_view_bonus_m4',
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
      bonusSvc = new ResellerBonusService(prisma as unknown as PrismaService);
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

      it('grants exactly the M3 set, the one M4 table, the M5 settlement INSERT and the View Bonus M4 payout tables', async () => {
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
          'ResellerPayoutBatch:INSERT',
          'ResellerPayoutBatch:SELECT',
          'ResellerPayoutBatch:UPDATE',
          'ResellerPayoutItem:INSERT',
          'ResellerPayoutItem:SELECT',
          'ResellerPayoutItem:UPDATE',
          'ResellerProfile:SELECT',
          'ResellerSettlement:INSERT',
          'ResellerSettlement:SELECT',
          'ResellerSettlement:UPDATE',
          'ResellerViewBonusClaim:SELECT',
          'ResellerViewBonusClaim:UPDATE',
          'ResellerWiseRecipient:INSERT',
          'ResellerWiseRecipient:SELECT',
          'ResellerWiseRecipient:UPDATE',
          'ResellerWiseTransfer:INSERT',
          'ResellerWiseTransfer:SELECT',
          'ResellerWiseTransfer:UPDATE',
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
          await money(
            `INSERT INTO "ResellerViewBonusClaim" ("id") VALUES ('x')`
          )
        ).toBe(denied);
        expect(
          await money(`DELETE FROM "ResellerViewBonusClaim" WHERE false`)
        ).toBe(denied);
        expect(await money(`TRUNCATE "ResellerViewBonusClaim"`)).toBe(denied);
        expect(await money(`DELETE FROM "ResellerCode" WHERE false`)).toBe(
          denied
        );
        expect(await money(`DELETE FROM "ResellerContract" WHERE false`)).toBe(
          denied
        );
        expect(
          await money(`UPDATE "ResellerProfile" SET "notes" = 'x' WHERE false`)
        ).toBe(denied);
        // the column grant covers payoutWalletTrc20 only, not the wallet the reseller pays from
        expect(
          await money(
            `UPDATE "ResellerProfile" SET "registeredTronWallet" = NULL WHERE false`
          )
        ).toBe(denied);
        expect(
          await money(
            `UPDATE "ResellerProfile" SET "payoutWalletTrc20" = NULL WHERE false`
          )
        ).toBe('ok');
        expect(
          await money(`INSERT INTO "ResellerCode" ("id") VALUES ('x')`)
        ).toBe(denied);
        // M5 grants INSERT on the settlement table (card-only Checkout creates it): the statement
        // now gets as far as the NOT NULL check instead of a permission error.
        expect(
          await money(`INSERT INTO "ResellerSettlement" ("id") VALUES ('x')`)
        ).toBe('23502');
        expect(
          await money(`DELETE FROM "ResellerSettlement" WHERE false`)
        ).toBe(denied);
        expect(await money(`TRUNCATE "ResellerSettlement"`)).toBe(denied);
        expect(await money(`TRUNCATE "ResellerAuditLog"`)).toBe(denied);
      });

      it('can do what the services need', async () => {
        expect(await money(`SELECT 1 FROM "ResellerProfile" LIMIT 1`)).toBe(
          'ok'
        );
        expect(
          await money(
            `UPDATE "ResellerCode" SET "revokeReason" = 'x' WHERE false`
          )
        ).toBe('ok');
        expect(
          await money(
            `UPDATE "ResellerSettlement" SET "notes" = 'x' WHERE false`
          )
        ).toBe('ok');
        expect(
          await money(`SELECT 1 FROM "ResellerViewBonusClaim" LIMIT 1`)
        ).toBe('ok');
        expect(
          await money(
            `UPDATE "ResellerViewBonusClaim" SET "rejectReason" = 'x' WHERE false`
          )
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
        ).rejects.toMatchObject({
          response: { code: 'CODES_ALREADY_REDEEMED' },
        });
        expect(await status('ResellerSettlement', stl)).toBe('CONFIRMED');

        // ... a technical defect with evidence goes through
        const result = await adminSvc.refundSettlement({
          settlementId: stl,
          adminId: 'a',
          reason: 'TECHNICAL_DEFECT',
          refundNotes:
            'Activation failed for the redeemer, ticket 4411 attached',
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

    describe('decideBonusClaim (Milestone 4)', () => {
      it('approves in integer cents from the claim snapshot and sets a Monday-to-Friday due date', async () => {
        const w = await world();
        const id = await claim(w);

        const result = await bonusSvc.decideBonusClaim(approveBonus(id));

        // floor(7400 / 1000) = 7 blocks * 500 cents = 3500 (cap 5000 not reached)
        expect(result).toMatchObject({
          status: 'APPROVED',
          calculatedBonusUsd: '35.00',
          geoVerified: true,
          botCheckPassed: true,
        });
        const row = await one(
          `SELECT "status", "calculatedBonusUsd"::text AS bonus, "verifiedOrganicViews", "targetGeoSharePct"::text AS geo,
                "reviewedBy", "payoutDueAt", extract(isodow FROM "payoutDueAt")::int AS dow
           FROM "ResellerViewBonusClaim" WHERE "id" = $1`,
          [id]
        );
        expect(row).toMatchObject({
          status: 'APPROVED',
          bonus: '35.00',
          verifiedOrganicViews: 7_400,
          geo: '72.50',
          reviewedBy: 'admin-9',
        });
        expect(row['dow']).toBeLessThanOrEqual(5); // never a Saturday or Sunday
        const days =
          ((row['payoutDueAt'] as Date).getTime() - Date.now()) / DAY;
        expect(days).toBeGreaterThan(8.5); // 7 business days is at least 9 calendar days away
        expect(days).toBeLessThan(11);
        const audit = await one(
          `SELECT count(*)::int AS n FROM "ResellerAuditLog" WHERE "entityId" = $1 AND "action" = 'BONUS_CLAIM_APPROVED'`,
          [id]
        );
        expect(audit['n']).toBe(1);
      });

      it('caps the bonus at the stamped cap (cap_chk would refuse anything above it)', async () => {
        const w = await world();
        const id = await claim(w);
        const result = await bonusSvc.decideBonusClaim(
          approveBonus(id, { verifiedOrganicViews: 900_000 })
        );
        expect(result.calculatedBonusUsd).toBe('50.00');
      });

      it('refuses a geo share under the contract minimum and a failed bot check, writing nothing', async () => {
        const w = await world(); // minGeoSharePct 60.00
        const id = await claim(w);
        await expect(
          bonusSvc.decideBonusClaim(
            approveBonus(id, { targetGeoSharePct: 59.99 })
          )
        ).rejects.toMatchObject({
          status: 422,
          response: expect.objectContaining({ code: 'BONUS_NOT_ELIGIBLE' }),
        });
        await expect(
          bonusSvc.decideBonusClaim(approveBonus(id, { botCheckPassed: false }))
        ).rejects.toMatchObject({ status: 422 });
        expect(await status('ResellerViewBonusClaim', id)).toBe('SUBMITTED');
        const audit = await one(
          `SELECT count(*)::int AS n FROM "ResellerAuditLog" WHERE "entityId" = $1`,
          [id]
        );
        expect(audit['n']).toBe(0);
      });

      it('blocks PAY with 422 TAX_DOC_UNVERIFIED until the W-8BEN is VERIFIED or NOT_REQUIRED', async () => {
        const w = await world(); // taxDocStatus defaults to PENDING
        const id = await claim(w);
        await bonusSvc.decideBonusClaim(approveBonus(id));

        await expect(
          bonusSvc.decideBonusClaim(payBonus(id))
        ).rejects.toMatchObject({
          status: 422,
          response: expect.objectContaining({ code: 'TAX_DOC_UNVERIFIED' }),
        });
        expect(await status('ResellerViewBonusClaim', id)).toBe('APPROVED');

        await admin.query(
          `UPDATE "ResellerProfile" SET "taxDocStatus" = 'VERIFIED' WHERE "id" = $1`,
          [w.resellerId]
        );
        const reference = uid('wise');
        const paid = await bonusSvc.decideBonusClaim(
          payBonus(id, { payoutReference: reference })
        );
        expect(paid).toMatchObject({
          status: 'PAID',
          calculatedBonusUsd: '35.00',
        });
        const row = await one(
          `SELECT "status", "payoutMethod", "payoutReference", "paidBy", "paidAt" IS NOT NULL AS has_paid_at
           FROM "ResellerViewBonusClaim" WHERE "id" = $1`,
          [id]
        );
        expect(row).toMatchObject({
          status: 'PAID',
          payoutMethod: 'WISE',
          payoutReference: reference,
          paidBy: 'admin-9',
          has_paid_at: true,
        });

        // NOT_REQUIRED is payable too
        const w2 = await world();
        await admin.query(
          `UPDATE "ResellerProfile" SET "taxDocStatus" = 'NOT_REQUIRED' WHERE "id" = $1`,
          [w2.resellerId]
        );
        const id2 = await claim(w2);
        await expect(
          bonusSvc.decideBonusClaim(
            payBonus(id2, {
              verifiedOrganicViews: 3_000,
              targetGeoSharePct: 80,
              botCheckPassed: true,
            })
          )
        ).resolves.toMatchObject({
          status: 'PAID',
          calculatedBonusUsd: '15.00',
        });
      });

      it('refuses a payout reference another claim already used (409) and rolls the whole decision back', async () => {
        const w = await world();
        await admin.query(
          `UPDATE "ResellerProfile" SET "taxDocStatus" = 'VERIFIED' WHERE "id" = $1`,
          [w.resellerId]
        );
        const first = await claim(w);
        const second = await claim(w);
        const reference = uid('skrill');
        await bonusSvc.decideBonusClaim(approveBonus(first));
        await bonusSvc.decideBonusClaim(
          payBonus(first, { payoutReference: reference })
        );
        await bonusSvc.decideBonusClaim(approveBonus(second));

        await expect(
          bonusSvc.decideBonusClaim(
            payBonus(second, { payoutReference: reference })
          )
        ).rejects.toMatchObject({
          status: 409,
          response: expect.objectContaining({
            code: 'DUPLICATE_PAYOUT_REFERENCE',
          }),
        });
        expect(await status('ResellerViewBonusClaim', second)).toBe('APPROVED');
        const audit = await one(
          `SELECT count(*)::int AS n FROM "ResellerAuditLog" WHERE "entityId" = $1 AND "action" = 'BONUS_CLAIM_PAID'`,
          [second]
        );
        expect(audit['n']).toBe(0);
      });

      it('moves nothing out of a final state and rejects with a reason', async () => {
        const w = await world();
        const id = await claim(w);
        await bonusSvc.decideBonusClaim({
          claimId: id,
          adminId: 'admin-9',
          action: 'REJECT',
          rejectReason: 'Views are mostly paid promotion',
        });
        const row = await one(
          `SELECT "status", "calculatedBonusUsd", "rejectReason" FROM "ResellerViewBonusClaim" WHERE "id" = $1`,
          [id]
        );
        expect(row).toMatchObject({
          status: 'REJECTED',
          calculatedBonusUsd: null,
          rejectReason: 'Views are mostly paid promotion',
        });
        await expect(
          bonusSvc.decideBonusClaim(approveBonus(id))
        ).rejects.toMatchObject({ status: 409 });
      });

      it('lets the screenshot hash be used again only after a REJECTED claim (partial unique index)', async () => {
        const w = await world();
        const sha = uid('shared').padEnd(64, '0');
        const id = await claim(w, { screenshotSha256: sha });
        await bonusSvc.decideBonusClaim({
          claimId: id,
          adminId: 'admin-9',
          action: 'REJECT',
          rejectReason: 'Wrong period on the screenshot',
        });
        await expect(claim(w, { screenshotSha256: sha })).resolves.toEqual(
          expect.any(String)
        );
      });
    });

    describe('View Bonus v2: dual geo mode and payout terms (money_svc, no new grant)', () => {
      const noShare = (id: string) => ({
        ...approveBonus(id),
        targetGeoSharePct: undefined,
      });
      const row = (id: string) =>
        one(
          `SELECT "status", "targetGeoSharePct", "geoVerified", "payoutDueAt"
             FROM "ResellerViewBonusClaim" WHERE "id" = $1`,
          [id]
        );

      it('requires the share of a VIEWS_AND_GEO claim and none of a VIEWS_ONLY one', async () => {
        const w = await world();
        const geo = await claim(w);
        const viewsOnly = await claim(w, { bonusGeoMode: 'VIEWS_ONLY' });

        await expect(
          bonusSvc.decideBonusClaim(noShare(geo))
        ).rejects.toMatchObject({ status: 400 });
        await expect(
          bonusSvc.decideBonusClaim(noShare(viewsOnly))
        ).resolves.toMatchObject({ status: 'APPROVED', geoVerified: false });
        expect(await row(viewsOnly)).toMatchObject({
          status: 'APPROVED',
          targetGeoSharePct: null,
          geoVerified: false,
        });
        expect(await status('ResellerViewBonusClaim', geo)).toBe('SUBMITTED');
      });

      it('dates the payout from the contract: 10th of next month for MONTHLY_5TH_BY_10TH', async () => {
        const w = await world({
          contract: {
            agreementTemplateVersion: 'v3.3',
            bonusPayoutTerms: 'MONTHLY_5TH_BY_10TH',
            bonusEvidenceMode: 'VIDEO_RECORDING',
          },
        });
        const id = await claim(w);
        const before = new Date();
        const result = await bonusSvc.decideBonusClaim(approveBonus(id));
        const due = new Date(result.payoutDueAt as string);

        expect(due.getUTCDate()).toBe(10);
        expect(due.getUTCHours()).toBe(23);
        const months =
          (due.getUTCFullYear() - before.getUTCFullYear()) * 12 +
          due.getUTCMonth() -
          before.getUTCMonth();
        expect(months).toBe(1);
      });
    });

    describe('View Bonus v2 M2: recording claims and batch approval (money_svc, no new grant)', () => {
      const views = (id: string, expectedViews = 7_400) => ({
        claimId: id,
        expectedViews,
        expectedTargetGeoSharePct: 72.5,
        expectedBotCheckPassed: true,
      });
      const recording = async (w: World): Promise<string> =>
        claim(w, {
          reportedOrganicViews: null,
          evidenceType: 'VIDEO',
          screenshotKey: `reseller-evidence/v/${uid('k')}.mp4`,
        });

      it('approves a recording claim with no reported views and skips one whose figures moved', async () => {
        const w = await world();
        const video = await recording(w);
        const image = await claim(w); // 10,000 reported

        const result = await bonusSvc.batchApproveBonusClaims({
          adminId: 'admin-9',
          claims: [views(video), views(image, 9_999)],
        });

        expect(result.approved.map((a) => a.claimId)).toEqual([video]);
        expect(result.skipped).toEqual([
          { claimId: image, code: 'CLAIM_VALUES_CHANGED' },
        ]);
        expect(await status('ResellerViewBonusClaim', video)).toBe('APPROVED');
        expect(await status('ResellerViewBonusClaim', image)).toBe('SUBMITTED');
      });

      it('gives money_svc nothing on the AI review and upload tables', async () => {
        for (const table of [
          'ResellerBonusAiReview',
          'ResellerBonusEvidenceUpload',
        ]) {
          const c = new Client({ connectionString: MONEY_URL });
          await c.connect();
          try {
            await expect(
              c.query(`SELECT 1 FROM "${table}" LIMIT 1`)
            ).rejects.toMatchObject({ code: '42501' });
          } finally {
            await c.end();
          }
        }
      });
    });

    describe('breach termination holds unpaid bonus claims (Milestone 4, L10)', () => {
      it('moves SUBMITTED and APPROVED to UNDER_REVIEW and leaves PAID and REJECTED alone', async () => {
        const w = await world();
        await admin.query(
          `UPDATE "ResellerProfile" SET "taxDocStatus" = 'VERIFIED' WHERE "id" = $1`,
          [w.resellerId]
        );
        const submitted = await claim(w);
        const approved = await claim(w);
        const paid = await claim(w);
        const rejected = await claim(w);
        await bonusSvc.decideBonusClaim(approveBonus(approved));
        await bonusSvc.decideBonusClaim(approveBonus(paid));
        await bonusSvc.decideBonusClaim(payBonus(paid));
        await bonusSvc.decideBonusClaim({
          claimId: rejected,
          adminId: 'admin-9',
          action: 'REJECT',
          rejectReason: 'Views are mostly paid promotion',
        });

        const result = await adminSvc.terminateForBreach({
          contractId: w.contractId,
          adminId: 'adm',
          reason: 'Posted a profit guarantee video',
          revokeUnredeemedActive: false,
        });

        expect(result.bonusClaimsHeld).toBe(2);
        expect(await status('ResellerViewBonusClaim', submitted)).toBe(
          'UNDER_REVIEW'
        );
        expect(await status('ResellerViewBonusClaim', approved)).toBe(
          'UNDER_REVIEW'
        );
        expect(await status('ResellerViewBonusClaim', paid)).toBe('PAID');
        expect(await status('ResellerViewBonusClaim', rejected)).toBe(
          'REJECTED'
        );

        // an admin can still decide a held claim
        await expect(
          bonusSvc.decideBonusClaim({
            claimId: submitted,
            adminId: 'admin-9',
            action: 'REJECT',
            rejectReason: 'Contract terminated for breach',
          })
        ).resolves.toMatchObject({ status: 'REJECTED' });
      });
    });

    describe('reseller-sla-alerts (Milestone 4)', () => {
      const alertCount = async (entityId: string): Promise<number> =>
        (
          await one(
            `SELECT count(*)::int AS n FROM "ResellerAuditLog" WHERE "entityId" = $1 AND "action" = 'SLA_ALERT_TRIGGERED'`,
            [entityId]
          )
        )['n'] as number;

      it('alerts a code unpaid past soldReportedAt + remittanceSlaHours, once, through ReminderSend', async () => {
        const w = await world(); // remittanceSlaHours 48
        const [late, fresh] = await codes(w, 2).then(async (ids) => {
          await admin.query(
            `UPDATE "ResellerCode" SET "soldReportedAt" = $2 WHERE "id" = $1`,
            [ids[0], new Date(Date.now() - 72 * 3_600_000)]
          );
          await admin.query(
            `UPDATE "ResellerCode" SET "soldReportedAt" = $2 WHERE "id" = $1`,
            [ids[1], new Date(Date.now() - 24 * 3_600_000)]
          );
          return ids;
        });

        const first = await cron.resellerSlaAlerts();
        expect(first.errors).toEqual([]);
        expect(first.remittanceAlerts).toBeGreaterThanOrEqual(1);
        expect(await alertCount(late!)).toBe(1);
        expect(await alertCount(fresh!)).toBe(0);
        const reminder = await one(
          `SELECT count(*)::int AS n FROM "ReminderSend" WHERE "userId" = $1 AND "kind" = 'RESELLER_SLA_REMITTANCE'`,
          [w.userId]
        );
        expect(reminder['n']).toBe(1);

        const second = await cron.resellerSlaAlerts();
        expect(second.errors).toEqual([]);
        expect(await alertCount(late!)).toBe(1); // not alerted twice
        expect(second.alreadyAlerted).toBeGreaterThanOrEqual(1);
      });

      it('alerts an APPROVED bonus that is overdue and a contract ending within 7 days, never a PAID claim', async () => {
        const w = await world({ endDate: new Date(Date.now() + 3 * DAY) });
        await admin.query(
          `UPDATE "ResellerProfile" SET "taxDocStatus" = 'VERIFIED' WHERE "id" = $1`,
          [w.resellerId]
        );
        const overdue = await claim(w);
        const paid = await claim(w);
        await bonusSvc.decideBonusClaim(approveBonus(overdue));
        await bonusSvc.decideBonusClaim(approveBonus(paid));
        await bonusSvc.decideBonusClaim(payBonus(paid));
        await admin.query(
          `UPDATE "ResellerViewBonusClaim" SET "payoutDueAt" = $2 WHERE "id" = $1`,
          [overdue, new Date(Date.now() - DAY)]
        );

        const result = await cron.resellerSlaAlerts();

        expect(result.errors).toEqual([]);
        expect(await alertCount(overdue)).toBe(1);
        expect(await alertCount(paid)).toBe(0);
        expect(await alertCount(w.contractId)).toBe(1);
        const kinds = await admin.query(
          `SELECT "kind" FROM "ReminderSend" WHERE "userId" = $1 ORDER BY 1`,
          [w.userId]
        );
        expect(kinds.rows.map((r) => r.kind)).toEqual([
          'RESELLER_SLA_BONUS_PAYOUT_OVERDUE',
          'RESELLER_SLA_CONTRACT_EXPIRY',
        ]);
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

    describe('Milestone 6a: USDT/TRC-20 and the THB value (money_svc, no new grant)', () => {
      const txid = () => randomBytes(32).toString('hex');

      it('confirms a USDT settlement, records the THB value and unlocks the codes', async () => {
        const w = await world();
        const ids = await codes(w, 2);
        const stl = await settlement(w, ids, {
          paymentMethod: 'USDT_TRC20',
          externalTransactionRef: txid(),
          cryptoNetwork: 'TRC20',
          cutoffBatchDate: NOW,
        });

        await adminSvc.confirmSettlement({
          settlementId: stl,
          adminId: 'admin-9',
          expectedUnitPriceUsd: 8,
          amountReceivedUsd: 16,
          paidAt: new Date(),
          receivedCurrency: 'USD',
          valueThb: 541.2,
        });

        const row = await one(
          `SELECT "status", "valueThb"::text AS thb FROM "ResellerSettlement" WHERE "id" = $1`,
          [stl]
        );
        expect(row).toEqual({ status: 'CONFIRMED', thb: '541.20' });
      });

      it('pays a USDT bonus only to a registered wallet, and a TXID only once', async () => {
        const w = await world();
        const reference = txid();
        const pay = (claimId: string) =>
          bonusSvc.decideBonusClaim({
            ...approveBonus(claimId),
            action: 'PAY',
            payoutMethod: 'USDT_TRC20',
            payoutReference: reference,
            paidAt: new Date(),
          });
        await admin.query(
          `UPDATE "ResellerProfile" SET "taxDocStatus" = 'VERIFIED' WHERE "id" = $1`,
          [w.resellerId]
        );
        const first = await claim(w);

        await expect(pay(first)).rejects.toMatchObject({
          response: { code: 'PAYOUT_WALLET_MISSING' },
        });
        await admin.query(
          `UPDATE "ResellerProfile" SET "payoutWalletTrc20" = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t' WHERE "id" = $1`,
          [w.resellerId]
        );
        await expect(pay(first)).resolves.toMatchObject({ status: 'PAID' });
        await expect(pay(await claim(w))).rejects.toMatchObject({
          response: { code: 'DUPLICATE_PAYOUT_REFERENCE' },
        });
      });
    });

    describe('Milestone 5: card-only Stripe Checkout and the lockstep webhook (money_svc)', () => {
      let checkoutSvc: ResellerCheckoutService;
      let settleSvc: ResellerStripeSettlementService;
      const sessions = new Map<string, string>(); // settlementId -> Stripe session id
      let created = 0;
      const stripeFake = {
        createResellerWholesaleSession: jest.fn(
          async (input: { settlementId: string }) => {
            const id = `cs_${RUN}_${++created}`;
            sessions.set(input.settlementId, id);
            return { id, url: `https://checkout.stripe.com/c/pay/${id}` };
          }
        ),
        retrieveCheckoutSession: jest.fn(async (id: string) => ({
          id,
          status: 'open',
          url: `https://checkout.stripe.com/c/pay/${id}`,
        })),
      };
      const config = {
        get: (key: string) =>
          key === 'NEXTAUTH_URL' ? 'https://app.example.test' : undefined,
      };

      beforeAll(async () => {
        await admin.query(
          `INSERT INTO "SystemConfig" ("id", "key", "value", "category", "updatedAt")
         VALUES ($1, 'reseller_program_enabled', 'true', 'reseller', now())
         ON CONFLICT ("key") DO UPDATE SET "value" = 'true'`,
          [uid('cfg')]
        );
        await admin.query(
          `INSERT INTO "SystemConfig" ("id", "key", "value", "category", "updatedAt")
         VALUES ($1, 'reseller_stripe_checkout_enabled', 'true', 'reseller', now())
         ON CONFLICT ("key") DO UPDATE SET "value" = 'true'`,
          [uid('cfg')]
        );
        checkoutSvc = new ResellerCheckoutService(
          prisma as unknown as PrismaService,
          stripeFake as never,
          config as never
        );
        settleSvc = new ResellerStripeSettlementService(
          prisma as unknown as PrismaService
        );
      });

      const checkout = (w: World, codeIds: string[]) =>
        checkoutSvc.createCheckout({
          userId: w.userId,
          email: 'creator@example.test',
          codeIds,
        });

      /** What Stripe sends for a paid session of `settlementId`. */
      const paid = (settlementId: string, over: Record<string, unknown> = {}) =>
        ({
          id: sessions.get(settlementId),
          mode: 'payment',
          payment_status: 'paid',
          currency: 'usd',
          amount_total: 2400,
          payment_intent: `pi_${uid('pi')}`,
          subscription: null,
          metadata: { kind: 'reseller_wholesale', settlementId },
          ...over,
        }) as never;

      const codeStates = async (ids: string[]): Promise<string[]> =>
        (
          await admin.query(
            `SELECT "status" FROM "ResellerCode" WHERE "id" = ANY($1) ORDER BY "id"`,
            [[...ids].sort()]
          )
        ).rows.map((r) => r['status'] as string);

      it('creates the settlement as money_svc and binds exactly the chosen unpaid codes before Stripe is called', async () => {
        const w = await world();
        const ids = await codes(w, 3);

        const result = await checkout(w, ids);

        expect(result.checkoutUrl).toMatch(
          /^https:\/\/checkout\.stripe\.com\//
        );
        const row = await one(
          `SELECT * FROM "ResellerSettlement" WHERE "id" = $1`,
          [result.settlementId]
        );
        expect(row).toMatchObject({
          paymentMethod: 'STRIPE_CHECKOUT',
          status: 'PENDING_VERIFICATION',
          codeCount: 3,
          priceSource: 'CONTRACT_LOCKED',
          currency: 'USD',
          stripeCheckoutSessionId: sessions.get(result.settlementId),
        });
        expect(String(row['totalAmountUsd'])).toBe('24.00');
        const bound = await admin.query(
          `SELECT count(*)::int AS n FROM "ResellerCode" WHERE "settlementId" = $1 AND "status" = 'PENDING_PAYMENT'`,
          [result.settlementId]
        );
        expect(bound.rows[0]['n']).toBe(3);
        const audit = await one(
          `SELECT "actorRole", "actorId" FROM "ResellerAuditLog" WHERE "entityId" = $1 AND "action" = 'SETTLEMENT_CREATED'`,
          [result.settlementId]
        );
        expect(audit).toEqual({ actorRole: 'RESELLER', actorId: w.userId });
      });

      it('hands the same open session back for the same codes, and refuses another reseller the same codes', async () => {
        const w = await world();
        const other = await world();
        const ids = await codes(w, 2);
        const first = await checkout(w, ids);
        const calls =
          stripeFake.createResellerWholesaleSession.mock.calls.length;

        const again = await checkout(w, ids);
        expect(again.settlementId).toBe(first.settlementId);
        expect(
          stripeFake.createResellerWholesaleSession.mock.calls.length
        ).toBe(calls);

        await expect(checkout(other, ids)).rejects.toMatchObject({
          response: { code: 'CODES_NOT_AVAILABLE' },
        });
        // a code that is already bound cannot join a second checkout either
        await expect(checkout(w, [ids[0]!])).rejects.toMatchObject({
          response: { code: 'CODES_NOT_AVAILABLE' },
        });
      });

      it('refuses while the program is switched off, and without an ACTIVE contract', async () => {
        const w = await world();
        const ids = await codes(w, 1);
        await admin.query(
          `UPDATE "SystemConfig" SET "value" = 'false' WHERE "key" = 'reseller_program_enabled'`
        );
        await expect(checkout(w, ids)).rejects.toMatchObject({
          response: { code: 'RESELLER_PROGRAM_DISABLED' },
        });
        await admin.query(
          `UPDATE "SystemConfig" SET "value" = 'true' WHERE "key" = 'reseller_program_enabled'`
        );

        await admin.query(
          `UPDATE "ResellerContract" SET "status" = 'EXPIRED' WHERE "id" = $1`,
          [w.contractId]
        );
        await expect(checkout(w, ids)).rejects.toMatchObject({
          response: { code: 'CONTRACT_NOT_ACTIVE' },
        });
      });

      it('refuses with STRIPE_CHECKOUT_DISABLED while the card switch is off, and writes nothing', async () => {
        const w = await world();
        const ids = await codes(w, 1);
        await admin.query(
          `UPDATE "SystemConfig" SET "value" = 'false' WHERE "key" = 'reseller_stripe_checkout_enabled'`
        );
        await expect(checkout(w, ids)).rejects.toMatchObject({
          response: { code: 'STRIPE_CHECKOUT_DISABLED' },
        });
        const written = await admin.query(
          `SELECT count(*)::int AS n FROM "ResellerSettlement" WHERE "resellerId" = $1`,
          [w.resellerId]
        );
        expect(written.rows[0]['n']).toBe(0);
        await admin.query(
          `UPDATE "SystemConfig" SET "value" = 'true' WHERE "key" = 'reseller_stripe_checkout_enabled'`
        );
      });

      it('the paid webhook confirms the settlement and unlocks the codes through the real triggers; a redelivery is a no-op', async () => {
        const w = await world();
        const ids = await codes(w, 3);
        const { settlementId } = await checkout(w, ids);
        const session = paid(settlementId);

        expect(await settleSvc.handleWholesaleCheckoutCompleted(session)).toBe(
          'CONFIRMED'
        );

        const row = await one(
          `SELECT * FROM "ResellerSettlement" WHERE "id" = $1`,
          [settlementId]
        );
        expect(row).toMatchObject({
          status: 'CONFIRMED',
          verifiedBy: 'WEBHOOK:STRIPE',
          receivedCurrency: 'USD',
          externalTransactionRef: sessions.get(settlementId),
        });
        expect(String(row['amountReceivedUsd'])).toBe('24.00');
        expect(await codeStates(ids)).toEqual(['ACTIVE', 'ACTIVE', 'ACTIVE']);
        const unlocked = await one(
          `SELECT "unlockedBy", "settledWholesalePriceUsd", "retailReferencePriceUsd" FROM "ResellerCode" WHERE "id" = $1`,
          [ids[0]]
        );
        expect(unlocked).toMatchObject({ unlockedBy: 'WEBHOOK:STRIPE' });
        expect(String(unlocked['settledWholesalePriceUsd'])).toBe('8.00');
        expect(String(unlocked['retailReferencePriceUsd'])).toBe('20.00');

        expect(await settleSvc.handleWholesaleCheckoutCompleted(session)).toBe(
          'DUPLICATE'
        );
        const audits = await admin.query(
          `SELECT "actorRole" FROM "ResellerAuditLog" WHERE "entityId" = $1 AND "action" = 'SETTLEMENT_CONFIRMED'`,
          [settlementId]
        );
        expect(audits.rows).toEqual([{ actorRole: 'WEBHOOK' }]);
      });

      it('an amount mismatch keeps the money for review and unlocks nothing', async () => {
        const w = await world();
        const ids = await codes(w, 3);
        const { settlementId } = await checkout(w, ids);

        expect(
          await settleSvc.handleWholesaleCheckoutCompleted(
            paid(settlementId, { amount_total: 1600 })
          )
        ).toBe('NEEDS_REVIEW');

        expect(
          await one(
            `SELECT "status", "needsReviewReason", "stripePaymentIntentId" FROM "ResellerSettlement" WHERE "id" = $1`,
            [settlementId]
          )
        ).toMatchObject({
          status: 'NEEDS_REVIEW',
          needsReviewReason: 'AMOUNT_MISMATCH',
        });
        expect(await codeStates(ids)).toEqual([
          'PENDING_PAYMENT',
          'PENDING_PAYMENT',
          'PENDING_PAYMENT',
        ]);
      });

      it('a short unlock rolls the CONFIRMED claim back (nothing half-confirmed) and opens NEEDS_REVIEW (CODE_COUNT_MISMATCH)', async () => {
        const w = await world();
        const ids = await codes(w, 3);
        const { settlementId } = await checkout(w, ids);
        await admin.query(
          `UPDATE "ResellerCode" SET "status" = 'REVOKED', "revokedAt" = now(), "revokedBy" = 'admin-1', "revokeReason" = 'x' WHERE "id" = $1`,
          [ids[2]]
        );

        expect(
          await settleSvc.handleWholesaleCheckoutCompleted(paid(settlementId))
        ).toBe('NEEDS_REVIEW');

        expect(
          await one(
            `SELECT "status", "needsReviewReason", "verifiedBy" FROM "ResellerSettlement" WHERE "id" = $1`,
            [settlementId]
          )
        ).toEqual({
          status: 'NEEDS_REVIEW',
          needsReviewReason: 'CODE_COUNT_MISMATCH',
          verifiedBy: null,
        });
        expect((await codeStates(ids)).filter((s) => s === 'ACTIVE')).toEqual(
          []
        );
      });

      it('a full refund refunds the settlement and revokes its ACTIVE codes; a dispute revokes them and flags the settlement', async () => {
        const w = await world();
        const ids = await codes(w, 3);
        const { settlementId } = await checkout(w, ids);
        const session = paid(settlementId) as { payment_intent: string };
        await settleSvc.handleWholesaleCheckoutCompleted(session as never);

        expect(
          await settleSvc.applyStripeReversal({
            paymentIntentId: session.payment_intent,
            kind: 'REFUND',
            fullRefund: true,
            eventObjectId: 'ch_1',
          })
        ).toBe(true);
        expect(
          (
            await one(
              `SELECT "status", "refundedBy" FROM "ResellerSettlement" WHERE "id" = $1`,
              [settlementId]
            )
          )['status']
        ).toBe('REFUNDED');
        expect(await codeStates(ids)).toEqual([
          'REVOKED',
          'REVOKED',
          'REVOKED',
        ]);

        // a second delivery changes nothing
        await settleSvc.applyStripeReversal({
          paymentIntentId: session.payment_intent,
          kind: 'REFUND',
          fullRefund: true,
          eventObjectId: 'ch_1',
        });
        const refundAudits = await admin.query(
          `SELECT 1 FROM "ResellerAuditLog" WHERE "entityId" = $1 AND "action" = 'SETTLEMENT_REFUNDED'`,
          [settlementId]
        );
        expect(refundAudits.rowCount).toBe(1);

        const w2 = await world();
        const ids2 = await codes(w2, 2);
        const second = await checkout(w2, ids2);
        const session2 = paid(second.settlementId, {
          amount_total: 1600,
        }) as { payment_intent: string };
        await settleSvc.handleWholesaleCheckoutCompleted(session2 as never);
        // amount_total 1600 equals 2 x 8.00: this one confirms
        expect(
          (
            await one(
              `SELECT "status" FROM "ResellerSettlement" WHERE "id" = $1`,
              [second.settlementId]
            )
          )['status']
        ).toBe('CONFIRMED');
        await settleSvc.applyStripeReversal({
          paymentIntentId: session2.payment_intent,
          kind: 'DISPUTE',
          fullRefund: false,
          eventObjectId: 'dp_1',
        });
        expect(
          await one(
            `SELECT "status", "needsReviewReason" FROM "ResellerSettlement" WHERE "id" = $1`,
            [second.settlementId]
          )
        ).toEqual({ status: 'CONFIRMED', needsReviewReason: 'STRIPE_DISPUTE' });
        expect(await codeStates(ids2)).toEqual(['REVOKED', 'REVOKED']);
      });

      it('a payment intent that belongs to no settlement is not handled', async () => {
        expect(
          await settleSvc.applyStripeReversal({
            paymentIntentId: `pi_${uid('none')}`,
            kind: 'REFUND',
            fullRefund: true,
            eventObjectId: 'ch_9',
          })
        ).toBe(false);
      });
    });
  }
);
