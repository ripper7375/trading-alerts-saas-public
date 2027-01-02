/**
 * Import of DavinTrade's own treasury movements from exchange and Wise exports (Milestone 3), for
 * reconciliation and Thai accounting. It runs in money-service (design rev 5.3, item 7), which may
 * only read and add these rows: a row's match status is decided when it is inserted and is never
 * changed afterwards.
 *
 * Importing the same export twice adds nothing: the unique index on (rail, network or '',
 * direction, reference without case) drops the repeats, and the answer counts them.
 *
 *   money in   (DEPOSIT, WISE_IN)  → an agent top-up with the same rail, network and reference
 *   money out  (the other three)   → a paid withdrawal with the same rail, network and reference
 *   an exchange transfer that matches nothing is a TREASURY_HOP
 *   a match whose USDT amount differs is NEEDS_REVIEW
 *
 * @module remittance/remittance-treasury.service
 */

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { newReference, type Tx, writeAudit } from './remittance-common';
import type { TreasuryRow } from './remittance.schemas';

export type TreasuryMatchStatus =
  | 'MATCHED_TOPUP'
  | 'MATCHED_WITHDRAWAL'
  | 'TREASURY_HOP'
  | 'UNMATCHED'
  | 'NEEDS_REVIEW';

const INCOMING = new Set(['DEPOSIT', 'WISE_IN']);

interface Match {
  matchStatus: TreasuryMatchStatus;
  matchedTopupId?: string;
  matchedWithdrawalId?: string;
}

interface Candidate {
  id: string;
  rail: string;
  network: string | null;
  reference: string;
  /** The USDT that moved, when the app knows it. */
  usdt: Prisma.Decimal | null;
}

/** The treasury calls a direct Thai bank transfer TH_BANK; a top-up calls it TH_BANK_DIRECT. */
const topupRailOf = (rail: string): string =>
  rail === 'TH_BANK' ? 'TH_BANK_DIRECT' : rail;

export function matchTreasuryRow(
  row: TreasuryRow,
  topups: Candidate[],
  withdrawals: Candidate[]
): Match {
  const incoming = INCOMING.has(row.direction);
  const rail = incoming ? topupRailOf(row.rail) : row.rail;
  const found = (incoming ? topups : withdrawals).find(
    (c) =>
      c.rail === rail &&
      c.network === (row.network ?? null) &&
      c.reference === row.txHashOrRef
  );
  if (!found) {
    return {
      matchStatus:
        row.direction === 'EXCHANGE_TRANSFER' ? 'TREASURY_HOP' : 'UNMATCHED',
    };
  }
  const differs =
    row.asset === 'USDT' &&
    found.usdt !== null &&
    !found.usdt.equals(new Prisma.Decimal(row.amount));
  return {
    matchStatus: differs
      ? 'NEEDS_REVIEW'
      : incoming
        ? 'MATCHED_TOPUP'
        : 'MATCHED_WITHDRAWAL',
    ...(incoming
      ? { matchedTopupId: found.id }
      : { matchedWithdrawalId: found.id }),
  };
}

@Injectable()
export class RemittanceTreasuryService {
  constructor(private readonly prisma: PrismaService) {}

  private async candidates(tx: Tx, references: string[]) {
    const [topups, withdrawals] = await Promise.all([
      tx.remittanceAgentTopup.findMany({
        where: {
          txHashOrProviderRef: { in: references },
          status: { not: 'REJECTED' },
        },
        select: {
          id: true,
          rail: true,
          network: true,
          txHashOrProviderRef: true,
          netReceivedUsdt: true,
        },
      }),
      tx.remittanceAgentWithdrawal.findMany({
        where: { txHashOrRef: { in: references }, status: 'PAID' },
        select: {
          id: true,
          rail: true,
          network: true,
          txHashOrRef: true,
          netSentUsdt: true,
        },
      }),
    ]);
    return {
      topups: topups.map((t) => ({
        id: t.id,
        rail: t.rail,
        network: t.network,
        reference: t.txHashOrProviderRef,
        usdt: t.netReceivedUsdt,
      })),
      withdrawals: withdrawals.map((w) => ({
        id: w.id,
        rail: w.rail,
        network: w.network,
        reference: w.txHashOrRef as string,
        usdt: w.netSentUsdt,
      })),
    };
  }

  async import(adminId: string, rows: TreasuryRow[]) {
    const importBatchId = newReference('TRI');

    return this.prisma.$transaction(async (tx) => {
      const { topups, withdrawals } = await this.candidates(
        tx,
        rows.map((row) => row.txHashOrRef)
      );
      const data = rows.map((row) => ({
        direction: row.direction,
        rail: row.rail,
        network: row.network ?? null,
        asset: row.asset,
        amount: row.amount,
        fee: row.fee,
        txHashOrRef: row.txHashOrRef,
        valueThb: row.valueThb,
        valueUsd: row.valueUsd,
        txDateUtc: row.txDateUtc,
        importBatchId,
        uploadedBy: adminId,
        ...matchTreasuryRow(row, topups, withdrawals),
      }));

      // ON CONFLICT DO NOTHING against the dedup index.
      const { count } = await tx.remittanceTreasuryLedgerEntry.createMany({
        data,
        skipDuplicates: true,
      });
      const statuses = await tx.remittanceTreasuryLedgerEntry.groupBy({
        by: ['matchStatus'],
        where: { importBatchId },
        _count: { _all: true },
      });
      const result = {
        importBatchId,
        received: rows.length,
        inserted: count,
        duplicates: rows.length - count,
        byStatus: Object.fromEntries(
          statuses.map((s) => [s.matchStatus, s._count._all])
        ),
      };
      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: 'TREASURY_IMPORTED',
        entityType: 'RemittanceTreasuryLedgerEntry',
        entityId: importBatchId,
        after: result,
      });
      return result;
    });
  }
}
