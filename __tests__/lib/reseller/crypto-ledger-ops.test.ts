/**
 * @jest-environment node
 */

/**
 * Milestone 6b: the Binance TH ledger import, auto-matching, list totals and CSV, against an
 * in-memory stand-in for the four tables it touches. The same paths run on a real PostgreSQL in
 * crypto-ledger.pg.spec.ts (gated).
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

import { prisma } from '@/lib/db/prisma';
import {
  buildCryptoLedgerCsv,
  importCryptoLedger,
  listCryptoLedger,
} from '@/lib/reseller/crypto-ledger-ops';

import {
  PAYOUT_WALLET,
  RESELLER_WALLET,
  STRANGER_WALLET,
  buildBinanceXlsx,
  row,
  txid,
  type RowInput,
} from '../../helpers/binance-th-xlsx';

type Record_ = Record<string, unknown>;

interface Store {
  entries: Record_[];
  settlements: Record_[];
  claims: Record_[];
  profiles: Record_[];
  audits: Record_[];
  settlementWrites: Array<{ where: Record_; data: Record_ }>;
}

let store: Store;
let seq = 0;

/** Just enough of Prisma's `where` for the queries the ledger makes. */
function matches(record: Record_, where: Record_ = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === 'OR') {
      return (expected as Record_[]).some((clause) => matches(record, clause));
    }
    const actual = record[key];
    if (expected === null) return actual === null || actual === undefined;
    if (typeof expected !== 'object' || expected instanceof Date) {
      return actual === expected;
    }
    const filter = expected as {
      in?: unknown[];
      mode?: string;
      gte?: Date;
      lt?: Date;
    };
    if (filter.in) {
      const fold = (v: unknown) =>
        filter.mode === 'insensitive' ? String(v).toLowerCase() : v;
      return filter.in.map(fold).includes(fold(actual));
    }
    if (filter.gte && !((actual as Date) >= filter.gte)) return false;
    if (filter.lt && !((actual as Date) < filter.lt)) return false;
    return true;
  });
}

const withReseller = (record: Record_): Record_ => ({
  ...record,
  reseller: store.profiles.find((p) => p['id'] === record['resellerId']),
});

function table(rows: () => Record_[]) {
  return {
    findMany: async (args: {
      where?: Record_;
      skip?: number;
      take?: number;
    }) => {
      const found = rows().filter((r) => matches(r, args.where));
      found.sort(
        (a, b) =>
          Number(b['txDateUtc7'] ?? 0) - Number(a['txDateUtc7'] ?? 0) ||
          String(a['id']).localeCompare(String(b['id']))
      );
      const from = args.skip ?? 0;
      return found
        .slice(from, args.take === undefined ? undefined : from + args.take)
        .map(withReseller);
    },
    count: async (args: { where?: Record_ }) =>
      rows().filter((r) => matches(r, args.where)).length,
  };
}

