/**
 * The admin's view of transfers (WP-B3): list, slip link, CSV for the
 * accountant. Read only. The stored slip key never leaves the server; the admin
 * gets a presigned URL that expires in about a minute.
 *
 * @module lib/transfer/admin
 */

import { prisma } from '@/lib/db/prisma';
import { getSignedObjectUrl } from '@/lib/storage/r2';

export const TRANSFER_STATUSES = [
  'AWAITING_SLIP',
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
  'REFUNDED',
] as const;
export type TransferStatus = (typeof TRANSFER_STATUSES)[number];

const MAX_ROWS = 500;

async function fetchRows(status: TransferStatus | undefined, take: number) {
  const orders = await prisma.transferOrder.findMany({
    where: status ? { status } : {},
    orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
    take,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: orders.map((o) => o.userId) } },
    select: { id: true, email: true, name: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  return orders.map(({ slipKey, ...order }) => ({
    ...order,
    hasSlip: slipKey !== null,
    email: byId.get(order.userId)?.email ?? null,
    name: byId.get(order.userId)?.name ?? null,
  }));
}

export async function listTransfers(status: TransferStatus | undefined) {
  return fetchRows(status, MAX_ROWS);
}

/** A short-lived URL of the slip image, or null when there is none. */
export async function slipUrlOf(orderId: string): Promise<string | null> {
  const order = await prisma.transferOrder.findUnique({
    where: { id: orderId },
    select: { slipKey: true },
  });
  return order?.slipKey ? getSignedObjectUrl(order.slipKey) : null;
}

/** RFC 4180 quoting, and a leading =, +, -, @, tab or CR defused for spreadsheets. */
export function cell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const CSV_HEADER = [
  'reference',
  'status',
  'plan',
  'price_usd',
  'amount_thb',
  'received_thb',
  'difference_thb',
  'fx_rate',
  'payee_name',
  'bank_reference',
  'transferred_at',
  'submitted_at',
  'approved_at',
  'refunded_at',
  'country',
  'email',
];

export async function exportTransfersCsv(): Promise<string> {
  const rows = await fetchRows(undefined, 10_000);
  const lines = rows.map((r) =>
    [
      r.reference,
      r.status,
      r.planType,
      r.priceUsd,
      r.amountThb,
      r.amountReceivedThb,
      r.amountReceivedThb === null ? null : r.amountReceivedThb - r.amountThb,
      r.fxRate,
      r.payeeNameShown,
      r.bankReference,
      r.transferredAt,
      r.submittedAt,
      r.approvedAt,
      r.refundedAt,
      r.country,
      r.email,
    ]
      .map(cell)
      .join(',')
  );
  return [CSV_HEADER.join(','), ...lines].join('\r\n') + '\r\n';
}
