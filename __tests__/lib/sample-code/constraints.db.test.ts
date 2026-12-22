/**
 * @jest-environment node
 */

/**
 * Free sample codes against a real PostgreSQL: the hand-written CHECKs and partial unique index of
 * migration 20261222010000, and the issue / search / revoke / export code on real SQL (including
 * two issuers racing for one reseller's cap).
 *
 * Skipped unless SAMPLE_CODE_TEST_DATABASE_URL points at a THROWAWAY database on this machine with
 * every migration applied (`prisma migrate deploy`). Any other host is refused: this test writes.
 */

const TEST_URL = process.env['SAMPLE_CODE_TEST_DATABASE_URL'];
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

if (TEST_URL) {
  if (!LOOPBACK.includes(new URL(TEST_URL).hostname)) {
    throw new Error('SAMPLE_CODE_TEST_DATABASE_URL must be a loopback address');
  }
  process.env['DATABASE_URL'] = TEST_URL;
}

// the shared admin helpers import the session, which builds the auth adapter on load
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: jest.fn(),
}));
// the app always asks for TLS; a throwaway loopback server has none
jest.mock('@/lib/db/postgres-tls', () => ({
  __esModule: true,
  buildPostgresSslOptions: () => false,
}));
jest.mock('@vercel/functions', () => ({
  __esModule: true,
  attachDatabasePool: jest.fn(),
}));

import { Pool } from 'pg';

const describeDb = TEST_URL ? describe : describe.skip;

