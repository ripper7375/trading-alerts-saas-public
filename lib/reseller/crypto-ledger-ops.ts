/**
 * The Binance TH crypto ledger (Milestone 6b): cumulative import of the deposit / withdrawal
 * exports, auto-matching of TXIDs against reseller money, the list with totals and the CSV.
 *
 * Matching (by TXID, case-insensitive):
 *  - a DEPOSIT against `ResellerSettlement.externalTransactionRef` of a `USDT_TRC20` settlement:
 *    the coin must be USDT, the amount at least the settlement total and the sender the reseller's
 *    registered wallet;
 *  - a WITHDRAWAL against `ResellerViewBonusClaim.payoutReference` of a `USDT_TRC20` payout: the
 *    coin must be USDT and the destination the reseller's payout wallet;
 *  - a failed check is `NEEDS_REVIEW`; a TXID no reseller row carries is `UNMATCHED_PERSONAL`.
 * Every import re-matches the unmatched and flagged rows of earlier uploads, so an export uploaded
 * before the reseller submitted the TXID is picked up by the next one.
 *
 * The only reseller write is filling an EMPTY `valueThb` / `txSourceAddress` on a matched
 * settlement. Nothing here confirms, unlocks or pays: that stays behind Step-Up.
 *
 * @module lib/reseller/crypto-ledger-ops
 */

import 'server-only';

import { createHash, randomUUID } from 'node:crypto';

import type { Prisma } from '.prisma/non-market-client';
import { prisma } from '@/lib/db/prisma';
import { cell } from '@/lib/transfer/admin';

import { AdminApiError } from './admin-api';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import {
  LedgerFileError,
  parseBinanceThXlsx,
  type LedgerDirection,
  type ParsedLedgerFile,
  type ParsedLedgerRow,
} from './binance-th-xlsx';
import {
  type LedgerEntryView,
  type LedgerFilter,
  type LedgerGroup,
  type LedgerImportResult,
  type LedgerList,
  type LedgerTotal,
  type LedgerTotals,
  type MatchStatus,
} from './crypto-ledger';
import { ICT_OFFSET_HOURS, ictDateOf } from './cutoff';
import { EXPORT_MAX_ROWS, ictDayStart } from './export-ops';
import { TRON_ADDRESS_PATTERN, USDT_TRC20_METHOD } from './usdt';

const DAY_MS = 86_400_000;
/** Values per `IN (...)` list. */
const CHUNK = 1_000;
/** The largest THB figure `ResellerSettlement.valueThb` (Decimal(12,2)) holds. */
const SETTLEMENT_THB_LIMIT = 1e10;

/** A Binance status that says the transfer has not (or did not) come through. */
const UNSETTLED_STATUS =
  /pending|process|fail|reject|cancel|refund|return|freez|frozen|hold|review/i;

type Tx = Prisma.TransactionClient;
type Decimalish = { toString(): string } | string | number;

function chunks<T>(values: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += CHUNK) {
    out.push(values.slice(i, i + CHUNK));
  }
  return out;
}

/** A Decimal (or its text) as an integer of 1e-8 units, for exact comparisons and sums. */
function units(value: Decimalish): bigint {
  const text =
    typeof value === 'object' && 'toFixed' in value
      ? (value as { toFixed(places: number): string }).toFixed(8)
      : typeof value === 'number'
        ? value.toFixed(8)
        : String(value);
  const [whole = '0', fraction = ''] = text.split('.');
  return BigInt(`${whole}${fraction.slice(0, 8).padEnd(8, '0')}`);
}

/** Back to text with `places` decimals (half-up), or the shortest form when `places` is null. */
function unitsText(value: bigint, places: number | null): string {
  const scaled =
    places === null
      ? value
      : (value + BigInt(10) ** BigInt(8 - places) / BigInt(2)) /
        BigInt(10) ** BigInt(8 - places);
  const scale = places ?? 8;
  const digits = scaled.toString().padStart(scale + 1, '0');
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale);
  if (places === null) {
    const trimmed = fraction.replace(/0+$/, '');
    return trimmed ? `${whole}.${trimmed}` : whole;
  }
  return `${whole}.${fraction}`;
}

const coinText = (value: Decimalish): string => unitsText(units(value), null);
const thbText = (value: Decimalish): string => unitsText(units(value), 2);

// ─── matching ───────────────────────────────────────────────────────────────────────────────────

