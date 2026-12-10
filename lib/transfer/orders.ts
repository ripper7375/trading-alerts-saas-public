/**
 * Transfer orders (WP-B2): create one, read it back as its owner, attach the
 * payment slip. Approval, rejection and refund are WP-B3.
 *
 * Rules enforced here (the routes only translate them to HTTP):
 *
 * - Only FOUR_MONTH and YEARLY are sold (the public plans). The USD price is the
 *   SystemConfig price at the moment of the order; the baht amount is that times
 *   the live rate, rounded up (`quoteThb`), locked for 48 hours. No live rate, no
 *   order.
 * - One open order per user. Asking again for the same plan returns the open
 *   one; a different plan, or a lapsed one, expires the old one first; an order
 *   whose slip is in review blocks a new one.
 * - An order is only ever shown to its owner: someone else's reference is
 *   `null`, the same as an unknown one.
 * - A slip is a JPEG, PNG or WebP by content, at most 4 MB, kept privately, with
 *   the customer's consent, and its SHA-256 is unique: one slip, one order. The
 *   object is stored BEFORE the order moves to review, so a storage failure
 *   leaves the order open to retry.
 *
 * Server only.
 *
 * @module lib/transfer/orders
 */

import { getAnnualPriceUsd, getFourMonthPriceUsd } from '@/lib/affiliate/db';
import { prisma } from '@/lib/db/prisma';
import { putPrivateObject } from '@/lib/storage/r2';

import type { TransferConfig } from './config';
import { isOrderReference, newOrderReference } from './order-reference';
import { quoteThb, type RateTableLike } from './quote';
import { checkSlipImage, slipSha256 } from './slip-image';

export const ORDER_LIFETIME_MS = 48 * 60 * 60 * 1000;

export const TRANSFER_PLANS = ['FOUR_MONTH', 'YEARLY'] as const;
export type TransferPlan = (typeof TRANSFER_PLANS)[number];

/** The columns of `TransferOrder` this module reads. */
export interface TransferOrderRow {
  id: string;
  reference: string;
  userId: string;
  planType: string;
  priceUsd: number;
  amountThb: number;
  fxRate: number;
  fxAsOf: Date;
  expiresAt: Date;
  status: string;
  payeeNameShown: string;
  slipKey: string | null;
  submittedAt: Date | null;
}

function isTransferPlan(value: string): value is TransferPlan {
  return (TRANSFER_PLANS as readonly string[]).includes(value);
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

/** An unpaid order past its time is EXPIRED, even before the job that writes it runs. */
export function effectiveStatus(order: TransferOrderRow, now: Date): string {
  return order.status === 'AWAITING_SLIP' &&
    order.expiresAt.getTime() <= now.getTime()
    ? 'EXPIRED'
    : order.status;
}

export type CreateOrderResult =
  | { ok: true; created: boolean; order: TransferOrderRow }
  | {
      ok: false;
      reason: 'PLAN_NOT_AVAILABLE' | 'NO_LIVE_RATE' | 'ORDER_IN_REVIEW';
    };

export async function createTransferOrder(input: {
  userId: string;
  planType: string;
  country: string | null;
  rateTable: RateTableLike;
  config: TransferConfig;
  now?: Date;
}): Promise<CreateOrderResult> {
  const now = input.now ?? new Date();
  if (!isTransferPlan(input.planType)) {
    return { ok: false, reason: 'PLAN_NOT_AVAILABLE' };
  }

  const open = (await prisma.transferOrder.findFirst({
    where: {
      userId: input.userId,
      status: { in: ['AWAITING_SLIP', 'PENDING_REVIEW'] },
    },
    orderBy: { createdAt: 'desc' },
  })) as TransferOrderRow | null;

  if (open) {
    if (open.status === 'PENDING_REVIEW') {
      return { ok: false, reason: 'ORDER_IN_REVIEW' };
    }
    if (
      open.planType === input.planType &&
      effectiveStatus(open, now) === 'AWAITING_SLIP'
    ) {
      return { ok: true, created: false, order: open };
    }
    await prisma.transferOrder.updateMany({
      where: { id: open.id, status: 'AWAITING_SLIP' },
      data: { status: 'EXPIRED' },
    });
  }

  const priceUsd =
    input.planType === 'YEARLY'
      ? await getAnnualPriceUsd()
      : await getFourMonthPriceUsd();
  const quote = quoteThb(priceUsd, input.rateTable);
  if (!quote.ok) return { ok: false, reason: 'NO_LIVE_RATE' };

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const order = (await prisma.transferOrder.create({
        data: {
          reference: newOrderReference(),
          userId: input.userId,
          planType: input.planType,
          priceUsd,
          amountThb: quote.amountThb,
          fxRate: quote.fxRate,
          fxAsOf: new Date(quote.fxAsOf),
          expiresAt: new Date(now.getTime() + ORDER_LIFETIME_MS),
          status: 'AWAITING_SLIP',
          country: input.country,
          payeeNameShown: input.config.payeeName,
        },
      })) as TransferOrderRow;
      return { ok: true, created: true, order };
    } catch (error) {
      // A reference collision: draw another. Anything else is real.
      if (!isUniqueViolation(error) || attempt === 2) throw error;
    }
  }
  /* istanbul ignore next: the loop always returns or throws */
  throw new Error('unreachable');
}

