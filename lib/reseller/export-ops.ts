/**
 * The admin's sales / settlement / tax CSV (Milestone 6a):
 * `GET /api/admin/resellers/reports/export`.
 *
 *  - `sales`: wholesale settlements that received money, dated by `paidAt`. A settlement refunded
 *    afterwards stays in the file with status REFUNDED and its refund date, so the books show both.
 *  - `bonuses`: View Bonus payouts (PAID claims), dated by `paidAt`.
 *
 * `from` / `to` are inclusive Asia/Bangkok calendar days (the business files tax in Thailand).
 * Timestamps in the file are UTC. No redeemer data and no ciphertext is selected; every cell goes
 * through the spreadsheet-formula sanitiser. A range with more rows than the cap is refused, never
 * silently cut short.
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';
import { cell } from '@/lib/transfer/admin';

import { AdminApiError } from './admin-api';
import { ICT_OFFSET_HOURS, ictDateOf } from './cutoff';

export const EXPORT_MAX_ROWS = 10_000;

const DAY_MS = 86_400_000;

export interface ExportRange {
  from: string;
  to: string;
}

export interface CsvExport {
  csv: string;
  rowCount: number;
}

/** The first instant of a Bangkok calendar day. */
export function ictDayStart(day: string): Date {
  const date = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new AdminApiError(400, 'INVALID_INPUT', 'Invalid date');
  }
  return new Date(date.getTime() - ICT_OFFSET_HOURS * 3_600_000);
}

function paidAtRange(range: ExportRange): { gte: Date; lt: Date } {
  const gte = ictDayStart(range.from);
  const lt = new Date(ictDayStart(range.to).getTime() + DAY_MS);
  // a day such as 31 February parses as a day in March: refuse it
  if (
    ictDateOf(gte) !== range.from ||
    ictDateOf(new Date(lt.getTime() - 1)) !== range.to ||
    gte.getTime() >= lt.getTime()
  ) {
    throw new AdminApiError(400, 'INVALID_INPUT', 'Invalid date range');
  }
  return { gte, lt };
}

function assertWithinCap(count: number): void {
  if (count > EXPORT_MAX_ROWS) {
    throw new AdminApiError(
      413,
      'EXPORT_TOO_LARGE',
      `More than ${EXPORT_MAX_ROWS} rows: choose a shorter date range`
    );
  }
}

function toCsv(header: readonly string[], rows: unknown[][]): string {
  return [header.join(','), ...rows.map((row) => row.map(cell).join(','))]
    .map((line) => `${line}\r\n`)
    .join('');
}

/** A Decimal as its exact text (never a float), or empty. */
const amount = (value: { toString(): string } | null): string | null =>
  value === null ? null : value.toString();

export const SALES_HEADER = [
  'contractNumber',
  'partnerHandle',
  'settlementReference',
  'status',
  'paymentMethod',
  'externalTransactionRef',
  'txSourceAddress',
  'codeCount',
  'unitWholesalePriceUsd',
  'amountReceivedUsd',
  'valueThb',
  'paidAt',
  'cutoffBatchDate',
  'refundedAt',
  'sequenceLabels',
] as const;

export async function buildSalesCsv(range: ExportRange): Promise<CsvExport> {
  const rows = await prisma.resellerSettlement.findMany({
    where: {
      status: { in: ['CONFIRMED', 'REFUNDED'] },
      paidAt: paidAtRange(range),
    },
    orderBy: [{ paidAt: 'asc' }, { reference: 'asc' }],
    take: EXPORT_MAX_ROWS + 1,
    select: {
      reference: true,
      status: true,
      paymentMethod: true,
      externalTransactionRef: true,
      txSourceAddress: true,
      codeCount: true,
      unitWholesalePriceUsd: true,
      amountReceivedUsd: true,
      valueThb: true,
      paidAt: true,
      cutoffBatchDate: true,
      refundedAt: true,
      contract: { select: { contractNumber: true } },
      reseller: { select: { partnerHandle: true } },
      unlockedCodes: {
        select: { sequenceLabel: true },
        orderBy: { sequenceLabel: 'asc' },
      },
    },
  });
  assertWithinCap(rows.length);
  return {
    rowCount: rows.length,
    csv: toCsv(
      SALES_HEADER,
      rows.map((row) => [
        row.contract.contractNumber,
        row.reseller.partnerHandle,
        row.reference,
        row.status,
        row.paymentMethod,
        row.externalTransactionRef,
        row.txSourceAddress,
        row.codeCount,
        amount(row.unitWholesalePriceUsd),
        amount(row.amountReceivedUsd),
        amount(row.valueThb),
        row.paidAt,
        row.cutoffBatchDate,
        row.refundedAt,
        row.unlockedCodes.map((code) => code.sequenceLabel).join(' '),
      ])
    ),
  };
}

export const BONUS_HEADER = [
  'contractNumber',
  'partnerHandle',
  'claimId',
  'verifiedOrganicViews',
  'bonusPaidUsd',
  'payoutMethod',
  'payoutReference',
  'paidAt',
] as const;

export async function buildBonusCsv(range: ExportRange): Promise<CsvExport> {
  const rows = await prisma.resellerViewBonusClaim.findMany({
    where: { status: 'PAID', paidAt: paidAtRange(range) },
    orderBy: [{ paidAt: 'asc' }, { id: 'asc' }],
    take: EXPORT_MAX_ROWS + 1,
    select: {
      id: true,
      verifiedOrganicViews: true,
      calculatedBonusUsd: true,
      payoutMethod: true,
      payoutReference: true,
      paidAt: true,
      contract: { select: { contractNumber: true } },
      reseller: { select: { partnerHandle: true } },
    },
  });
  assertWithinCap(rows.length);
  return {
    rowCount: rows.length,
    csv: toCsv(
      BONUS_HEADER,
      rows.map((row) => [
        row.contract.contractNumber,
        row.reseller.partnerHandle,
        row.id,
        row.verifiedOrganicViews,
        amount(row.calculatedBonusUsd),
        row.payoutMethod,
        row.payoutReference,
        row.paidAt,
      ])
    ),
  };
}