interface LedgerRecord {
  id: string;
  direction: string;
  coin: string;
  amount: Decimalish;
  address: string;
  txid: string;
  sourceAddress: string | null;
  status: string;
  valueThb: Decimalish | null;
  matchStatus: string;
  matchNote: string | null;
  matchedResellerId: string | null;
  matchedSettlementId: string | null;
  matchedBonusClaimId: string | null;
}

interface SettlementCandidate {
  id: string;
  reference: string;
  resellerId: string;
  status: string;
  totalAmountUsd: Decimalish;
  externalTransactionRef: string | null;
  reseller: { registeredTronWallet: string | null };
}

interface ClaimCandidate {
  id: string;
  resellerId: string;
  payoutReference: string | null;
  reseller: { payoutWalletTrc20: string | null };
}

interface Decision {
  matchStatus: MatchStatus;
  matchNote: string | null;
  matchedResellerId: string | null;
  matchedSettlementId: string | null;
  matchedBonusClaimId: string | null;
}

const PERSONAL: Decision = {
  matchStatus: 'UNMATCHED_PERSONAL',
  matchNote: null,
  matchedResellerId: null,
  matchedSettlementId: null,
  matchedBonusClaimId: null,
};

/** Failed checks make it NEEDS_REVIEW; otherwise it is matched and `remarks` travel along. */
function verdict(
  matched: MatchStatus,
  ids: Pick<
    Decision,
    'matchedResellerId' | 'matchedSettlementId' | 'matchedBonusClaimId'
  >,
  failures: string[],
  remarks: string[]
): Decision {
  return {
    ...ids,
    matchStatus: failures.length > 0 ? 'NEEDS_REVIEW' : matched,
    matchNote: [...failures, ...remarks].join('; ') || null,
  };
}

function decideDeposit(
  entry: LedgerRecord,
  candidates: SettlementCandidate[]
): Decision {
  // a live settlement wins over a rejected one that once carried the same TXID
  const settlement =
    candidates.find((s) => s.status !== 'REJECTED') ?? candidates[0];
  if (!settlement) return PERSONAL;

  const failures: string[] = [];
  const remarks: string[] = [];
  if (settlement.status === 'REJECTED') {
    failures.push('Only a rejected settlement carries this TXID');
  }
  if (entry.coin !== 'USDT') {
    failures.push(`Received ${entry.coin}, not USDT`);
  } else if (units(entry.amount) < units(settlement.totalAmountUsd)) {
    failures.push(
      `Amount short: ${coinText(entry.amount)} USDT received, ` +
        `${coinText(settlement.totalAmountUsd)} USD due`
    );
  }
  const registered = settlement.reseller.registeredTronWallet;
  if (!registered) {
    remarks.push('Sender not verified: no registered wallet');
  } else if (!entry.sourceAddress) {
    remarks.push('Sender not verified: the export names none');
  } else if (entry.sourceAddress !== registered) {
    failures.push('Sender is not the registered wallet of the reseller');
  }
  if (UNSETTLED_STATUS.test(entry.status)) {
    failures.push(`Binance status is "${entry.status}"`);
  }
  if (settlement.status === 'REFUNDED') {
    remarks.push('This settlement was refunded');
  }
  return verdict(
    'MATCHED_SETTLEMENT',
    {
      matchedResellerId: settlement.resellerId,
      matchedSettlementId: settlement.id,
      matchedBonusClaimId: null,
    },
    failures,
    remarks
  );
}

function decideWithdrawal(
  entry: LedgerRecord,
  claim: ClaimCandidate | undefined
): Decision {
  if (!claim) return PERSONAL;

  const failures: string[] = [];
  const remarks: string[] = [];
  if (entry.coin !== 'USDT') failures.push(`Sent ${entry.coin}, not USDT`);
  const wallet = claim.reseller.payoutWalletTrc20;
  if (!wallet) {
    remarks.push('Destination not verified: no payout wallet on file');
  } else if (entry.address !== wallet) {
    failures.push('Destination is not the payout wallet of the reseller');
  }
  if (UNSETTLED_STATUS.test(entry.status)) {
    failures.push(`Binance status is "${entry.status}"`);
  }
  return verdict(
    'MATCHED_BONUS',
    {
      matchedResellerId: claim.resellerId,
      matchedSettlementId: null,
      matchedBonusClaimId: claim.id,
    },
    failures,
    remarks
  );
}

