/**
 * @jest-environment node
 */

/**
 * `reportCodesSold` against a REAL PostgreSQL (pre-merge polish): the write path of
 * `ResellerCode.soldReportedAt`, the anchor of the 48 h remittance SLA.
 *
 * What it proves that the mocked unit test cannot:
 *  - the update is legal under the `reseller_code_guard` trigger (the column is not sealed) on a
 *    PENDING_PAYMENT code, and it changes nothing else (status, settlement, unlock stamps);
 *  - another reseller's code answers 404 and stays untouched; a duplicate or non-pending code
 *    answers 409 and never moves the SLA clock; a mixed batch is all-or-nothing;
 *  - the audit row is appended with the actor role and sequence labels, never a plaintext code;
 *  - once `soldReportedAt + remittanceSlaHours` has elapsed, the admin SLA watchlist
 *    (`buildResellerReport`, the same selection as the money-service `reseller-sla-alerts` cron)
 *    lists the code, and not before.
 *
 * SKIPPED unless BOTH are set (same scratch-cluster recipe as portal.pg.spec.ts, full monolith
 * schema plus the hand-written part of the Milestone 1 migration):
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows tagged with a random run id; it never deletes
 * Run: CYCLE_PG_URL=... CYCLE_PG_ALLOW_WIPE=yes npx jest --testMatch '**\/__tests__/lib/reseller/report-sold.pg.spec.ts' --coverage=false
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
import { AdminApiError } from '@/lib/reseller/admin-api';
import { reportCodesSold } from '@/lib/reseller/inventory-ops';
import { buildResellerReport } from '@/lib/reseller/report-ops';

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
const HOUR = 3_600_000;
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
    codeCount: 4,
    issuedBy: 'admin-1',
  });
  const mk = async (n: number, label: string) => {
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
    return { id, code, label: `${handle}-${label}` };
  };
  return { userId, resellerId, contractId, mk };
}

const row = async (id: string) =>
  (
    await run(
      // the columns are TIMESTAMP(3) without a zone and Prisma writes UTC: read them back as UTC
      // instants (a bare `pg` read would apply this machine's local zone)
      `SELECT "status", ("soldReportedAt" AT TIME ZONE 'UTC') AS "soldReportedAt", "settlementId", "unlockedAt" FROM "ResellerCode" WHERE "id" = $1`,
      [id]
    )
  ).rows[0] as {
    status: string;
    soldReportedAt: Date | null;
    settlementId: string | null;
    unlockedAt: Date | null;
  };

const base = (resellerId: string, actorId: string) => ({
  resellerId,
  actorId,
  actorRole: 'RESELLER' as const,
  ipAddress: '127.0.0.1',
});

suite(
  'reportCodesSold on a real PostgreSQL (reseller_code_guard in force)',
  () => {
    beforeAll(async () => {
      db = new Client({ connectionString: URL });
      await db.connect();
    });
    afterAll(async () => {
      await (prisma as { $disconnect?: () => Promise<void> }).$disconnect?.();
      await db?.end();
    });

    it('stamps soldReportedAt on PENDING_PAYMENT codes through the guard and changes nothing else', async () => {
      const mine = await seedReseller(`A${RUN}`.toUpperCase().slice(0, 12));
      const c1 = await mine.mk(1, '001');
      const c2 = await mine.mk(2, '002');
      const soldAt = new Date(NOW.getTime() - 49 * HOUR);

      const result = await reportCodesSold({
        ...base(mine.resellerId, mine.userId),
        codeIds: [c1.id, c2.id],
        soldAt,
      });

      expect(result).toMatchObject({
        reported: 2,
        soldReportedAt: soldAt.toISOString(),
        sequenceLabels: [c1.label, c2.label].sort(),
      });
      for (const c of [c1, c2]) {
        const after = await row(c.id);
        expect(after.status).toBe('PENDING_PAYMENT');
        expect(after.soldReportedAt?.toISOString()).toBe(soldAt.toISOString());
        expect(after.settlementId).toBeNull();
        expect(after.unlockedAt).toBeNull();
      }

      const audit = (
        await run(
          `SELECT "actorId", "actorRole", "action", "entityType", "entityId", "metadata"::text AS metadata, "ipAddress"
           FROM "ResellerAuditLog" WHERE "resellerId" = $1 AND "action" = 'CODES_REPORTED_SOLD'`,
          [mine.resellerId]
        )
      ).rows;
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        actorId: mine.userId,
        actorRole: 'RESELLER',
        entityType: 'ResellerProfile',
        entityId: mine.resellerId,
        ipAddress: '127.0.0.1',
      });
      expect(audit[0].metadata).toContain(c1.label);
      expect(audit[0].metadata).not.toContain('DAVIN-');
    });

    it("answers 404 for another reseller's code (untouched), and 409 for a duplicate without moving the clock", async () => {
      const mine = await seedReseller(`B${RUN}`.toUpperCase().slice(0, 12));
      const theirs = await seedReseller(`C${RUN}`.toUpperCase().slice(0, 12));
      const mineCode = await mine.mk(1, '001');
      const foreign = await theirs.mk(2, '001');

      await expect(
        reportCodesSold({
          ...base(mine.resellerId, mine.userId),
          codeIds: [mineCode.id, foreign.id],
        })
      ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
      expect((await row(mineCode.id)).soldReportedAt).toBeNull();
      expect((await row(foreign.id)).soldReportedAt).toBeNull();

      const first = new Date(NOW.getTime() - 3 * HOUR);
      await reportCodesSold({
        ...base(mine.resellerId, mine.userId),
        codeIds: [mineCode.id],
        soldAt: first,
      });
      const again = reportCodesSold({
        ...base(mine.resellerId, mine.userId),
        codeIds: [mineCode.id],
        soldAt: new Date(NOW.getTime() - HOUR),
      });
      await expect(again).rejects.toBeInstanceOf(AdminApiError);
      await expect(again).rejects.toMatchObject({
        status: 409,
        code: 'ALREADY_REPORTED',
      });
      expect((await row(mineCode.id)).soldReportedAt?.toISOString()).toBe(
        first.toISOString()
      );
    });

    it('refuses a funded (ACTIVE) code and is all-or-nothing for a mixed batch', async () => {
      const mine = await seedReseller(`D${RUN}`.toUpperCase().slice(0, 12));
      const unpaid = await mine.mk(1, '001');
      const funded = await mine.mk(2, '002');
      const stl = uid('stl');
      await insert('ResellerSettlement', {
        id: stl,
        reference: `RS${randomBytes(4).toString('hex').toUpperCase()}`,
        resellerId: mine.resellerId,
        contractId: mine.contractId,
        paymentMethod: 'STRIPE_CHECKOUT',
        codeCount: 1,
        unitWholesalePriceUsd: '8.00',
        totalAmountUsd: '8.00',
        currency: 'USD',
        priceSource: 'CONTRACT_LOCKED',
        priceResolvedAt: NOW,
        updatedAt: NOW,
      });
      await run(
        `UPDATE "ResellerCode" SET "settlementId" = $1 WHERE "id" = $2`,
        [stl, funded.id]
      );
      await run(
        `UPDATE "ResellerSettlement" SET "status" = 'CONFIRMED', "amountReceivedUsd" = '8.00', "paidAt" = $2, "verifiedBy" = 'WEBHOOK:STRIPE', "verifiedAt" = $2, "externalTransactionRef" = $3 WHERE "id" = $1`,
        [stl, NOW, `cs_${RUN}`]
      );
      await run(
        `UPDATE "ResellerCode" SET "status" = 'ACTIVE', "settledWholesalePriceUsd" = '8.00', "unlockedAt" = $2, "unlockedBy" = 'WEBHOOK:STRIPE' WHERE "id" = $1`,
        [funded.id, NOW]
      );

      await expect(
        reportCodesSold({
          ...base(mine.resellerId, mine.userId),
          codeIds: [unpaid.id, funded.id],
        })
      ).rejects.toMatchObject({ status: 409, code: 'INVALID_STATE' });
      expect((await row(unpaid.id)).soldReportedAt).toBeNull();
      expect((await row(funded.id)).soldReportedAt).toBeNull();
      expect(
        (
          await run(
            `SELECT 1 FROM "ResellerAuditLog" WHERE "resellerId" = $1 AND "action" = 'CODES_REPORTED_SOLD'`,
            [mine.resellerId]
          )
        ).rows
      ).toHaveLength(0);
    });

    it('refuses a collection date in the future', async () => {
      const mine = await seedReseller(`E${RUN}`.toUpperCase().slice(0, 12));
      const code = await mine.mk(1, '001');
      await expect(
        reportCodesSold({
          ...base(mine.resellerId, mine.userId),
          codeIds: [code.id],
          soldAt: new Date(NOW.getTime() + HOUR),
        })
      ).rejects.toMatchObject({ status: 400, code: 'INVALID_SOLD_AT' });
      expect((await row(code.id)).soldReportedAt).toBeNull();
    });

    it('is surfaced by the SLA watchlist exactly once soldReportedAt + remittanceSlaHours has elapsed', async () => {
      const mine = await seedReseller(`F${RUN}`.toUpperCase().slice(0, 12));
      const overdue = await mine.mk(1, '001');
      const fresh = await mine.mk(2, '002');
      await reportCodesSold({
        ...base(mine.resellerId, mine.userId),
        codeIds: [overdue.id],
        soldAt: new Date(NOW.getTime() - 49 * HOUR),
      });
      await reportCodesSold({
        ...base(mine.resellerId, mine.userId),
        codeIds: [fresh.id],
        soldAt: new Date(NOW.getTime() - 1 * HOUR),
      });

      const ids = (r: Awaited<ReturnType<typeof buildResellerReport>>) =>
        r.watchlists.remittance.map((w) => w.codeId);

      const nowReport = await buildResellerReport(new Date());
      expect(ids(nowReport)).toContain(overdue.id);
      expect(ids(nowReport)).not.toContain(fresh.id);
      const entry = nowReport.watchlists.remittance.find(
        (w) => w.codeId === overdue.id
      )!;
      expect(entry).toMatchObject({
        resellerId: mine.resellerId,
        sequenceLabel: overdue.label,
        slaHours: 48,
        overdue: true,
      });
      expect(entry.overdueHours).toBeGreaterThanOrEqual(0);

      // 48 h after the fresh report the same code joins the list; a minute before it does not
      const deadline =
        (await row(fresh.id)).soldReportedAt!.getTime() + 48 * HOUR;
      expect(
        ids(await buildResellerReport(new Date(deadline - 60_000)))
      ).not.toContain(fresh.id);
      expect(
        ids(await buildResellerReport(new Date(deadline + 60_000)))
      ).toContain(fresh.id);
    });
  }
);
