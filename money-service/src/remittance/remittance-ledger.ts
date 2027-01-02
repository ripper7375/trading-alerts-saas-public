/**
 * The agent wallet's LedgerEngine (design rev 5.3, sections 6.1 and 6.3).
 *
 * Three buckets on `RemittanceAgentWallet` (LOCKED, FLOAT, PENDING) and an append-only
 * `RemittanceLedgerEntry` row for every change. The invariant, for each bucket:
 *
 *     RemittanceAgentWallet[bucket] = SUM(RemittanceLedgerEntry.deltaUsdt WHERE bucket)
 *
 * It holds because this file is the ONLY writer of the three bucket columns, and it writes them and
 * their rows in the caller's one transaction, with the wallet row locked. Every row has a unique,
 * bucket-suffixed `idempotencyKey` (`<entityId>:<entryType>:<bucket>[:<seq>]`), so a second posting
 * of the same thing fails on the unique index and the whole transaction rolls back.
 *
 * `MEMO` rows record an event and move nothing (delta 0, balance 0).
 *
 * Lock order (section 11.4): callers that also write the order or the queue take those first, then
 * the wallet, then the agent. Take the wallet lock (`lockWallet`) BEFORE inserting a row that
 * references the agent.
 *
 * The monolith's card-checkout release writes through a copy of the SHARED block below
 * (lib/remittance/ledger.ts); __tests__/lib/remittance/twins.test.ts fails on any difference.
 *
 * @module remittance/remittance-ledger
 */

import { Prisma } from '@prisma/client';

// SHARED-BEGIN (byte-identical in lib/remittance/ledger.ts and money-service/src/remittance)

export type LedgerBucket = 'LOCKED' | 'FLOAT' | 'PENDING' | 'MEMO';

export type LedgerEntryType =
  | 'TOPUP_CREDIT'
  | 'LOCKED_DEPOSIT_ALLOCATE'
  | 'ORDER_RESERVE'
  | 'ORDER_RELEASE_TTL'
  | 'ORDER_SETTLE_DEBIT'
  | 'FORCE_DEDUCT_PENDING'
  | 'FORCE_DEDUCT_FLOAT'
  | 'FORCE_DEDUCT_LOCKED'
  | 'APPEAL_REFUND'
  | 'WITHDRAWAL_RESERVE'
  | 'WITHDRAWAL_PAID'
  | 'WITHDRAWAL_CANCELLED'
  | 'CLAWBACK_RELEASE'
  | 'MANUAL_ADJUSTMENT';

export type LedgerActorType =
  | 'SYSTEM'
  | 'AGENT'
  | 'ADMIN'
  | 'CRON'
  | 'AUTO_VERIFY';

export interface LedgerLine {
  bucket: LedgerBucket;
  delta: Prisma.Decimal;
  /** For a refund: the entry it reverses (each entry may be reversed once). */
  reversalOfEntryId?: string;
  /** Only when one posting has two rows of the same bucket (a refund of two debits). */
  seq?: number;
}

export interface LedgerPosting {
  agentId: string;
  entryType: LedgerEntryType;
  /** The thing that happened (top-up, withdrawal, order id): the idempotency prefix. */
  entityId: string;
  lines: LedgerLine[];
  actorType: LedgerActorType;
  actorId?: string;
  orderId?: string;
  topupId?: string;
  withdrawalId?: string;
  reason?: string;
}

export interface WalletBalances {
  lockedDepositUsdt: Prisma.Decimal;
  availableFloatUsdt: Prisma.Decimal;
  pendingReservedUsdt: Prisma.Decimal;
}

const COLUMN_OF: Record<Exclude<LedgerBucket, 'MEMO'>, keyof WalletBalances> = {
  LOCKED: 'lockedDepositUsdt',
  FLOAT: 'availableFloatUsdt',
  PENDING: 'pendingReservedUsdt',
};

/** A posting would take a bucket below zero. Nothing was written. */
export class RemittanceInsufficientBalanceError extends Error {
  constructor(readonly bucket: LedgerBucket) {
    super(`the ${bucket} balance is not enough for this`);
    this.name = 'RemittanceInsufficientBalanceError';
  }
}

export class RemittanceWalletMissingError extends Error {
  constructor(readonly agentId: string) {
    super('the agent has no wallet');
    this.name = 'RemittanceWalletMissingError';
  }
}

export const ledgerKey = (
  posting: Pick<LedgerPosting, 'entityId' | 'entryType'>,
  line: Pick<LedgerLine, 'bucket' | 'seq'>
): string =>
  `${posting.entityId}:${posting.entryType}:${line.bucket}` +
  (line.seq === undefined ? '' : `:${line.seq}`);

type Tx = Prisma.TransactionClient;

