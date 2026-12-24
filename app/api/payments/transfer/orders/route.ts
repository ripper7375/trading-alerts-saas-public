/**
 * POST /api/payments/transfer/orders  { planType: 'FOUR_MONTH' | 'YEARLY' }
 *
 * Creates the signed-in visitor's Thai bank-transfer order, or returns the one
 * that is already open (WP-B2). The baht amount is the SystemConfig price times
 * a FRESH live rate, rounded up, locked for 48 hours; without a live rate the
 * answer is 503 and nothing is created.
 *
 *   201 a new order      200 the open order again
 *   400 PLAN_NOT_AVAILABLE   409 ORDER_IN_REVIEW   503 NO_LIVE_RATE
 *
 * 404 (plain) for anyone who may not use bank transfer. See `gate`.
 *
 * @module app/api/payments/transfer/orders/route
 */

import { PriceUnavailableError } from '@/lib/billing/price-unavailable';
import { NextRequest, NextResponse } from 'next/server';

import { getUsdRateTable } from '@/lib/fx/usd-rates';
import { createTransferOrder } from '@/lib/transfer/orders';
import { orderView } from '@/lib/transfer/order-view';
import { gate, respond } from '@/lib/transfer/route-helpers';
import { trustedCountry } from '@/lib/trial/trusted-country';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STATUS: Record<string, number> = {
  PLAN_NOT_AVAILABLE: 400,
  ORDER_IN_REVIEW: 409,
  NO_LIVE_RATE: 503,
};

export async function POST(request: NextRequest): Promise<NextResponse> {
  const entry = await gate(request);
  if (!entry.ok) return entry.response;

  const body = (await request.json().catch(() => null)) as {
    planType?: unknown;
  } | null;
  if (!body || typeof body.planType !== 'string') {
    return respond({ code: 'INVALID_REQUEST' }, 400);
  }

  const now = new Date();
  let result: Awaited<ReturnType<typeof createTransferOrder>>;
  try {
    result = await createTransferOrder({
      userId: entry.userId,
      planType: body.planType,
      country: trustedCountry(request.headers),
      rateTable: await getUsdRateTable({ fresh: true }),
      config: entry.config,
      now,
    });
  } catch (error) {
    if (error instanceof PriceUnavailableError) {
      return respond({ code: 'PRICE_UNAVAILABLE' }, 503);
    }
    throw error;
  }
  if (!result.ok) {
    return respond({ code: result.reason }, STATUS[result.reason] ?? 400);
  }
  return respond(
    orderView(result.order, entry.config, now),
    result.created ? 201 : 200
  );
}