/** Fills the settlement's empty Thai-tax and evidence columns. Never changes its status. */
async function recordOnSettlement(
  tx: Tx,
  settlementId: string,
  entry: LedgerRecord
): Promise<void> {
  if (
    entry.valueThb !== null &&
    Number(entry.valueThb.toString()) < SETTLEMENT_THB_LIMIT
  ) {
    await tx.resellerSettlement.updateMany({
      where: { id: settlementId, valueThb: null },
      data: { valueThb: thbText(entry.valueThb) },
    });
  }
  if (entry.sourceAddress && TRON_ADDRESS_PATTERN.test(entry.sourceAddress)) {
    await tx.resellerSettlement.updateMany({
      where: { id: settlementId, txSourceAddress: null },
      data: { txSourceAddress: entry.sourceAddress },
    });
  }
}

const LEDGER_SELECT = {
  id: true,
  direction: true,
  coin: true,
  amount: true,
  address: true,
  txid: true,
  sourceAddress: true,
  status: true,
  valueThb: true,
  matchStatus: true,
  matchNote: true,
  matchedResellerId: true,
  matchedSettlementId: true,
  matchedBonusClaimId: true,
} as const;

/** Re-decides every row that is not settled for good, and writes only the ones that changed. */
async function reconcile(tx: Tx): Promise<LedgerImportResult['matching']> {
  // a settlement rejected after it matched must give its row back
  const rejected = await tx.resellerSettlement.findMany({
    where: { paymentMethod: USDT_TRC20_METHOD, status: 'REJECTED' },
    select: { id: true },
  });
  const entries = (await tx.binanceThLedgerEntry.findMany({
    where: {
      OR: [
        { matchStatus: { in: ['UNMATCHED_PERSONAL', 'NEEDS_REVIEW'] } },
        { matchedSettlementId: { in: rejected.map((s) => s.id) } },
      ],
    },
    select: LEDGER_SELECT,
  })) as LedgerRecord[];

  const txidsOf = (direction: LedgerDirection): string[] =>
    entries.filter((e) => e.direction === direction).map((e) => e.txid);

  const settlements = new Map<string, SettlementCandidate[]>();
  for (const txids of chunks(txidsOf('DEPOSIT'))) {
    const found = (await tx.resellerSettlement.findMany({
      where: {
        paymentMethod: USDT_TRC20_METHOD,
        externalTransactionRef: { in: txids, mode: 'insensitive' },
      },
      select: {
        id: true,
        reference: true,
        resellerId: true,
        status: true,
        totalAmountUsd: true,
        externalTransactionRef: true,
        reseller: { select: { registeredTronWallet: true } },
      },
    })) as SettlementCandidate[];
    for (const s of found) {
      const key = (s.externalTransactionRef ?? '').toLowerCase();
      settlements.set(key, [...(settlements.get(key) ?? []), s]);
    }
  }

  const claims = new Map<string, ClaimCandidate>();
  for (const txids of chunks(txidsOf('WITHDRAWAL'))) {
    const found = (await tx.resellerViewBonusClaim.findMany({
      where: {
        payoutMethod: USDT_TRC20_METHOD,
        payoutReference: { in: txids, mode: 'insensitive' },
      },
      select: {
        id: true,
        resellerId: true,
        payoutReference: true,
        reseller: { select: { payoutWalletTrc20: true } },
      },
    })) as ClaimCandidate[];
    for (const c of found) {
      claims.set((c.payoutReference ?? '').toLowerCase(), c);
    }
  }

  const changed = { matchedSettlement: 0, matchedBonus: 0, needsReview: 0 };
  for (const entry of entries) {
    const decision =
      entry.direction === 'DEPOSIT'
        ? decideDeposit(entry, settlements.get(entry.txid) ?? [])
        : decideWithdrawal(entry, claims.get(entry.txid));
    const same = (Object.keys(decision) as (keyof Decision)[]).every(
      (key) => decision[key] === entry[key]
    );
    if (same) continue;

    await tx.binanceThLedgerEntry.update({
      where: { id: entry.id },
      data: decision,
    });
    if (decision.matchStatus === 'MATCHED_SETTLEMENT') {
      changed.matchedSettlement += 1;
      await recordOnSettlement(
        tx,
        decision.matchedSettlementId as string,
        entry
      );
    } else if (decision.matchStatus === 'MATCHED_BONUS') {
      changed.matchedBonus += 1;
    } else if (decision.matchStatus === 'NEEDS_REVIEW') {
      changed.needsReview += 1;
    }
  }
  return changed;
}

// ─── import ─────────────────────────────────────────────────────────────────────────────────────

