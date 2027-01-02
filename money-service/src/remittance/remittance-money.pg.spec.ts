/**
 * Remittance Agent, Milestone 3, against a REAL PostgreSQL: the real services, connected as the
 * least-privilege `money_svc` role, with every table, CHECK, index and trigger of the migrations.
 *
 * What it proves that the unit specs cannot:
 *  - the two grant migrations are enough, and history cannot be changed;
 *  - the wallet always equals the sum of its ledger rows, also when two withdrawals race;
 *  - one transfer funds one balance once, whatever its letter case and with no network
 *    (the COALESCE index), and a re-imported treasury export adds nothing;
 *  - the program cannot be enabled while a required setting is unset.
 *
 * SKIPPED unless both are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows tagged with a random run id, and deletes the
 *                        unseeded remittance_* settings so the enable check starts from nothing
 *   CYCLE_PG_MONEY_URL   (optional) the money_svc URL; defaults to the same host with that user
 *
 * To run it on a throwaway database: start a scratch PostgreSQL 18, `CREATE ROLE money_svc LOGIN`,
 * create an empty database and apply the whole history with `prisma migrate deploy` (the role must
 * exist first, or the grant migrations are skipped). Then:
 *   npx jest src/remittance/remittance-money.pg.spec.ts --runInBand
 * The grants money_svc already holds in production on "User" and the configuration tables are not
 * in any migration, so the spec gives them itself (the lines of prisma/roles/roles.sql).
 */

import { createHash, randomBytes, randomInt } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Client } from 'pg';

import { PrismaService } from '../prisma/prisma.service';

import { RemittanceAgentService } from './remittance-agent.service';
import { RemittanceConfigAdminService } from './remittance-config-admin.service';
import { RemittanceConfigService } from './remittance-config.service';
import { ledgerDrift } from './remittance-ledger';
import { RemittanceTopupService } from './remittance-topup.service';
import { RemittanceTreasuryService } from './remittance-treasury.service';
import { RemittanceWithdrawalService } from './remittance-withdrawal.service';
import {
  agentCreateSchema,
  agentRailAccountSchema,
  countryPatchSchema,
  parseBody,
  railAccountAdminSchema,
  settingsPatchSchema,
  topupConfirmSchema,
  topupSubmitSchema,
  treasuryImportSchema,
  withdrawalRequestSchema,
} from './remittance.schemas';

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
const ADMIN = `admin-${RUN}`;
const USER = `agentuser-${RUN}`;
/** A country code no other run used (two letters). */
const letter = () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[randomInt(26)];
const COUNTRY = `${letter()}${letter()}`;

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest();

/** A random address with a right checksum; no real wallet. */
function tronAddress(): string {
  const body = Buffer.concat([Buffer.from([0x41]), randomBytes(20)]);
  const full = Buffer.concat([body, sha256(sha256(body)).subarray(0, 4)]);
  let value = BigInt(`0x${full.toString('hex')}`);
  let out = '';
  while (value > 0n) {
    out = ALPHABET[Number(value % 58n)] + out;
    value /= 58n;
  }
  return out;
}

const DELETE_UNSEEDED_SETTINGS = `DELETE FROM "SystemConfig" WHERE "key" LIKE 'remittance\\_%'
   AND "key" NOT IN ('remittance_monthly_retail_price_usd', 'remittance_plan_duration_days')`;

const TREASURY_ADDRESS = tronAddress();
const HASH = () => randomBytes(32).toString('hex');

const codeOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
    return 'ok';
  } catch (error) {
    const response = (
      error as { getResponse?: () => { code?: string } }
    ).getResponse?.();
    return response?.code ?? (error as Error).message;
  }
};