/** The order if `userId` owns it; null for an unknown, malformed or foreign reference. */
export async function getOrderForOwner(
  reference: string,
  userId: string
): Promise<TransferOrderRow | null> {
  if (!isOrderReference(reference)) return null;
  const order = (await prisma.transferOrder.findUnique({
    where: { reference },
  })) as TransferOrderRow | null;
  return order && order.userId === userId ? order : null;
}

export type AttachSlipResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | 'CONSENT_REQUIRED'
        | 'NOT_FOUND'
        | 'NOT_OPEN'
        | 'NOT_AN_IMAGE'
        | 'TOO_LARGE'
        | 'SLIP_REUSED';
    };

export async function attachSlip(input: {
  reference: string;
  userId: string;
  bytes: Uint8Array;
  consent: boolean;
  now?: Date;
}): Promise<AttachSlipResult> {
  const now = input.now ?? new Date();
  if (!input.consent) return { ok: false, reason: 'CONSENT_REQUIRED' };

  const order = await getOrderForOwner(input.reference, input.userId);
  if (!order) return { ok: false, reason: 'NOT_FOUND' };
  if (effectiveStatus(order, now) !== 'AWAITING_SLIP') {
    return { ok: false, reason: 'NOT_OPEN' };
  }

  const image = checkSlipImage(input.bytes);
  if (!image.ok) return { ok: false, reason: image.reason };

  const sha = slipSha256(input.bytes);
  const reused = await prisma.transferOrder.findUnique({
    where: { slipSha256: sha },
    select: { id: true },
  });
  if (reused) return { ok: false, reason: 'SLIP_REUSED' };

  const key = `transfer-slips/${order.id}/${sha.slice(0, 16)}.${image.extension}`;
  await putPrivateObject({
    key,
    body: input.bytes,
    contentType: image.contentType,
  });

  try {
    const moved = await prisma.transferOrder.updateMany({
      where: {
        id: order.id,
        status: 'AWAITING_SLIP',
        expiresAt: { gt: now },
      },
      data: {
        status: 'PENDING_REVIEW',
        slipKey: key,
        slipSha256: sha,
        slipConsentAt: now,
        submittedAt: now,
      },
    });
    if (moved.count !== 1) return { ok: false, reason: 'NOT_OPEN' };
  } catch (error) {
    if (isUniqueViolation(error)) return { ok: false, reason: 'SLIP_REUSED' };
    throw error;
  }
  return { ok: true };
}