function parse(
  bytes: Uint8Array,
  direction: LedgerDirection | undefined
): ParsedLedgerFile {
  try {
    return parseBinanceThXlsx(bytes, direction);
  } catch (error) {
    if (error instanceof LedgerFileError) {
      throw new AdminApiError(
        error.code === 'TOO_LARGE' ? 413 : 422,
        error.code,
        error.message
      );
    }
    throw error;
  }
}

function insertData(
  row: ParsedLedgerRow,
  direction: LedgerDirection,
  importBatchId: string,
  uploadedBy: string
) {
  return {
    direction,
    txDateUtc7: row.txDateUtc,
    coin: row.coin,
    amount: row.amount,
    transactionFee: row.transactionFee,
    address: row.address,
    txid: row.txid,
    sourceAddress: row.sourceAddress,
    status: row.status,
    valueThb: row.valueThb,
    feeValueThb: row.feeValueThb,
    matchStatus: PERSONAL.matchStatus,
    importBatchId,
    uploadedBy,
  };
}

/**
 * Stores the rows this export adds (a TXID already in the ledger is never inserted again), updates
 * the status of rows that were unfinished, re-runs matching and audits the upload, all in one
 * transaction.
 */
export async function importCryptoLedger(args: {
  bytes: Uint8Array;
  direction?: LedgerDirection;
  adminId: string;
  ipAddress: string | null;
}): Promise<LedgerImportResult> {
  const file = parse(args.bytes, args.direction);
  const batchId = randomUUID();
  const fileSha256 = createHash('sha256').update(args.bytes).digest('hex');

  return prisma.$transaction(
    async (tx) => {
      const stored = new Map<
        string,
        {
          id: string;
          coin: string;
          amount: Decimalish;
          address: string;
          status: string;
        }
      >();
      for (const txids of chunks(file.rows.map((r) => r.txid))) {
        const found = await tx.binanceThLedgerEntry.findMany({
          where: { direction: file.direction, txid: { in: txids } },
          select: {
            id: true,
            txid: true,
            coin: true,
            amount: true,
            address: true,
            status: true,
          },
        });
        for (const e of found) stored.set(e.txid, e);
      }

      const conflicting = new Set(file.conflictingTxids);
      for (const row of file.rows) {
        const known = stored.get(row.txid);
        if (!known) continue;
        if (
          known.coin !== row.coin ||
          known.address !== row.address ||
          units(known.amount) !== units(row.amount)
        ) {
          conflicting.add(row.txid);
        } else if (
          known.status !== row.status &&
          UNSETTLED_STATUS.test(known.status)
        ) {
          await tx.binanceThLedgerEntry.update({
            where: { id: known.id },
            data: {
              status: row.status,
              ...(row.valueThb === null ? {} : { valueThb: row.valueThb }),
              ...(row.feeValueThb === null
                ? {}
                : { feeValueThb: row.feeValueThb }),
            },
          });
        }
      }

      // skipDuplicates: a concurrent upload of the same rows must not fail this one
      const inserted = await tx.binanceThLedgerEntry.createMany({
        data: file.rows
          .filter((r) => !stored.has(r.txid))
          .map((r) => insertData(r, file.direction, batchId, args.adminId)),
        skipDuplicates: true,
      });

      const matching = await reconcile(tx);
      const result: LedgerImportResult = {
        batchId,
        direction: file.direction,
        rowsInFile: file.rows.length,
        inserted: inserted.count,
        alreadyStored: file.rows.length - inserted.count,
        skippedRows: file.skippedRows,
        duplicateRows: file.duplicateRows,
        conflictingTxids: [...conflicting],
        matching,
      };
      await writeResellerAudit(tx, {
        resellerId: null,
        actorId: args.adminId,
        action: RESELLER_ADMIN_ACTION.CRYPTO_LEDGER_IMPORTED,
        entityType: 'BinanceThLedgerEntry',
        entityId: batchId,
        // no file name (it can carry the account holder's name), no address
        metadata: {
          direction: result.direction,
          fileSha256,
          rowsInFile: result.rowsInFile,
          inserted: result.inserted,
          skippedRows: result.skippedRows,
          conflicting: result.conflictingTxids.length,
          ...matching,
        },
        ipAddress: args.ipAddress,
      });
      return result;
    },
    { maxWait: 10_000, timeout: 60_000 }
  );
}

// ─── list and CSV ───────────────────────────────────────────────────────────────────────────────

function dayStart(day: string): Date {
  const start = ictDayStart(day);
  // a day such as 31 February parses as a day in March: refuse it
  if (ictDateOf(start) !== day) {
    throw new AdminApiError(400, 'INVALID_INPUT', 'Invalid date');
  }
  return start;
}