describeDb('free sample codes on PostgreSQL', () => {
  jest.setTimeout(60_000);

  let pool: Pool;
  let issue: typeof import('@/lib/sample-code/issue');
  let ops: typeof import('@/lib/sample-code/admin-ops');
  let db: typeof import('@/lib/db/prisma');

  const run = Date.now().toString(36);
  const handle = `T${run.slice(-6).toUpperCase()}`;
  const resellerId = `res-${run}`;
  const contractId = `con-${run}`;
  const adminId = `admin-${run}`;

  const code = (suffix = '') =>
    `FREE-DAVIN-${(suffix + 'ABCDEFGHJK').slice(0, 10)}`;

  async function insertBatch(
    over: Record<string, unknown> = {}
  ): Promise<string> {
    const row = {
      id: `b-${Math.random().toString(36).slice(2)}`,
      batchNumber: `FS-${Math.random().toString(36).slice(2)}`,
      holderType: 'ADMIN',
      holderUserId: adminId,
      holderResellerId: null,
      codeCount: 1,
      trialDays: 7,
      expiresAt: new Date(Date.now() + 86_400_000),
      createdBy: adminId,
      ...over,
    };
    await insert('SampleCodeBatch', row);
    return row.id as string;
  }

  async function insert(
    table: string,
    row: Record<string, unknown>
  ): Promise<void> {
    const columns = Object.keys(row);
    await pool.query(
      `INSERT INTO "${table}" (${columns.map((c) => `"${c}"`).join(', ')}) ` +
        `VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(row)
    );
  }

  async function insertCode(over: Record<string, unknown> = {}): Promise<void> {
    const batchId = await insertBatch();
    const unique = Math.random().toString(36).slice(2);
    await insert('SampleCode', {
      id: `c-${unique}`,
      code: code(
        Array.from(
          { length: 10 },
          () =>
            '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random() * 31)]
        ).join('')
      ),
      sequenceLabel: `L-${unique}`,
      batchId,
      holderType: 'ADMIN',
      holderUserId: adminId,
      holderResellerId: null,
      trialDays: 7,
      expiresAt: new Date(Date.now() + 86_400_000),
      updatedAt: new Date(),
      ...over,
    });
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_URL });
    issue = await import('@/lib/sample-code/issue');
    ops = await import('@/lib/sample-code/admin-ops');
    db = await import('@/lib/db/prisma');

    await insert('ResellerProfile', {
      id: resellerId,
      userId: `user-${run}`,
      partnerHandle: handle,
      fullLegalName: 'Test Reseller',
      country: 'TH',
      primaryChannelUrl: 'https://example.com/channel',
      primaryPlatform: 'TIKTOK',
      contactEmail: 'reseller@example.com',
      messagingChannel: 'LINE',
      messagingHandle: 'test',
      utmUrl: 'https://example.com/?utm=1',
      payoutMethod: 'WISE',
      status: 'ACTIVE',
      createdBy: adminId,
      updatedAt: new Date(),
    });
    await db.prisma.resellerContract.create({
      data: {
        id: contractId,
        contractNumber: `DT-TEST-${run}`,
        resellerId,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 30 * 86_400_000),
        status: 'ACTIVE',
        pricingMode: 'CONTRACT_LOCKED',
        wholesalePriceUsd: 1,
        retailPriceUsd: 2,
        codeDurationDays: 30,
        initialBatchSize: 10,
        maxUnpaidCodes: 10,
        pendingCodeTtlDays: 90,
        remittanceSlaHours: 48,
        viewBonusRatePer1kUsd: 0,
        viewBonusCapUsd: 0,
        viewBonusWindowDays: 30,
        minGeoSharePct: 50.01,
        eligibleCountries: ['TH'],
        allowedPlatforms: ['TIKTOK'],
        bonusGeoMode: 'VIEWS_ONLY',
        bonusGeoPlatforms: [],
        bonusPayoutTerms: 'MONTHLY_5TH_BY_10TH',
        bonusEvidenceMode: 'VIDEO_RECORDING',
        bonusMinPayoutUsd: 0,
        governingJurisdiction: 'Thailand',
        localCourtVenue: 'Bangkok',
        agreementTemplateVersion: 'v3.3',
        agreementLanguage: 'EN',
        signedAt: new Date(),
        signedDocumentKey: 'reseller-contracts/test/signed.pdf',
        scheduleASha256: 'x'.repeat(64),
        createdBy: adminId,
      },
    });
  });

  afterAll(async () => {
    await db?.prisma.$disconnect();
    await pool?.end();
  });

  describe('constraints', () => {
    const violates = (constraint: string) =>
      expect.objectContaining({ constraint });

    it('accepts a well-formed row', async () => {
      await expect(insertCode()).resolves.toBeUndefined();
    });

    it.each([
      ['SampleCode_format_chk', { code: 'DAVIN-TON-ABCDEFGHJK' }],
      ['SampleCode_format_chk', { code: 'FREE-TON-ABCDEFGHJ0' }],
      ['SampleCode_status_chk', { status: 'EXPIRED' }],
      ['SampleCode_holder_chk', { holderType: 'USER' }],
      ['SampleCode_holder_chk', { holderType: 'RESELLER' }],
      ['SampleCode_holder_chk', { holderResellerId: 'res-x' }],
      ['SampleCode_redeemed_chk', { status: 'REDEEMED' }],
      [
        'SampleCode_redeemed_chk',
        { redeemedByUserId: 'u-x', redeemedAt: new Date() },
      ],
      ['SampleCode_revoked_chk', { status: 'REVOKED' }],
      ['SampleCode_revoked_chk', { revokedAt: new Date() }],
      ['SampleCode_trialDays_chk', { trialDays: 0 }],
      ['SampleCode_trialDays_chk', { trialDays: 31 }],
    ])('%s refuses %p', async (constraint, over) => {
      await expect(insertCode(over)).rejects.toEqual(violates(constraint));
    });

    it.each([
      ['SampleCodeBatch_holder_chk', { holderType: 'RESELLER' }],
      ['SampleCodeBatch_codeCount_chk', { codeCount: 0 }],
      ['SampleCodeBatch_trialDays_chk', { trialDays: 31 }],
    ])('%s refuses %p', async (constraint, over) => {
      await expect(insertBatch(over)).rejects.toEqual(violates(constraint));
    });

    it('allows one redeemed sample per account, ever', async () => {
      const redeemed = {
        status: 'REDEEMED',
        redeemedByUserId: `u-${run}`,
        redeemedAt: new Date(),
      };
      await insertCode(redeemed);
      await expect(insertCode(redeemed)).rejects.toEqual(
        violates('SampleCode_one_per_user')
      );
    });

    it('keeps any number of unredeemed codes (the index is partial)', async () => {
      await insertCode();
      await expect(insertCode()).resolves.toBeUndefined();
    });

    it('keeps a batch that has codes from being deleted', async () => {
      const batchId = await insertBatch();
      await insertCode({ batchId });
      await expect(
        pool.query('DELETE FROM "SampleCodeBatch" WHERE "id" = $1', [batchId])
      ).rejects.toEqual(violates('SampleCode_batchId_fkey'));
    });
  });

  describe('issue, search, revoke and export', () => {
    it('issues to the admin and to a reseller, then lists, exports and revokes', async () => {
      const mine = await issue.issueSampleBatch(
        { holderType: 'ADMIN', count: 3 },
        adminId,
        '127.0.0.1'
      );
      const theirs = await issue.issueSampleBatch(
        { holderType: 'RESELLER', resellerId, count: 4, campaign: '=x' },
        adminId,
        null
      );

      const own = await ops.searchCodes(
        { mine: '1', batchId: mine.id },
        adminId,
        { page: 1, pageSize: 50 }
      );
      expect(own.codes).toHaveLength(3);
      const first = own.codes[0]!;
      expect(first.code).toMatch(/^FREE-DAVIN-/);
      const byLast4 = await ops.searchCodes(
        { last4: first.code.slice(-4), batchId: mine.id },
        adminId,
        { page: 1, pageSize: 50 }
      );
      expect(byLast4.codes.map((c) => c.id)).toContain(first.id);

      await ops.markHandedOut(first.id, 'meetup', adminId, null);
      await ops.revokeSampleCode(
        first.id,
        'handed to the wrong person',
        adminId,
        null
      );
      await expect(
        ops.revokeSampleCode(first.id, 'second attempt here', adminId, null)
      ).rejects.toMatchObject({ code: 'CODE_NOT_REVOCABLE' });
      await expect(
        ops.revokeUnusedInBatch(mine.id, 'campaign cancelled', adminId, null)
      ).resolves.toEqual({ revoked: 2 });

      const exported = await ops.exportBatchCsv(theirs.id, adminId, null);
      expect(exported.csv.trimEnd().split('\r\n')).toHaveLength(5);
      expect(exported.csv).toContain(`FREE-${handle}-`);

      const list = await ops.listBatches(
        { page: 1, pageSize: 50 },
        { resellerId }
      );
      expect(list.batches).toHaveLength(1);
      expect(list.batches[0]).toMatchObject({
        holderLabel: handle,
        counts: { available: 4, redeemed: 0, expired: 0, revoked: 0 },
      });

      const holders = await ops.listHolders();
      expect(
        holders.holders.find((h) => h.resellerId === resellerId)
      ).toMatchObject({ outstanding: 4, cap: 50 });

      // no audit row carries a code
      const audit = await pool.query(
        'SELECT "action", "metadata"::text AS m FROM "ResellerAuditLog" WHERE "actorId" = $1',
        [adminId]
      );
      expect(new Set(audit.rows.map((r) => r.action))).toEqual(
        new Set([
          'SAMPLE_BATCH_ISSUED',
          'SAMPLE_CODES_EXPORTED',
          'SAMPLE_CODE_REVOKED',
          'SAMPLE_CODE_HANDED_OUT',
        ])
      );
      expect(
        audit.rows.filter((r) => /FREE-[A-Z0-9]+-[2-9A-Z]{10}/.test(r.m))
      ).toEqual([]);
    });

    it('lets only one of two issuers past the cap when they race', async () => {
      // 4 codes are outstanding from the test above and the cap is 50
      const attempt = () =>
        issue.issueSampleBatch(
          { holderType: 'RESELLER', resellerId, count: 30 },
          adminId,
          null
        );
      const results = await Promise.allSettled([attempt(), attempt()]);
      expect(results.map((r) => r.status).sort()).toEqual([
        'fulfilled',
        'rejected',
      ]);
      const refused = results.find((r) => r.status === 'rejected');
      expect((refused as PromiseRejectedResult).reason).toMatchObject({
        code: 'OUTSTANDING_CAP_EXCEEDED',
      });
      const count = await db.prisma.sampleCode.count({
        where: { holderResellerId: resellerId, status: 'ACTIVE' },
      });
      expect(count).toBe(34);
    });

    it('refuses a reseller whose contract has ended although the profile is ACTIVE', async () => {
      await db.prisma.resellerContract.update({
        where: { id: contractId },
        data: { status: 'EXPIRED' },
      });
      await expect(
        issue.issueSampleBatch(
          { holderType: 'RESELLER', resellerId, count: 1 },
          adminId,
          null
        )
      ).rejects.toMatchObject({ code: 'CONTRACT_NOT_ACTIVE' });
    });
  });
});
