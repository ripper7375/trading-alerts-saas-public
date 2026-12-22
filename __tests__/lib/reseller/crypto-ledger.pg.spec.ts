/**
 * @jest-environment node
 */

/**
 * Milestone 6b against a REAL PostgreSQL, through the real ops and Prisma client: the import and its
 * repeat (unique key), the case-insensitive TXID match, the write to a CONFIRMED settlement under
 * its guard trigger, the totals query, the CSV, the named CHECKs and the absent money_svc grant.
 *
 * SKIPPED unless BOTH are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it EMPTIES "BinanceThLedgerEntry" and inserts tagged reseller rows
 * The database needs the whole migration history (`prisma migrate deploy`); for the grant test, the
 * `money_svc` role with prisma/roles/roles.sql.
 * Run: CYCLE_PG_URL=... CYCLE_PG_ALLOW_WIPE=yes npx jest --testMatch '**\/__tests__/lib/reseller/crypto-ledger.pg.spec.ts' --coverage=false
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
import {
  buildCryptoLedgerCsv,
  importCryptoLedger,
  listCryptoLedger,
} from '@/lib/reseller/crypto-ledger-ops';

import {
  RESELLER_WALLET,
  buildBinanceXlsx,
  row,
  type RowInput,
} from '../../helpers/binance-th-xlsx';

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
const NOW = new Date().toISOString();
const txid = (): string => randomBytes(32).toString('hex');

suite('the Binance TH ledger on PostgreSQL', () => {
  let db: Client;
  const resellerId = `${RUN}-prof`;
  const contractId = `${RUN}-ctr`;
  const settlementId = `${RUN}-set`;
  const paid = txid();
  const personal = txid();

  const insert = async (table: string, values: Record<string, unknown>) => {
    const keys = Object.keys(values);
    await db.query(
      `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys
        .map((_, i) => `$${i + 1}`)
        .join(', ')})`,
      Object.values(values)
    );
  };
  const upload = (rows: RowInput[]) =>
    importCryptoLedger({
      bytes: buildBinanceXlsx({ type: 'Deposit', rows: rows.map(row) }),
      adminId: `${RUN}-admin`,
      ipAddress: null,
    });
  const settlementRow = async () =>
    (
      await db.query(
        `SELECT "status", "valueThb"::text AS "valueThb", "txSourceAddress"
         FROM "ResellerSettlement" WHERE "id" = $1`,
        [settlementId]
      )
    ).rows[0];

  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
    await db.query('DELETE FROM "BinanceThLedgerEntry"');
    await insert('User', {
      id: `${RUN}-user`,
      email: `${RUN}@example.test`,
      updatedAt: NOW,
    });
    await insert('ResellerProfile', {
      id: resellerId,
      userId: `${RUN}-user`,
      partnerHandle: `L${RUN}`.toUpperCase().slice(0, 12),
      fullLegalName: 'Test Creator',
      country: 'TH',
      primaryChannelUrl: 'https://example.test/c',
      primaryPlatform: 'TIKTOK',
      contactEmail: 'creator@example.test',
      messagingChannel: 'LINE',
      messagingHandle: '@c',
      utmUrl: 'https://example.test/?utm=c',
      payoutMethod: 'USDT_TRC20',
      registeredTronWallet: RESELLER_WALLET,
      status: 'ACTIVE',
      createdBy: 'admin',
      updatedAt: NOW,
    });
    await insert('ResellerContract', {
      id: contractId,
      contractNumber: `DT-${RUN}`,
      resellerId,
      startDate: NOW,
      endDate: new Date(Date.now() + 300 * 86_400_000).toISOString(),
      status: 'DRAFT',
      pricingMode: 'CONTRACT_LOCKED',
      wholesalePriceUsd: '100.00',
      retailPriceUsd: '200.00',
      codeDurationDays: 30,
      initialBatchSize: 5,
      maxUnpaidCodes: 10,
      pendingCodeTtlDays: 30,
      remittanceSlaHours: 48,
      viewBonusRatePer1kUsd: '1.50',
      viewBonusCapUsd: '30.00',
      viewBonusWindowDays: 30,
      minGeoSharePct: '60.00',
      allowedPlatforms: JSON.stringify([
        'INSTAGRAM_REELS',
        'TIKTOK',
        'YOUTUBE_SHORTS',
      ]),
      bonusGeoMode: 'VIEWS_AND_GEO',
      bonusGeoPlatforms: JSON.stringify([
        'INSTAGRAM_REELS',
        'TIKTOK',
        'YOUTUBE_SHORTS',
      ]),
      bonusPayoutTerms: 'PER_CLAIM_7BD',
      bonusEvidenceMode: 'IMAGE_SCREENSHOT',
      bonusMinPayoutUsd: '0.00',
      eligibleCountries: JSON.stringify(['TH']),
      governingJurisdiction: 'Test',
      localCourtVenue: 'Test',
      agreementTemplateVersion: 'v3.1',
      agreementLanguage: 'EN',
      scheduleASha256: 'a'.repeat(64),
      createdBy: 'admin',
      updatedAt: NOW,
    });
  });

  afterAll(async () => {
    await db?.end();
    await (prisma as { $disconnect?: () => Promise<void> }).$disconnect?.();
  });

  it('stores each row once and matches a TXID whose settlement was confirmed', async () => {
    await insert('ResellerSettlement', {
      id: settlementId,
      reference: `RS${RUN}`.toUpperCase(),
      resellerId,
      contractId,
      paymentMethod: 'USDT_TRC20',
      externalTransactionRef: paid,
      codeCount: 1,
      unitWholesalePriceUsd: '100.00',
      totalAmountUsd: '100.00',
      currency: 'USD',
      priceSource: 'CONTRACT_LOCKED',
      priceResolvedAt: NOW,
      status: 'CONFIRMED',
      amountReceivedUsd: '100.00',
      paidAt: NOW,
      verifiedBy: 'admin',
      verifiedAt: NOW,
      updatedAt: NOW,
    });

    const rows = [
      { txid: paid.toUpperCase(), valueThb: '3450.50' },
      { txid: personal, amount: '0.00000001', valueThb: '0.01' },
    ];
    const first = await upload(rows);
    const second = await upload(rows);

    expect(first).toMatchObject({
      inserted: 2,
      matching: { matchedSettlement: 1 },
    });
    expect(second).toMatchObject({
      inserted: 0,
      alreadyStored: 2,
      conflictingTxids: [],
      matching: { matchedSettlement: 0, needsReview: 0 },
    });
    expect(await settlementRow()).toEqual({
      status: 'CONFIRMED',
      valueThb: '3450.50',
      txSourceAddress: RESELLER_WALLET,
    });
  });

  it('totals and exports what it stored, with exact decimals', async () => {
    const { totals, pagination, entries } = await listCryptoLedger({
      page: 1,
      pageSize: 25,
      from: '2026-12-18',
      to: '2026-12-18',
    });
    expect(pagination.total).toBe(2);
    expect(totals.davintrade.deposit).toEqual({
      count: 1,
      usd: '100.00',
      thb: '3450.50',
      withoutThb: 0,
    });
    expect(totals.personal.deposit.thb).toBe('0.01');
    expect(entries.find((e) => e.txid === personal)?.amount).toBe('0.00000001');
    const { csv, rowCount } = await buildCryptoLedgerCsv({});
    expect(rowCount).toBe(2);
    expect(csv).toContain(',0.00000001,');
  });

  it('writes the audit row (append-only table)', async () => {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM "ResellerAuditLog"
       WHERE "action" = 'CRYPTO_LEDGER_IMPORTED' AND "actorId" = $1`,
      [`${RUN}-admin`]
    );
    expect(rows[0].n).toBe(2);
  });

  it('imports an export of a period with no transactions', async () => {
    const result = await upload([]);
    expect(result).toMatchObject({
      rowsInFile: 0,
      inserted: 0,
      alreadyStored: 0,
    });
  });

  it.each([
    ['direction', `"direction" = 'SIDEWAYS'`],
    ['matchStatus', `"matchStatus" = 'IGNORED'`],
    ['txid', `"txid" = upper("txid")`],
  ])('refuses a bad %s by a named CHECK', async (name, assignment) => {
    await expect(
      db.query(`UPDATE "BinanceThLedgerEntry" SET ${assignment}`)
    ).rejects.toMatchObject({
      constraint: `BinanceThLedgerEntry_${name}_chk`,
    });
  });

  it('wrote under a live guard trigger: a sealed settlement column is refused', async () => {
    await expect(
      db.query(
        'UPDATE "ResellerSettlement" SET "totalAmountUsd" = 1 WHERE "id" = $1',
        [settlementId]
      )
    ).rejects.toThrow(/sealed financial column/);
  });

  it('gives money_svc no privilege on the table', async () => {
    const { rows } = await db.query(
      `SELECT p AS privilege, has_table_privilege('money_svc', '"BinanceThLedgerEntry"', p) AS held
       FROM unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE']) AS p`
    );
    expect(rows.filter((r) => r.held)).toEqual([]);
  });
});