function whereOf(filter: LedgerFilter): Prisma.BinanceThLedgerEntryWhereInput {
  const range = {
    ...(filter.from ? { gte: dayStart(filter.from) } : {}),
    ...(filter.to
      ? { lt: new Date(dayStart(filter.to).getTime() + DAY_MS) }
      : {}),
  };
  return {
    ...(filter.direction ? { direction: filter.direction } : {}),
    ...(filter.matchStatus ? { matchStatus: filter.matchStatus } : {}),
    ...(filter.from || filter.to ? { txDateUtc7: range } : {}),
  };
}

const GROUP_OF: Record<string, LedgerGroup> = {
  MATCHED_SETTLEMENT: 'davintrade',
  MATCHED_BONUS: 'davintrade',
  NEEDS_REVIEW: 'needsReview',
  UNMATCHED_PERSONAL: 'personal',
};

async function totalsOf(
  where: Prisma.BinanceThLedgerEntryWhereInput
): Promise<LedgerTotals> {
  const groups = await prisma.binanceThLedgerEntry.groupBy({
    by: ['matchStatus', 'direction', 'coin'],
    where,
    _sum: { amount: true, valueThb: true },
    _count: { _all: true, valueThb: true },
  });

  const sums = new Map<
    string,
    { count: number; usd: bigint; thb: bigint; withoutThb: number }
  >();
  for (const g of groups) {
    const key = `${GROUP_OF[g.matchStatus] ?? 'needsReview'}:${g.direction}`;
    const sum = sums.get(key) ?? {
      count: 0,
      usd: BigInt(0),
      thb: BigInt(0),
      withoutThb: 0,
    };
    sum.count += g._count._all;
    sum.withoutThb += g._count._all - g._count.valueThb;
    if (g.coin === 'USDT' && g._sum.amount !== null) {
      sum.usd += units(g._sum.amount);
    }
    if (g._sum.valueThb !== null) sum.thb += units(g._sum.valueThb);
    sums.set(key, sum);
  }

  const total = (group: LedgerGroup, direction: string): LedgerTotal => {
    const sum = sums.get(`${group}:${direction}`);
    return {
      count: sum?.count ?? 0,
      usd: unitsText(sum?.usd ?? BigInt(0), 2),
      thb: unitsText(sum?.thb ?? BigInt(0), 2),
      withoutThb: sum?.withoutThb ?? 0,
    };
  };
  const both = (group: LedgerGroup) => ({
    deposit: total(group, 'DEPOSIT'),
    withdrawal: total(group, 'WITHDRAWAL'),
  });
  return {
    davintrade: both('davintrade'),
    needsReview: both('needsReview'),
    personal: both('personal'),
  };
}

const VIEW_SELECT = {
  ...LEDGER_SELECT,
  txDateUtc7: true,
  transactionFee: true,
  feeValueThb: true,
  importBatchId: true,
  uploadedAt: true,
} as const;

interface ViewRecord extends LedgerRecord {
  txDateUtc7: Date;
  transactionFee: Decimalish | null;
  feeValueThb: Decimalish | null;
  importBatchId: string;
  uploadedAt: Date;
}