/** Locks the wallet row until the transaction ends and returns the three balances. */
export async function lockWallet(
  tx: Tx,
  agentId: string
): Promise<WalletBalances> {
  const rows = await tx.$queryRaw<Array<Record<keyof WalletBalances, unknown>>>`
    SELECT "lockedDepositUsdt", "availableFloatUsdt", "pendingReservedUsdt"
      FROM "RemittanceAgentWallet"
     WHERE "agentId" = ${agentId}
       FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new RemittanceWalletMissingError(agentId);
  return {
    lockedDepositUsdt: new Prisma.Decimal(String(row.lockedDepositUsdt)),
    availableFloatUsdt: new Prisma.Decimal(String(row.availableFloatUsdt)),
    pendingReservedUsdt: new Prisma.Decimal(String(row.pendingReservedUsdt)),
  };
}

function assertWellFormed(posting: LedgerPosting): void {
  if (posting.lines.length === 0) {
    throw new Error('a ledger posting needs at least one line');
  }
  const keys = new Set(posting.lines.map((line) => ledgerKey(posting, line)));
  if (keys.size !== posting.lines.length) {
    throw new Error('two lines of one posting have the same key');
  }
  for (const line of posting.lines) {
    if (line.delta.decimalPlaces() > 6) {
      throw new Error('a ledger amount has at most 6 decimals');
    }
    if (line.bucket === 'MEMO' ? !line.delta.isZero() : line.delta.isZero()) {
      throw new Error('only a MEMO line moves nothing, and it moves nothing');
    }
    if (posting.entryType === 'APPEAL_REFUND' && !line.reversalOfEntryId) {
      throw new Error('a refund names the entry it reverses');
    }
  }
}

/**
 * Writes one posting and the wallet change it causes, inside the caller's transaction.
 *
 * @throws RemittanceInsufficientBalanceError before anything is written
 */
export async function postLedger(
  tx: Tx,
  posting: LedgerPosting
): Promise<WalletBalances> {
  assertWellFormed(posting);
  const balances = await lockWallet(tx, posting.agentId);

  const rows: Prisma.RemittanceLedgerEntryCreateManyInput[] = [];
  const touched = new Set<keyof WalletBalances>();
  for (const line of posting.lines) {
    let balanceAfter = new Prisma.Decimal(0);
    if (line.bucket !== 'MEMO') {
      const column = COLUMN_OF[line.bucket];
      balanceAfter = balances[column].plus(line.delta);
      if (balanceAfter.isNegative()) {
        throw new RemittanceInsufficientBalanceError(line.bucket);
      }
      balances[column] = balanceAfter;
      touched.add(column);
    }
    rows.push({
      agentId: posting.agentId,
      entryType: posting.entryType,
      bucket: line.bucket,
      deltaUsdt: line.delta,
      balanceAfterUsdt: balanceAfter,
      orderId: posting.orderId,
      topupId: posting.topupId,
      withdrawalId: posting.withdrawalId,
      reversalOfEntryId: line.reversalOfEntryId,
      actorType: posting.actorType,
      actorId: posting.actorId,
      idempotencyKey: ledgerKey(posting, line),
      reason: posting.reason,
    });
  }

  if (touched.size > 0) {
    const data: Prisma.RemittanceAgentWalletUpdateInput = {
      version: { increment: 1 },
    };
    for (const column of touched) data[column] = balances[column];
    await tx.remittanceAgentWallet.update({
      where: { agentId: posting.agentId },
      data,
    });
  }
  await tx.remittanceLedgerEntry.createMany({ data: rows });
  return balances;
}

/**
 * The buckets where the wallet and the ledger disagree (empty when they agree). The daily
 * reconciliation of a later milestone alerts and pauses the agent on any entry here.
 */
export async function ledgerDrift(
  db: Pick<Tx, 'remittanceAgentWallet' | 'remittanceLedgerEntry'>,
  agentId: string
): Promise<Array<{ bucket: LedgerBucket; wallet: string; ledger: string }>> {
  // One after the other: inside a transaction they share one connection.
  const wallet = await db.remittanceAgentWallet.findUnique({
    where: { agentId },
  });
  const sums = await db.remittanceLedgerEntry.groupBy({
    by: ['bucket'],
    where: { agentId },
    _sum: { deltaUsdt: true },
  });
  if (!wallet) throw new RemittanceWalletMissingError(agentId);

  const drift: Array<{ bucket: LedgerBucket; wallet: string; ledger: string }> =
    [];
  for (const [bucket, column] of Object.entries(COLUMN_OF) as Array<
    [Exclude<LedgerBucket, 'MEMO'>, keyof WalletBalances]
  >) {
    // A bucket with no rows has moved nothing.
    const total = sums.find((row) => row.bucket === bucket)?._sum.deltaUsdt;
    const ledger = total ? new Prisma.Decimal(total) : new Prisma.Decimal(0);
    if (!ledger.equals(wallet[column])) {
      drift.push({
        bucket,
        wallet: wallet[column].toString(),
        ledger: ledger.toString(),
      });
    }
  }
  return drift;
}

// SHARED-END