function fakeClient() {
  return {
    binanceThLedgerEntry: {
      ...table(() => store.entries),
      createMany: async (args: {
        data: Record_[];
        skipDuplicates?: boolean;
      }) => {
        let count = 0;
        for (const data of args.data) {
          const clash = store.entries.some(
            (e) =>
              e['direction'] === data['direction'] && e['txid'] === data['txid']
          );
          if (clash) {
            if (!args.skipDuplicates) throw new Error('unique violation');
            continue;
          }
          store.entries.push({
            id: `entry-${++seq}`,
            uploadedAt: new Date('2026-12-20T00:00:00Z'),
            matchNote: null,
            matchedResellerId: null,
            matchedSettlementId: null,
            matchedBonusClaimId: null,
            ...data,
          });
          count += 1;
        }
        return { count };
      },
      update: async (args: { where: { id: string }; data: Record_ }) => {
        const found = store.entries.find((e) => e['id'] === args.where.id);
        Object.assign(found as Record_, args.data);
        return found;
      },
      groupBy: async (args: { where?: Record_ }) => {
        const groups = new Map<string, Record_[]>();
        for (const e of store.entries.filter((r) => matches(r, args.where))) {
          const key = [e['matchStatus'], e['direction'], e['coin']].join('|');
          groups.set(key, [...(groups.get(key) ?? []), e]);
        }
        const sum = (list: Record_[], field: string) =>
          list.every((e) => e[field] === null)
            ? null
            : list.reduce((total, e) => total + Number(e[field] ?? 0), 0);
        return [...groups.values()].map((list) => ({
          matchStatus: list[0]?.['matchStatus'],
          direction: list[0]?.['direction'],
          coin: list[0]?.['coin'],
          _sum: {
            amount: sum(list, 'amount'),
            valueThb: sum(list, 'valueThb'),
          },
          _count: {
            _all: list.length,
            valueThb: list.filter((e) => e['valueThb'] !== null).length,
          },
        }));
      },
    },
    resellerSettlement: {
      ...table(() => store.settlements),
      updateMany: async (args: { where: Record_; data: Record_ }) => {
        store.settlementWrites.push(args);
        const found = store.settlements.filter((s) => matches(s, args.where));
        for (const s of found) Object.assign(s, args.data);
        return { count: found.length };
      },
    },
    resellerViewBonusClaim: table(() => store.claims),
    resellerProfile: table(() => store.profiles),
    resellerAuditLog: {
      create: async (args: { data: Record_ }) => {
        store.audits.push(args.data);
      },
    },
  };
}

function settlement(over: Record_ = {}): Record_ {
  const record = {
    id: `set-${++seq}`,
    reference: 'RSAAAAAAAAAA',
    resellerId: 'res-1',
    status: 'PENDING_VERIFICATION',
    paymentMethod: 'USDT_TRC20',
    externalTransactionRef: txid('a'),
    totalAmountUsd: '100.00',
    valueThb: null,
    txSourceAddress: null,
    ...over,
  };
  store.settlements.push(record);
  return record;
}

function claim(over: Record_ = {}): Record_ {
  const record = {
    id: `claim-${++seq}`,
    resellerId: 'res-1',
    status: 'PAID',
    payoutMethod: 'USDT_TRC20',
    payoutReference: txid('b'),
    ...over,
  };
  store.claims.push(record);
  return record;
}

const upload = (
  type: 'Deposit' | 'Withdrawal',
  rows: RowInput[],
  adminId = 'admin-1'
) =>
  importCryptoLedger({
    bytes: buildBinanceXlsx({ type, rows: rows.map(row) }),
    adminId,
    ipAddress: null,
  });

const entry = (id: string): Record_ =>
  store.entries.find((e) => e['txid'] === id) as Record_;

beforeEach(() => {
  store = {
    entries: [],
    settlements: [],
    claims: [],
    profiles: [
      {
        id: 'res-1',
        partnerHandle: 'TON',
        registeredTronWallet: RESELLER_WALLET,
        payoutWalletTrc20: PAYOUT_WALLET,
      },
    ],
    audits: [],
    settlementWrites: [],
  };
  const client = fakeClient();
  Object.assign(prisma, client, {
    $transaction: async (work: (tx: unknown) => Promise<unknown>) =>
      work(client),
  });
});