suite('Remittance money paths on a real PostgreSQL, as money_svc', () => {
  let db: Client;
  let prisma: PrismaClient;
  let config: RemittanceConfigAdminService;
  let agents: RemittanceAgentService;
  let topups: RemittanceTopupService;
  let withdrawals: RemittanceWithdrawalService;
  let treasury: RemittanceTreasuryService;
  let agent: { id: string; userId: string };
  const usdtHash = HASH();
  const payoutHash = HASH();

  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
    await db.query(
      `GRANT SELECT, UPDATE ON TABLE "User" TO money_svc;
       GRANT ALL ON TABLE "SystemConfig", "SystemConfigHistory" TO money_svc;`
    );
    await db.query(DELETE_UNSEEDED_SETTINGS);
    for (const id of [ADMIN, USER]) {
      await db.query(
        `INSERT INTO "User" ("id", "email", "twoFactorEnabled", "updatedAt")
         VALUES ($1, $2, false, now())`,
        [id, `${id}@example.com`]
      );
    }

    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: MONEY_URL }),
    });
    const service = prisma as unknown as PrismaService;
    config = new RemittanceConfigAdminService(service);
    agents = new RemittanceAgentService(service);
    topups = new RemittanceTopupService(
      service,
      new RemittanceConfigService(service)
    );
    withdrawals = new RemittanceWithdrawalService(service);
    treasury = new RemittanceTreasuryService(service);
  });

  afterAll(async () => {
    // Leave the settings as the migrations seed them, so the M1a spec can run on the same database.
    await db?.query(DELETE_UNSEEDED_SETTINGS);
    await prisma?.$disconnect();
    await db?.end();
  });

  const wallet = async () => {
    const { rows } = await db.query(
      `SELECT "lockedDepositUsdt"::numeric::float8 AS locked,
              "availableFloatUsdt"::numeric::float8 AS float,
              "pendingReservedUsdt"::numeric::float8 AS pending
         FROM "RemittanceAgentWallet" WHERE "agentId" = $1`,
      [agent.id]
    );
    return rows[0] as { locked: number; float: number; pending: number };
  };

  /** The invariant, computed by the database itself. */
  const bucketSums = async () => {
    const { rows } = await db.query(
      `SELECT "bucket", SUM("deltaUsdt")::float8 AS total
         FROM "RemittanceLedgerEntry" WHERE "agentId" = $1 GROUP BY "bucket"`,
      [agent.id]
    );
    return Object.fromEntries(
      rows.map((r: { bucket: string; total: number }) => [r.bucket, r.total])
    );
  };

  it('refuses to enable the program while a required setting is unset', async () => {
    const enable = parseBody(settingsPatchSchema, {
      settings: { programEnabled: true, feePct: '15' },
    });

    expect(await codeOf(config.updateSettings(ADMIN, enable))).toBe(
      'REMITTANCE_REQUIRED_SETTINGS_UNSET'
    );
    // Nothing of the refused request was saved.
    const fee = await db.query(
      `SELECT 1 FROM "SystemConfig" WHERE "key" = 'remittance_fee_pct'`
    );
    expect(fee.rowCount).toBe(0);
  });

  it('saves trimmed values with their history, then enables', async () => {
    await config.updateSettings(
      ADMIN,
      parseBody(settingsPatchSchema, {
        settings: {
          feePct: ' 15 \n',
          paymentTtlMinutes: 30,
          slaOperatingSeconds: '10800',
          urgentGraceSeconds: '3600',
          appealWindowBusDays: '5',
          proofRetentionDays: '90',
          treasuryTronAddress: ` ${TREASURY_ADDRESS} `,
          treasuryWiseInstructionsRef: 'WISE-INSTRUCTIONS',
        },
        reason: 'first setup',
      })
    );
    const view = await config.updateSettings(
      ADMIN,
      parseBody(settingsPatchSchema, { settings: { programEnabled: 'true' } })
    );

    expect(view.settings.filter((s) => s.value === null)).toEqual([]);
    const history = await db.query(
      `SELECT "newValue" FROM "SystemConfigHistory"
        WHERE "changedBy" = $1 AND "configKey" = 'remittance_fee_pct'`,
      [ADMIN]
    );
    expect(history.rows).toEqual([{ newValue: '15' }]);
  });

  it('onboards an agent only with a review, and activates only with 2FA', async () => {
    await config.upsertCountry(
      ADMIN,
      COUNTRY,
      parseBody(countryPatchSchema, {
        currencyCode: 'thb',
        fxRiskTier: 'TIER_1',
        fxBufferPct: '0.5',
        allowedSettlementRails: ['USDT', 'WISE_BUSINESS'],
        maxDeficitCapUsd: '1000',
        minTopupBatchUsd: '100',
        paymentTtlMinutes: 30,
        slaOperatingSeconds: 10800,
        urgentGraceSeconds: 3600,
        appealWindowBusDays: 5,
        newPayeeAffinityDays: 1,
        railRules: {},
        minHealthyAgents: 2,
      })
    );
    const created = await agents.create(
      ADMIN,
      parseBody(agentCreateSchema, {
        userEmail: `${USER}@example.com`,
        countryCode: COUNTRY,
        agentHandle: `agent-${RUN}`,
        legalName: 'Test Agent',
        timezone: 'Asia/Bangkok',
        operatingHours: {},
        maxConcurrentTickets: 5,
        hardCapPendingUsdt: '500',
        replenishThresholdUsdt: '50',
        clawbackHoldDays: 14,
        agreementTemplateVersion: 'v1',
        agreementLang: 'en',
        kycDetails: { idType: 'passport' },
      })
    );
    agent = { id: created.id, userId: USER };
    const activate = () =>
      agents.changeStatus(ADMIN, agent.id, {
        action: 'activate',
        reason: 'ready',
      });

    expect(await codeOf(activate())).toBe('REMITTANCE_AGENT_NOT_APPROVED');
    expect(
      await codeOf(
        agents.recordCreditReview(ADMIN, agent.id, {
          reviewType: 'ONBOARDING',
          staticScore: 60,
          scoreBreakdown: {},
          decision: 'APPROVED_A',
        })
      )
    ).toBe('REMITTANCE_SCORE_TOO_LOW');
    await agents.recordCreditReview(ADMIN, agent.id, {
      reviewType: 'ONBOARDING',
      staticScore: 85,
      scoreBreakdown: {},
      decision: 'APPROVED_A',
    });
    expect(await codeOf(activate())).toBe('REMITTANCE_AGENT_2FA_REQUIRED');
    await db.query(
      `UPDATE "User" SET "twoFactorEnabled" = true WHERE "id" = $1`,
      [USER]
    );
    expect(await codeOf(activate())).toBe('ok');

    const kyc = await db.query(
      `SELECT "kycDetailsEncrypted" FROM "RemittanceAgent" WHERE "id" = $1`,
      [agent.id]
    );
    expect(kyc.rows[0].kycDetailsEncrypted).toMatch(/^v1:/);
    expect(kyc.rows[0].kycDetailsEncrypted).not.toContain('passport');
  });

  it('keeps a rail account number encrypted, and only its owner or a revealing admin reaches it', async () => {
    const added = (await agents.agentRailAccountAction(
      agent,
      parseBody(agentRailAccountSchema, {
        action: 'add',
        railCode: 'promptpay',
        bankOrWalletName: 'Test Bank',
        holderNameLegal: 'Test Agent',
        accountIdentifier: '123 456 7890',
      })
    )) as { id: string; status: string; displayLabelMasked: string };
    expect(added).toMatchObject({
      status: 'DRAFT',
      displayLabelMasked: '••••7890',
    });
    expect(added).not.toHaveProperty('accountIdentifierEncrypted');

    const stored = await db.query(
      `SELECT "accountIdentifierEncrypted" AS secret FROM "RemittanceAgentRailAccount" WHERE "id" = $1`,
      [added.id]
    );
    expect(stored.rows[0].secret).toMatch(/^v1:/);
    expect(stored.rows[0].secret).not.toContain('7890');

    const act = (input: object) =>
      agents.adminRailAccountAction(
        ADMIN,
        agent.id,
        added.id,
        parseBody(railAccountAdminSchema, input)
      );
    const verified = (await act({
      action: 'verify',
      microTestPassed: true,
      reason: 'micro-test arrived',
    })) as { status: string; microTestVerifiedAt: Date | null };
    expect(verified.status).toBe('ACTIVE');
    expect(verified.microTestVerifiedAt).not.toBeNull();
    expect(await act({ action: 'reveal', reason: 'send test' })).toEqual({
      id: added.id,
      accountIdentifier: '123 456 7890',
    });

    const pause = (agentId: string) =>
      agents.agentRailAccountAction(
        { id: agentId, userId: USER },
        { action: 'pause', railAccountId: added.id }
      );
    expect(await codeOf(pause(`not-${agent.id}`))).toBe('NOT_FOUND');
    expect(await codeOf(pause(agent.id))).toBe('ok');
  });

  it('counts one transfer once, whatever its case and with no network', async () => {
    const report = (ref: string) =>
      topups.submit(
        agent,
        parseBody(topupSubmitSchema, {
          rail: 'WISE_BUSINESS',
          txHashOrProviderRef: ref,
          expectedUsdValue: '200',
        })
      );

    const first = await report(`  WISE-${RUN}-A `);
    expect(first.txHashOrProviderRef).toBe(`wise-${RUN}-a`);
    expect(first.network).toBeNull();
    expect(await codeOf(report(`wise-${RUN}-A`))).toBe(
      'REMITTANCE_TOPUP_DUPLICATE'
    );

    // A rejected report frees the reference again.
    await topups.reject(ADMIN, first.id, 'wrong amount');
    expect(await codeOf(report(`wise-${RUN}-a`))).toBe('ok');
  });

  it('credits a verified top-up into the two buckets, once', async () => {
    const topup = await topups.submit(
      agent,
      parseBody(topupSubmitSchema, {
        rail: 'USDT',
        network: 'TRC20',
        txHashOrProviderRef: usdtHash.toUpperCase(),
        expectedUsdValue: '500',
      })
    );
    expect(topup.destinationAddressOrRef).toBe(TREASURY_ADDRESS);
    const confirm = (over: object) =>
      topups.confirm(
        ADMIN,
        topup.id,
        parseBody(topupConfirmSchema, {
          netReceivedUsdt: '500',
          allocatedToLockedUsdt: '150',
          allocatedToFloatUsdt: '350',
          transferFeeUsd: '1',
          confirmations: 20,
          kytResult: 'CLEAN',
          ...over,
        })
      );

    // Nobody approves their own agent account.
    expect(await codeOf(topups.reject(USER, topup.id, 'my own top-up'))).toBe(
      'REMITTANCE_SELF_APPROVAL'
    );
    expect(await codeOf(confirm({ confirmations: 5 }))).toBe(
      'REMITTANCE_NOT_ENOUGH_CONFIRMATIONS'
    );
    expect(await codeOf(confirm({ allocatedToFloatUsdt: '349' }))).toBe(
      'REMITTANCE_ALLOCATION_MISMATCH'
    );
    const held = await confirm({ kytResult: 'FLAGGED' });
    expect(held?.status).toBe('KYT_HOLD');
    expect(await wallet()).toEqual({ locked: 0, float: 0, pending: 0 });

    const results = await Promise.all([
      codeOf(confirm({})),
      codeOf(confirm({})),
    ]);
    expect(results.filter((r) => r === 'ok')).toHaveLength(1);
    expect(await wallet()).toEqual({ locked: 150, float: 350, pending: 0 });
    expect(await bucketSums()).toEqual({ LOCKED: 150, FLOAT: 350 });
  });

  const withdraw = (amountUsdt: string, destination = tronAddress()) =>
    withdrawals.request(
      agent,
      parseBody(withdrawalRequestSchema, {
        amountUsdt,
        rail: 'USDT',
        network: 'TRC20',
        destination,
      })
    );

  it('lets exactly one of two racing withdrawals take the float', async () => {
    const results = await Promise.all([
      codeOf(withdraw('200')),
      codeOf(withdraw('200')),
    ]);

    expect(results.sort()).toEqual(
      ['REMITTANCE_INSUFFICIENT_BALANCE', 'ok'].sort()
    );
    expect(await wallet()).toEqual({ locked: 150, float: 150, pending: 0 });
    const rows = await db.query(
      `SELECT 1 FROM "RemittanceAgentWithdrawal" WHERE "agentId" = $1`,
      [agent.id]
    );
    expect(rows.rowCount).toBe(1);
  });

  it('pays, rejects and refuses for a banned account', async () => {
    const [first] = await withdrawals.list('REQUESTED');
    const paid = first as { id: string };
    await withdrawals.approve(ADMIN, paid.id);
    const shown = await withdrawals.reveal(ADMIN, paid.id, 'to pay it');
    expect(shown).toMatchObject({ rail: 'USDT', network: 'TRC20' });
    expect(shown.destination).toMatch(/^T/);
    expect(paid).not.toHaveProperty('destinationEncrypted');
    await db.query(
      `UPDATE "User" SET "accountStatus" = 'BANNED' WHERE "id" = $1`,
      [USER]
    );
    const markPaid = () =>
      withdrawals.markPaid(ADMIN, paid.id, {
        txHashOrRef: payoutHash,
        feeUsdt: '1',
      });
    expect(await codeOf(markPaid())).toBe(
      'REMITTANCE_AGENT_ACCOUNT_NOT_ACTIVE'
    );
    expect(await codeOf(withdraw('1'))).toBe(
      'REMITTANCE_AGENT_ACCOUNT_NOT_ACTIVE'
    );
    await db.query(
      `UPDATE "User" SET "accountStatus" = 'ACTIVE' WHERE "id" = $1`,
      [USER]
    );
    const done = await markPaid();
    expect(done?.status).toBe('PAID');
    expect(done?.netSentUsdt?.toString()).toBe('199');
    expect(await codeOf(markPaid())).toBe(
      'REMITTANCE_WITHDRAWAL_STATUS_CONFLICT'
    );

    const second = await withdraw('50');
    await withdrawals.reject(ADMIN, second.id, 'agent asked to');

    expect(await wallet()).toEqual({ locked: 150, float: 150, pending: 0 });
    expect(await bucketSums()).toEqual({
      LOCKED: 150,
      FLOAT: 150,
      MEMO: 0,
    });
    expect(
      await ledgerDrift(prisma as unknown as PrismaService, agent.id)
    ).toEqual([]);
  });

  it('refuses a change to the ledger even to money_svc', async () => {
    await expect(
      prisma.$executeRaw`UPDATE "RemittanceLedgerEntry" SET "reason" = 'x' WHERE "agentId" = ${agent.id}`
    ).rejects.toThrow(/permission denied/);
    await expect(
      prisma.$executeRaw`DELETE FROM "RemittanceTreasuryLedgerEntry"`
    ).rejects.toThrow(/permission denied/);
  });

  it('imports a treasury export once, matching the transfers', async () => {
    const { rows } = parseBody(treasuryImportSchema, {
      rows: [
        {
          direction: 'DEPOSIT',
          rail: 'USDT',
          network: 'TRC20',
          asset: 'USDT',
          amount: '500',
          txHashOrRef: usdtHash,
          txDateUtc: '2027-01-02T00:00:00Z',
        },
        {
          direction: 'OFFRAMP_OUT',
          rail: 'USDT',
          network: 'TRC20',
          asset: 'USDT',
          amount: '199',
          txHashOrRef: payoutHash,
          txDateUtc: '2027-01-02T01:00:00Z',
        },
        {
          direction: 'EXCHANGE_TRANSFER',
          rail: 'USDT',
          network: 'TRC20',
          asset: 'USDT',
          amount: '100',
          txHashOrRef: HASH(),
          txDateUtc: '2027-01-02T02:00:00Z',
        },
        {
          direction: 'WISE_IN',
          rail: 'WISE_BUSINESS',
          asset: 'USD',
          amount: '5',
          txHashOrRef: `bank-${RUN}`,
          txDateUtc: '2027-01-02T03:00:00Z',
        },
      ],
    });

    const first = await treasury.import(ADMIN, rows);
    const again = await treasury.import(
      ADMIN,
      rows.map((r) => ({ ...r, txHashOrRef: r.txHashOrRef.toUpperCase() }))
    );

    expect(first).toMatchObject({
      received: 4,
      inserted: 4,
      duplicates: 0,
      byStatus: {
        MATCHED_TOPUP: 1,
        MATCHED_WITHDRAWAL: 1,
        TREASURY_HOP: 1,
        UNMATCHED: 1,
      },
    });
    expect(again).toMatchObject({ inserted: 0, duplicates: 4 });
  });
});
