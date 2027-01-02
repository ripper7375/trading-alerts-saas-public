/**
 * @jest-environment node
 */

/**
 * The Remittance tables against a REAL PostgreSQL (Remittance Agent, Milestone 1a), as created by
 * migrations 20270102000000 (tables), 20270102010000 (money_svc grants), 20270102020000 (seed)
 * and 20270102030000 (Milestone 3: money_svc reads and adds treasury rows).
 *
 * The unit test beside it (remittance-schema-sync.test.ts) compares files. This spec shows what the
 * database does: one transfer funds one balance once, whatever the letter case or an empty network; a
 * customer has one order that holds float; an order is born unconfirmed, keeps its quote and moves only
 * along legal edges; credited amounts stay as confirmed; the ledger and the audit log are append-only;
 * and money_svc can do its work and nothing more.
 *
 * It uses plain SQL through `pg` (no Prisma client) and tags everything it writes with a random run id.
 *
 * SKIPPED unless BOTH are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows (ids carry a random run id)
 *
 * To run it on a throwaway database (see .claude/architecture/database-traps.md):
 *   1. start a scratch PostgreSQL 18 (initdb on a high port, `Start-Process postgres.exe`);
 *   2. CREATE ROLE money_svc; create an empty database and apply the whole migration history to it with
 *      `prisma migrate deploy` (the role must exist first, or the grants are skipped);
 *   3. CYCLE_PG_URL=postgres://postgres@127.0.0.1:55432/<db> CYCLE_PG_ALLOW_WIPE=yes \
 *        npx jest --testMatch '**\/__tests__/lib/remittance/remittance-migration.pg.spec.ts' --coverage=false
 *   4. stop and remove the instance.
 */

import { randomBytes } from 'crypto';
import { Client } from 'pg';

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
const NOW = new Date('2027-01-02T00:00:00.000Z');
const CHECK = '23514';
const UNIQUE = '23505';
const FK = '23503';
const RESTRICT = '23001'; // restrict_violation: the guard triggers
const DENIED = '42501'; // insufficient_privilege

type Row = Record<string, unknown>;

let db: Client;
let seq = 0;
const uid = (kind: string): string => `${RUN}-${kind}-${++seq}`;
const param = (v: unknown): unknown =>
  v !== null &&
  typeof v === 'object' &&
  !(v instanceof Date) &&
  !Array.isArray(v)
    ? JSON.stringify(v)
    : v;

async function insert(table: string, row: Row): Promise<string> {
  const keys = Object.keys(row);
  await db.query(
    `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys
      .map((_, i) => `$${i + 1}`)
      .join(', ')})`,
    keys.map((k) => param(row[k]))
  );
  return String(row['id']);
}

async function update(table: string, id: string, set: Row): Promise<void> {
  const keys = Object.keys(set);
  await db.query(
    `UPDATE "${table}" SET ${keys.map((k, i) => `"${k}" = $${i + 1}`).join(', ')} WHERE "id" = $${keys.length + 1}`,
    [...keys.map((k) => param(set[k])), id]
  );
}

/** Run a statement and return the SQLSTATE it fails with, or 'ok'. */
async function sqlstate(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'ok';
  } catch (error) {
    return (error as { code?: string }).code ?? 'unknown';
  }
}

/** Every case must end in its SQLSTATE; the label tells which one did not. */
async function expectAll(
  cases: Array<[string, string, () => Promise<unknown>]>
): Promise<void> {
  const got: Array<[string, string]> = [];
  for (const [label, , run] of cases) got.push([label, await sqlstate(run)]);
  expect(got).toEqual(cases.map(([label, want]) => [label, want]));
}

const COUNTRY = `T${RUN}`;
let agentId = '';
let railId = '';