describe('deposits', () => {
  it('matches a USDT settlement by TXID in any case and records THB value and sender', async () => {
    const target = settlement({
      externalTransactionRef: txid('a').toUpperCase(),
    });
    const result = await upload('Deposit', [{ txid: txid('a') }]);

    expect(entry(txid('a'))).toMatchObject({
      matchStatus: 'MATCHED_SETTLEMENT',
      matchNote: null,
      matchedResellerId: 'res-1',
      matchedSettlementId: target['id'],
      matchedBonusClaimId: null,
    });
    expect(target).toMatchObject({
      valueThb: '3450.50',
      txSourceAddress: RESELLER_WALLET,
      // never unlocked: confirmation stays behind Step-Up
      status: 'PENDING_VERIFICATION',
    });
    for (const write of store.settlementWrites) {
      expect(Object.keys(write.data)).toEqual(
        expect.not.arrayContaining(['status', 'verifiedAt', 'paidAt'])
      );
    }
    expect(result).toMatchObject({
      direction: 'DEPOSIT',
      rowsInFile: 1,
      inserted: 1,
      alreadyStored: 0,
      matching: { matchedSettlement: 1, matchedBonus: 0, needsReview: 0 },
    });
  });

  it('accepts an overpayment and never overwrites a THB value the admin typed', async () => {
    const target = settlement({ valueThb: '3000.00' });
    await upload('Deposit', [{ amount: '100.01' }]);
    expect(entry(txid('a'))['matchStatus']).toBe('MATCHED_SETTLEMENT');
    expect(target['valueThb']).toBe('3000.00');
  });

  it.each([
    ['a short amount', { amount: '99.99999999' }, /short/i],
    ['another sender wallet', { source: STRANGER_WALLET }, /registered wallet/],
    ['another coin', { coin: 'USDC' }, /not USDT/],
    ['an unfinished status', { status: 'Pending' }, /Pending/],
  ])('flags %s for review and writes nothing', async (_name, input, note) => {
    const target = settlement();
    await upload('Deposit', [input]);
    expect(entry(txid('a'))).toMatchObject({
      matchStatus: 'NEEDS_REVIEW',
      matchedSettlementId: target['id'],
    });
    expect(entry(txid('a'))['matchNote']).toMatch(note);
    expect(store.settlementWrites).toEqual([]);
  });

  it('matches but says so when the sender cannot be verified', async () => {
    store.profiles[0]!['registeredTronWallet'] = null;
    settlement();
    await upload('Deposit', [{}]);
    expect(entry(txid('a'))['matchStatus']).toBe('MATCHED_SETTLEMENT');
    expect(entry(txid('a'))['matchNote']).toMatch(/not verified/);
  });

  it('flags a TXID that only a rejected settlement carries, preferring a live one', async () => {
    settlement({ status: 'REJECTED' });
    await upload('Deposit', [{}]);
    expect(entry(txid('a'))['matchStatus']).toBe('NEEDS_REVIEW');

    const live = settlement();
    await upload('Deposit', [{}]);
    expect(entry(txid('a'))).toMatchObject({
      matchStatus: 'MATCHED_SETTLEMENT',
      matchedSettlementId: live['id'],
    });
  });

  it('re-checks a matched row once its settlement is rejected', async () => {
    const target = settlement();
    await upload('Deposit', [{}]);
    target['status'] = 'REJECTED';
    await upload('Deposit', [{}]);
    expect(entry(txid('a'))['matchStatus']).toBe('NEEDS_REVIEW');
  });

  it('leaves anything that matches no reseller row as personal', async () => {
    settlement({ paymentMethod: 'WISE' });
    settlement({ externalTransactionRef: txid('9') });
    await upload('Deposit', [{}]);
    expect(entry(txid('a'))).toMatchObject({
      matchStatus: 'UNMATCHED_PERSONAL',
      matchNote: null,
      matchedResellerId: null,
    });
    expect(store.settlementWrites).toEqual([]);
  });
});