/** The reseller, settlement and claim names behind the matched rows. */
async function viewsOf(records: ViewRecord[]): Promise<LedgerEntryView[]> {
  const ids = (key: keyof LedgerRecord): string[] => [
    ...new Set(
      records
        .map((r) => r[key])
        .filter((v): v is string => typeof v === 'string')
    ),
  ];
  const profiles = new Map<string, string>();
  for (const chunk of chunks(ids('matchedResellerId'))) {
    for (const p of await prisma.resellerProfile.findMany({
      where: { id: { in: chunk } },
      select: { id: true, partnerHandle: true },
    })) {
      profiles.set(p.id, p.partnerHandle);
    }
  }
  const settlements = new Map<string, { reference: string; status: string }>();
  for (const chunk of chunks(ids('matchedSettlementId'))) {
    for (const s of await prisma.resellerSettlement.findMany({
      where: { id: { in: chunk } },
      select: { id: true, reference: true, status: true },
    })) {
      settlements.set(s.id, { reference: s.reference, status: s.status });
    }
  }
  const claims = new Map<string, string>();
  for (const chunk of chunks(ids('matchedBonusClaimId'))) {
    for (const c of await prisma.resellerViewBonusClaim.findMany({
      where: { id: { in: chunk } },
      select: { id: true, status: true },
    })) {
      claims.set(c.id, c.status);
    }
  }

  return records.map((r) => {
    const settlement = r.matchedSettlementId
      ? settlements.get(r.matchedSettlementId)
      : undefined;
    const claimStatus = r.matchedBonusClaimId
      ? claims.get(r.matchedBonusClaimId)
      : undefined;
    return {
      id: r.id,
      direction: r.direction as LedgerEntryView['direction'],
      txDate: r.txDateUtc7.toISOString(),
      coin: r.coin,
      amount: coinText(r.amount),
      transactionFee:
        r.transactionFee === null ? null : coinText(r.transactionFee),
      address: r.address,
      sourceAddress: r.sourceAddress,
      txid: r.txid,
      status: r.status,
      valueThb: r.valueThb === null ? null : thbText(r.valueThb),
      feeValueThb: r.feeValueThb === null ? null : thbText(r.feeValueThb),
      matchStatus: r.matchStatus as MatchStatus,
      matchNote: r.matchNote,
      uploadedAt: r.uploadedAt.toISOString(),
      match: r.matchedResellerId
        ? {
            resellerId: r.matchedResellerId,
            partnerHandle: profiles.get(r.matchedResellerId) ?? null,
            settlement: settlement
              ? { id: r.matchedSettlementId as string, ...settlement }
              : null,
            bonusClaim: claimStatus
              ? { id: r.matchedBonusClaimId as string, status: claimStatus }
              : null,
          }
        : null,
    };
  });
}

const ORDER: Prisma.BinanceThLedgerEntryOrderByWithRelationInput[] = [
  { txDateUtc7: 'desc' },
  { id: 'asc' },
];

export async function listCryptoLedger(
  query: LedgerFilter & { page: number; pageSize: number }
): Promise<LedgerList> {
  const where = whereOf(query);
  const { matchStatus: _ignored, ...unfiltered } = query;
  const [records, total, totals] = await Promise.all([
    prisma.binanceThLedgerEntry.findMany({
      where,
      orderBy: ORDER,
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: VIEW_SELECT,
    }),
    prisma.binanceThLedgerEntry.count({ where }),
    totalsOf(whereOf(unfiltered)),
  ]);
  return {
    entries: await viewsOf(records as ViewRecord[]),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      pages: Math.max(1, Math.ceil(total / query.pageSize)),
    },
    totals,
  };
}

export const LEDGER_CSV_HEADER = [
  'direction',
  'dateUtc7',
  'dateUtc',
  'coin',
  'amount',
  'transactionFee',
  'address',
  'sourceAddress',
  'txid',
  'status',
  'valueThb',
  'feeValueThb',
  'matchStatus',
  'matchNote',
  'partnerHandle',
  'settlementReference',
  'bonusClaimId',
  'uploadedAt',
  'importBatchId',
] as const;

/** The wall-clock time the Binance export showed. */
const utc7Text = (iso: string): string =>
  new Date(Date.parse(iso) + ICT_OFFSET_HOURS * 3_600_000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19);

/** Every row the filters select, never silently cut short. */
export async function buildCryptoLedgerCsv(
  filter: LedgerFilter
): Promise<{ csv: string; rowCount: number }> {
  const records = (await prisma.binanceThLedgerEntry.findMany({
    where: whereOf(filter),
    orderBy: ORDER,
    take: EXPORT_MAX_ROWS + 1,
    select: VIEW_SELECT,
  })) as ViewRecord[];
  if (records.length > EXPORT_MAX_ROWS) {
    throw new AdminApiError(
      413,
      'EXPORT_TOO_LARGE',
      `More than ${EXPORT_MAX_ROWS} rows: choose a shorter date range`
    );
  }
  const views = await viewsOf(records);
  const lines = views.map((v, i) =>
    [
      v.direction,
      utc7Text(v.txDate),
      v.txDate,
      v.coin,
      v.amount,
      v.transactionFee,
      v.address,
      v.sourceAddress,
      v.txid,
      v.status,
      v.valueThb,
      v.feeValueThb,
      v.matchStatus,
      v.matchNote,
      v.match?.partnerHandle,
      v.match?.settlement?.reference,
      v.match?.bonusClaim?.id,
      v.uploadedAt,
      records[i]?.importBatchId,
    ]
      .map(cell)
      .join(',')
  );
  return {
    rowCount: views.length,
    csv: [LEDGER_CSV_HEADER.join(','), ...lines]
      .map((line) => `${line}\r\n`)
      .join(''),
  };
}