const country = (over: Row = {}): Row => ({
  countryCode: COUNTRY,
  currencyCode: 'MYR',
  fxRiskTier: 'TIER_1',
  fxBufferPct: '1',
  allowedSettlementRails: ['USDT', 'WISE_BUSINESS'],
  maxDeficitCapUsd: '40',
  minTopupBatchUsd: '300',
  paymentTtlMinutes: 45,
  slaOperatingSeconds: 10800,
  urgentGraceSeconds: 14400,
  appealWindowBusDays: 5,
  newPayeeAffinityDays: 0,
  railRulesJson: {},
  updatedBy: 'admin-1',
  updatedAt: NOW,
  ...over,
});
const agent = (over: Row = {}): Row => ({
  id: uid('agent'),
  userId: uid('user'),
  agentHandle: uid('HANDLE'),
  countryCode: COUNTRY,
  legalName: 'Test Agent',
  creditTier: 'B',
  staticScore: 80,
  dynamicScore: 80,
  timezone: 'Asia/Kuala_Lumpur',
  operatingHoursJson: {},
  holidaysJson: {},
  maxConcurrentTickets: 5,
  hardCapPendingUsdt: '200',
  replenishThresholdUsdt: '50',
  fairnessDeficitUsd: '0',
  completedVolumeUsd30d: '0',
  clawbackHoldDays: 30,
  agreementTemplateVersion: 'v1',
  agreementLang: 'en-US',
  updatedAt: NOW,
  ...over,
});
const railAccount = (over: Row = {}): Row => ({
  id: uid('rail'),
  agentId,
  countryCode: COUNTRY,
  railCode: 'DUITNOW',
  bankOrWalletName: 'Test Bank',
  holderNameLegal: 'Test Agent',
  accountIdentifierEncrypted: 'v1:x',
  displayLabelMasked: 'Test ••••1234',
  usedTodayLocal: '0',
  usedMonthLocal: '0',
  updatedAt: NOW,
  ...over,
});
const topup = (over: Row = {}): Row => ({
  id: uid('topup'),
  agentId,
  batchReference: uid('BATCH'),
  rail: 'USDT',
  network: 'TRC20',
  txHashOrProviderRef: uid('hash'),
  destinationAddressOrRef: 'treasury',
  expectedUsdValue: '500',
  transferFeeUsd: '1',
  allocatedToLockedUsdt: '150',
  allocatedToFloatUsdt: '350',
  kytStatus: 'PENDING',
  updatedAt: NOW,
  ...over,
});
const order = (over: Row = {}): Row => ({
  id: uid('order'),
  reference: uid('RMT'),
  userId: uid('user'),
  countryCode: COUNTRY,
  entrySource: 'WEB',
  planType: 'MONTHLY',
  subscriptionDurationDays: 30,
  retailPriceUsd: '20',
  remittanceFeePctSnapshot: '15',
  agentSettlementDebitUsdt: '17',
  localCurrency: 'MYR',
  localAmountQuoted: '84',
  fxRate: '4.1744',
  fxAsOf: NOW,
  fxBufferPctSnapshot: '1',
  assignedAgentId: agentId,
  assignedRailAccountId: railId,
  queueShareSnapshotJson: {},
  status: 'WAITING_PAYMENT',
  reserveState: 'HELD',
  paymentExpiresAt: new Date(NOW.getTime() + 2_700_000),
  idempotencyKey: uid('key'),
  updatedAt: NOW,
  ...over,
});
const ledger = (over: Row = {}): Row => ({
  id: uid('ledger'),
  agentId,
  entryType: 'FORCE_DEDUCT_FLOAT',
  bucket: 'FLOAT',
  deltaUsdt: '-17',
  balanceAfterUsdt: '333',
  actorType: 'ADMIN',
  idempotencyKey: uid('key'),
  ...over,
});
const confirmedBy = (type: string, id: string | null): Row => ({
  status: 'CONFIRMED',
  reserveState: 'SETTLED',
  confirmedByType: type,
  confirmedById: id,
  confirmedAt: NOW,
});
/** Moves an order through statuses that all keep the float held. */
const through = async (id: string, ...statuses: string[]): Promise<void> => {
  for (const status of statuses)
    await update('RemittanceOrder', id, { status });
};