describe('withdrawals', () => {
  const out: RowInput = {
    txid: txid('b'),
    address: PAYOUT_WALLET,
    source: '',
    amount: '25',
  };

  it('matches a USDT View Bonus payout by TXID', async () => {
    const target = claim();
    const result = await upload('Withdrawal', [out]);
    expect(entry(txid('b'))).toMatchObject({
      matchStatus: 'MATCHED_BONUS',
      matchNote: null,
      matchedResellerId: 'res-1',
      matchedBonusClaimId: target['id'],
      matchedSettlementId: null,
    });
    expect(result.matching.matchedBonus).toBe(1);
  });

  it('flags a destination that is not the payout wallet', async () => {
    claim();
    await upload('Withdrawal', [{ ...out, address: STRANGER_WALLET }]);
    expect(entry(txid('b'))['matchStatus']).toBe('NEEDS_REVIEW');
    expect(entry(txid('b'))['matchNote']).toMatch(/payout wallet/);
  });

  it('does not match a deposit to a payout, or a withdrawal to a settlement', async () => {
    claim({ payoutReference: txid('a') });
    settlement({ externalTransactionRef: txid('b') });
    await upload('Deposit', [{}]);
    await upload('Withdrawal', [out]);
    expect(store.entries.map((e) => e['matchStatus'])).toEqual([
      'UNMATCHED_PERSONAL',
      'UNMATCHED_PERSONAL',
    ]);
  });
});

describe('repeated uploads', () => {
  it('never duplicates a row, and audits each upload', async () => {
    const rows = [{ txid: txid('a') }, { txid: txid('c') }];
    await upload('Deposit', rows);
    const second = await upload('Deposit', [...rows, { txid: txid('d') }]);

    expect(store.entries).toHaveLength(3);
    expect(second).toMatchObject({
      rowsInFile: 3,
      inserted: 1,
      alreadyStored: 2,
      conflictingTxids: [],
    });
    expect(store.audits).toHaveLength(2);
    expect(store.audits[1]).toMatchObject({
      action: 'CRYPTO_LEDGER_IMPORTED',
      actorId: 'admin-1',
      actorRole: 'ADMIN',
      resellerId: null,
      entityType: 'BinanceThLedgerEntry',
      entityId: second.batchId,
      metadata: expect.objectContaining({
        direction: 'DEPOSIT',
        inserted: 1,
        fileSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    });
  });

  it('keeps the stored row, and reports it, when a later file disagrees', async () => {
    await upload('Deposit', [{ amount: '100' }]);
    const second = await upload('Deposit', [{ amount: '90' }]);
    expect(entry(txid('a'))['amount']).toBe('100.00000000');
    expect(second.conflictingTxids).toEqual([txid('a')]);
  });

  it('matches an earlier personal row once the TXID is submitted, whichever file is uploaded', async () => {
    await upload('Deposit', [{}]);
    expect(entry(txid('a'))['matchStatus']).toBe('UNMATCHED_PERSONAL');

    const target = settlement();
    const later = await upload('Withdrawal', [{ txid: txid('e') }]);
    expect(entry(txid('a'))['matchStatus']).toBe('MATCHED_SETTLEMENT');
    expect(target['valueThb']).toBe('3450.50');
    expect(later.matching.matchedSettlement).toBe(1);
  });

  it('refreshes a row that was still unfinished when first uploaded', async () => {
    settlement();
    await upload('Deposit', [{ status: 'Processing', valueThb: '' }]);
    await upload('Deposit', [{ status: 'Completed', valueThb: '3460.00' }]);
    expect(entry(txid('a'))).toMatchObject({
      status: 'Completed',
      valueThb: '3460.00',
      matchStatus: 'MATCHED_SETTLEMENT',
    });
  });

  it('passes the status word the real export uses', async () => {
    settlement();
    await upload('Deposit', [{ status: 'Success' }]);
    expect(entry(txid('a'))['matchStatus']).toBe('MATCHED_SETTLEMENT');
  });

  it('accepts an export of a period with no transactions, and still re-matches', async () => {
    await upload('Deposit', [{}]);
    settlement();
    const empty = await upload('Withdrawal', []);
    expect(empty).toMatchObject({
      direction: 'WITHDRAWAL',
      rowsInFile: 0,
      inserted: 0,
      skippedRows: 0,
      matching: { matchedSettlement: 1 },
    });
  });

  it('answers a bad file with its reason and writes nothing', async () => {
    await expect(
      importCryptoLedger({
        bytes: Buffer.from('not a workbook'),
        adminId: 'admin-1',
        ipAddress: null,
      })
    ).rejects.toMatchObject({ status: 422, code: 'NOT_XLSX' });
    expect(store.entries).toEqual([]);
    expect(store.audits).toEqual([]);
  });
});

describe('the ledger view and CSV', () => {
  beforeEach(async () => {
    settlement();
    claim();
    await upload('Deposit', [
      { txid: txid('a'), amount: '100', valueThb: '3450.50' },
      { txid: txid('c'), amount: '0.5', coin: 'BTC', valueThb: '900000' },
      {
        txid: txid('d'),
        amount: '7',
        valueThb: '',
        status: '=HYPERLINK("x")',
        date: '2026-11-30 23:59:59',
      },
    ]);
    await upload('Withdrawal', [
      { txid: txid('b'), amount: '25', address: STRANGER_WALLET },
    ]);
  });

  it('totals DavinTrade, review and personal money apart, by direction', async () => {
    const { totals, entries, pagination } = await listCryptoLedger({
      page: 1,
      pageSize: 25,
    });
    expect(pagination.total).toBe(4);
    expect(totals.davintrade.deposit).toEqual({
      count: 1,
      usd: '100.00',
      thb: '3450.50',
      withoutThb: 0,
    });
    expect(totals.needsReview.withdrawal).toMatchObject({
      count: 1,
      usd: '25.00',
    });
    // BTC has a THB value but no USD figure; one row has no THB value
    expect(totals.personal.deposit).toEqual({
      count: 2,
      usd: '7.00',
      thb: '900000.00',
      withoutThb: 1,
    });
    const matched = entries.find((e) => e.txid === txid('a'));
    expect(matched).toMatchObject({
      amount: '100',
      valueThb: '3450.50',
      match: {
        resellerId: 'res-1',
        partnerHandle: 'TON',
        settlement: { reference: 'RSAAAAAAAAAA' },
        bonusClaim: null,
      },
    });
    expect(entries.find((e) => e.txid === txid('c'))?.match).toBeNull();
  });

  it('filters by direction, match status and Bangkok days', async () => {
    const personal = await listCryptoLedger({
      page: 1,
      pageSize: 25,
      matchStatus: 'UNMATCHED_PERSONAL',
      from: '2026-12-01',
    });
    expect(personal.entries.map((e) => e.txid)).toEqual([txid('c')]);
    // the cards keep showing the split, whatever the match filter
    expect(personal.totals.davintrade.deposit.count).toBe(1);

    const november = await listCryptoLedger({
      page: 1,
      pageSize: 25,
      from: '2026-11-30',
      to: '2026-11-30',
    });
    expect(november.entries.map((e) => e.txid)).toEqual([txid('d')]);

    const withdrawals = await listCryptoLedger({
      page: 1,
      pageSize: 25,
      direction: 'WITHDRAWAL',
    });
    expect(withdrawals.pagination.total).toBe(1);
  });

  it('refuses an impossible day', async () => {
    await expect(
      listCryptoLedger({ page: 1, pageSize: 25, from: '2026-02-31' })
    ).rejects.toMatchObject({ status: 400 });
  });

  it('exports every filtered row, formula-safe, with plain decimals', async () => {
    const { csv, rowCount } = await buildCryptoLedgerCsv({});
    expect(rowCount).toBe(4);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe(
      'direction,dateUtc7,dateUtc,coin,amount,transactionFee,address,sourceAddress,txid,status,' +
        'valueThb,feeValueThb,matchStatus,matchNote,partnerHandle,settlementReference,' +
        'bonusClaimId,uploadedAt,importBatchId'
    );
    const hostile = lines.find((l) => l.includes(txid('d'))) as string;
    expect(hostile).toContain(`"'=HYPERLINK(""x"")"`);
    expect(hostile).toContain('2026-11-30 23:59:59,2026-11-30T16:59:59.000Z');
    expect(lines.find((l) => l.includes(txid('a')))).toContain(
      ',TON,RSAAAAAAAAAA,'
    );
  });
});