suite('remittance tables on PostgreSQL', () => {
  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
    await insert('RemittanceCountryConfig', country());
    agentId = await insert('RemittanceAgent', agent());
    railId = await insert('RemittanceAgentRailAccount', railAccount());
  });
  afterAll(async () => {
    await db.end();
  });

  it('credits one transfer once: no second claim by letter case, by an empty network, or for Wise', async () => {
    const hash = uid('ab');
    const wise = uid('wise');
    const bank = { rail: 'WISE_BUSINESS', network: null };
    const first = await insert(
      'RemittanceAgentTopup',
      topup({ txHashOrProviderRef: hash })
    );
    await insert(
      'RemittanceAgentTopup',
      topup({ ...bank, txHashOrProviderRef: wise })
    );
    const claim = (over: Row) => () =>
      insert('RemittanceAgentTopup', topup(over));
    await expectAll([
      ['same hash', UNIQUE, claim({ txHashOrProviderRef: hash })],
      [
        'in capitals',
        UNIQUE,
        claim({ txHashOrProviderRef: hash.toUpperCase() }),
      ],
      [
        'network left empty',
        CHECK,
        claim({ txHashOrProviderRef: hash, network: null }),
      ],
      ['with a space', CHECK, claim({ txHashOrProviderRef: `${hash} ` })],
      ['empty reference', CHECK, claim({ txHashOrProviderRef: '' })],
      ['same Wise ref', UNIQUE, claim({ ...bank, txHashOrProviderRef: wise })],
      [
        'Wise ref with a network',
        CHECK,
        claim({
          rail: 'WISE_BUSINESS',
          network: 'TRC20',
          txHashOrProviderRef: wise,
        }),
      ],
      [
        'same hash, other network',
        'ok',
        claim({ txHashOrProviderRef: hash, network: 'BEP20' }),
      ],
    ]);
    // a claim that was refused frees the reference for its real owner
    await update('RemittanceAgentTopup', first, { status: 'REJECTED' });
    expect(await sqlstate(claim({ txHashOrProviderRef: hash }))).toBe('ok');
  });

  it('keeps a top-up as declared, and its credited amounts as confirmed', async () => {
    const id = await insert('RemittanceAgentTopup', topup());
    const set = (row: Row) => () => update('RemittanceAgentTopup', id, row);
    await expectAll([
      ['declared value', RESTRICT, set({ expectedUsdValue: '900' })],
      ['reference', RESTRICT, set({ txHashOrProviderRef: uid('other') })],
      ['allocation before confirm', 'ok', set({ allocatedToFloatUsdt: '349' })],
      [
        'confirm',
        'ok',
        set({
          status: 'CONFIRMED',
          kytStatus: 'CLEAN',
          netReceivedUsdt: '499',
          verifiedBy: 'admin-1',
          verifiedAt: NOW,
        }),
      ],
      ['net received', RESTRICT, set({ netReceivedUsdt: '9999' })],
      ['to float', RESTRICT, set({ allocatedToFloatUsdt: '9999' })],
      ['to locked', RESTRICT, set({ allocatedToLockedUsdt: '9999' })],
      ['KYT result', RESTRICT, set({ kytStatus: 'FLAGGED' })],
      ['verifier', RESTRICT, set({ verifiedBy: 'admin-2' })],
      ['back to submitted', RESTRICT, set({ status: 'SUBMITTED' })],
      ['an invoice file later', 'ok', set({ invoiceR2Key: 'invoices/1.pdf' })],
    ]);
  });

  it('starts an order unpaid, held and unconfirmed, for one 30-day pass inside the fee range', async () => {
    const make = (over: Row) => () => insert('RemittanceOrder', order(over));
    await expectAll([
      ['valid', 'ok', make({})],
      [
        'already confirmed',
        RESTRICT,
        make({ ...confirmedBy('ADMIN_CONFIRM', 'admin-1') }),
      ],
      ['under review', RESTRICT, make({ status: 'UNDER_REVIEW' })],
      ['not held', RESTRICT, make({ reserveState: 'RELEASED' })],
      [
        'confirmation stamped early',
        RESTRICT,
        make({ confirmedByType: 'AGENT' }),
      ],
      ['YEARLY', CHECK, make({ planType: 'YEARLY' })],
      ['365 days', CHECK, make({ subscriptionDurationDays: 365 })],
      ['fee 9.9%', CHECK, make({ remittanceFeePctSnapshot: '9.9' })],
      ['fee 20.1%', CHECK, make({ remittanceFeePctSnapshot: '20.1' })],
      ['unknown agent', FK, make({ assignedAgentId: 'nobody' })],
    ]);
  });

  it('seals the quote and the assignment while the order is open', async () => {
    const id = await insert('RemittanceOrder', order());
    const sealed: Row = {
      retailPriceUsd: '1',
      remittanceFeePctSnapshot: '10',
      agentSettlementDebitUsdt: '1',
      localAmountQuoted: '1',
      localCurrency: 'IDR',
      fxRate: '1',
      subscriptionDurationDays: 31,
      assignedAgentId: 'x',
      assignedRailAccountId: 'x',
      userId: 'x',
      reference: 'x',
      queueShareSnapshotJson: { a: 1 },
      idempotencyKey: 'x',
    };
    await expectAll(
      Object.entries(sealed).map(([column, value]) => [
        column,
        RESTRICT,
        () => update('RemittanceOrder', id, { [column]: value }),
      ])
    );
    // closing a ticket early: the expiry job then releases the float
    await update('RemittanceOrder', id, { paymentExpiresAt: NOW });
  });

  it('ties the status to the float: EXPIRED alone is refused, with the release it is accepted', async () => {
    const id = await insert('RemittanceOrder', order());
    const set = (row: Row) => () => update('RemittanceOrder', id, row);
    await expectAll([
      ['status only', CHECK, set({ status: 'EXPIRED' })],
      [
        'with the release',
        'ok',
        set({ status: 'EXPIRED', reserveState: 'RELEASED' }),
      ],
      [
        'held again',
        RESTRICT,
        set({ status: 'DISPUTED', reserveState: 'HELD' }),
      ],
    ]);
  });

  it('allows one held order per customer, a disputed one included, and a late proof beside it', async () => {
    const userId = uid('user');
    const first = await insert('RemittanceOrder', order({ userId }));
    const again = () => insert('RemittanceOrder', order({ userId }));
    expect(await sqlstate(again)).toBe(UNIQUE);
    await through(first, 'UNDER_REVIEW', 'DISPUTED');
    expect(await sqlstate(again)).toBe(UNIQUE);
    await update('RemittanceOrder', first, {
      status: 'REJECTED',
      reserveState: 'RELEASED',
    });
    const second = await insert('RemittanceOrder', order({ userId }));
    await update('RemittanceOrder', second, {
      status: 'EXPIRED',
      reserveState: 'RELEASED',
    });
    await insert('RemittanceOrder', order({ userId }));
    await through(second, 'DISPUTED'); // late proof: float already released, no clash
    await update(
      'RemittanceOrder',
      second,
      confirmedBy('ADMIN_FORCE_DEDUCT', 'admin-1')
    );
  });

  it('moves along legal edges only, URGENT_DISPUTE to DISPUTED included', async () => {
    const id = await insert('RemittanceOrder', order());
    const set = (row: Row) => () => update('RemittanceOrder', id, row);
    await expectAll([
      [
        'confirm an unpaid order',
        RESTRICT,
        set(confirmedBy('AGENT', 'agent-1')),
      ],
      ['proof', 'ok', set({ status: 'UNDER_REVIEW' })],
      ['back to unpaid', RESTRICT, set({ status: 'WAITING_PAYMENT' })],
      ['SLA breached', 'ok', set({ status: 'URGENT_DISPUTE' })],
      ['a card plan appeared: to an admin', 'ok', set({ status: 'DISPUTED' })],
      ['confirm', 'ok', set(confirmedBy('ADMIN_CONFIRM', 'admin-1'))],
      ['another confirmer', RESTRICT, set({ confirmedById: 'admin-2' })],
      ['appeal', 'ok', set({ status: 'APPEAL_REVOKED' })],
      ['undo the appeal', RESTRICT, set({ status: 'CONFIRMED' })],
    ]);
  });

  it('names who confirmed, except for an automatic check', async () => {
    const attempt = async (row: Row): Promise<string> => {
      const id = await insert('RemittanceOrder', order());
      await through(id, 'UNDER_REVIEW');
      return sqlstate(() => update('RemittanceOrder', id, row));
    };
    expect(await attempt(confirmedBy('AUTO_VERIFY', null))).toBe('ok');
    expect(await attempt(confirmedBy('AGENT', null))).toBe(CHECK);
    expect(await attempt(confirmedBy('SOMEONE', 'x'))).toBe(CHECK);
    // a CHECK that is NULL would pass: the type must be there
    expect(
      await attempt({ ...confirmedBy('AGENT', 'x'), confirmedByType: null })
    ).toBe(CHECK);
    expect(
      await attempt({ ...confirmedBy('AGENT', 'x'), confirmedAt: null })
    ).toBe(CHECK);
  });

  it('never gives two held IDR orders on one account the same amount', async () => {
    const idr = { localCurrency: 'IDR', localAmountQuoted: `3${seq}001` };
    await insert('RemittanceOrder', order(idr));
    expect(await sqlstate(() => insert('RemittanceOrder', order(idr)))).toBe(
      UNIQUE
    );
  });

  it('keeps the ledger append-only, typed, and every entry reversible once', async () => {
    const debit = await insert('RemittanceLedgerEntry', ledger());
    const refund = {
      entryType: 'APPEAL_REFUND',
      deltaUsdt: '17',
      reversalOfEntryId: debit,
    };
    const add = (over: Row) => () =>
      insert('RemittanceLedgerEntry', ledger(over));
    await expectAll([
      ['refund', 'ok', add(refund)],
      ['refund again under another key', UNIQUE, add(refund)],
      ['refund of nothing', CHECK, add({ ...refund, reversalOfEntryId: null })],
      ['refund of an unknown entry', FK, add({ reversalOfEntryId: 'nope' })],
      ['unknown bucket', CHECK, add({ bucket: 'FLOATT' })],
      ['unknown type', CHECK, add({ entryType: 'ORDER_RESERV' })],
      [
        'UPDATE',
        RESTRICT,
        () => update('RemittanceLedgerEntry', debit, { deltaUsdt: '0' }),
      ],
      [
        'DELETE',
        RESTRICT,
        () =>
          db.query('DELETE FROM "RemittanceLedgerEntry" WHERE "id" = $1', [
            debit,
          ]),
      ],
      [
        'TRUNCATE',
        RESTRICT,
        () => db.query('TRUNCATE "RemittanceLedgerEntry"'),
      ],
    ]);
  });

  it('lets the audit log lose an address and nothing else', async () => {
    const id = await insert('RemittanceAuditLog', {
      id: uid('audit'),
      actorRole: 'ADMIN',
      action: 'TEST',
      entityType: 'RemittanceAgent',
      entityId: agentId,
      ipAddress: '192.0.2.1',
    });
    const set = (row: Row) => () => update('RemittanceAuditLog', id, row);
    await expectAll([
      ['action', RESTRICT, set({ action: 'OTHER' })],
      ['address and action', RESTRICT, set({ ipAddress: null, action: 'O' })],
      ['address', 'ok', set({ ipAddress: null })],
      ['a new address', RESTRICT, set({ ipAddress: '192.0.2.2' })],
      ['TRUNCATE', RESTRICT, () => db.query('TRUNCATE "RemittanceAuditLog"')],
    ]);
  });

  it('refuses a negative bucket, a fee outside 10 to 20, an unknown rail and a repeated import', async () => {
    const wallet = (over: Row) => () =>
      insert('RemittanceAgentWallet', {
        agentId,
        lockedDepositUsdt: '150',
        availableFloatUsdt: '350',
        pendingReservedUsdt: '0',
        unpaidCommissionMemoUsd: '0',
        updatedAt: NOW,
        ...over,
      });
    const config = (over: Row) => () =>
      insert(
        'RemittanceCountryConfig',
        country({ countryCode: uid('C'), ...over })
      );
    const ref = uid('import');
    const imported = (over: Row) => () =>
      insert('RemittanceTreasuryLedgerEntry', {
        id: uid('treasury'),
        direction: 'WISE_IN',
        rail: 'WISE_BUSINESS',
        asset: 'USD',
        amount: '500',
        txHashOrRef: ref,
        txDateUtc: NOW,
        matchStatus: 'UNMATCHED',
        uploadedBy: 'admin-1',
        ...over,
      });
    await expectAll([
      ['negative bucket', CHECK, wallet({ pendingReservedUsdt: '-0.000001' })],
      ['wallet', 'ok', wallet({})],
      ['fee 25%', CHECK, config({ agentFeePctOverride: '25' })],
      ['no fee override', 'ok', config({})],
      ['unknown rail', CHECK, config({ allowedSettlementRails: ['SKRILL'] })],
      ['no rails at all', CHECK, config({ allowedSettlementRails: null })],
      ['import', 'ok', imported({})],
      [
        'the same row again',
        UNIQUE,
        imported({ txHashOrRef: ref.toUpperCase() }),
      ],
      ['USDT with no network', CHECK, imported({ rail: 'USDT' })],
    ]);
  });

  it('seeds the price and the duration, never the fee', async () => {
    const { rows } = await db.query<{ key: string; value: string }>(
      `SELECT "key", "value" FROM "SystemConfig" WHERE "key" LIKE 'remittance\\_%' ORDER BY "key"`
    );
    expect(rows).toEqual([
      { key: 'remittance_monthly_retail_price_usd', value: '20.00' },
      { key: 'remittance_plan_duration_days', value: '30' },
    ]);
  });

  it('gives money_svc its work and nothing more', async () => {
    const as = (sql: string) => async (): Promise<void> => {
      await db.query('BEGIN');
      try {
        await db.query('SET LOCAL ROLE money_svc');
        await db.query(sql);
      } finally {
        await db.query('ROLLBACK');
      }
    };
    await expectAll([
      [
        'lock an order',
        'ok',
        as('SELECT "id" FROM "RemittanceOrder" LIMIT 1 FOR UPDATE'),
      ],
      ['read the ledger', 'ok', as('SELECT 1 FROM "RemittanceLedgerEntry"')],
      [
        'change the ledger',
        DENIED,
        as('UPDATE "RemittanceLedgerEntry" SET "reason" = NULL'),
      ],
      [
        'change a credit review',
        DENIED,
        as('UPDATE "RemittanceAgentCreditReview" SET "notes" = NULL'),
      ],
      ['delete an order', DENIED, as('DELETE FROM "RemittanceOrder"')],
      // Milestone 3 (20270102030000): read and add only.
      [
        'read the treasury',
        'ok',
        as('SELECT 1 FROM "RemittanceTreasuryLedgerEntry"'),
      ],
      [
        'change the treasury',
        DENIED,
        as('UPDATE "RemittanceTreasuryLedgerEntry" SET "matchStatus" = NULL'),
      ],
      [
        'delete from the treasury',
        DENIED,
        as('DELETE FROM "RemittanceTreasuryLedgerEntry"'),
      ],
    ]);
  });
});
