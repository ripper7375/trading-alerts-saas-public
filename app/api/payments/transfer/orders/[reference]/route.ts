/**
 * GET /api/payments/transfer/orders/{reference}
 *
 * The signed-in owner's transfer order as the customer sees it (WP-B2): amount,
 * deadline, status, and, only while it waits for its slip, the QR payload and
 * bank details. Someone else's order, an unknown reference and a visitor who
 * may not use bank transfer all get the same plain 404.
 *
 * @module app/api/payments/transfer/orders/[reference]/route
 */

import { NextRequest, NextResponse } from 'next/server';

import { reportObjectRefusal } from '@/lib/security/user-ban/object-signal';
import { getOrderForOwner } from '@/lib/transfer/orders';
import { orderView } from '@/lib/transfer/order-view';
import { gate, notFound, respond } from '@/lib/transfer/route-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteParams {
  params: Promise<{ reference: string }>;
}

export async function GET(
  request: NextRequest,
  { params }: RouteParams
): Promise<NextResponse> {
  const entry = await gate(request);
  if (!entry.ok) return entry.response;

  const { reference } = await params;
  const order = await getOrderForOwner(reference, entry.userId);
  if (!order) {
    reportObjectRefusal(
      {
        route: '/api/payments/transfer/orders/[reference]',
        user: { id: entry.userId, role: entry.role },
        request,
        objectId: reference,
      },
      404
    );
    return notFound();
  }
  return respond(orderView(order, entry.config, new Date()));
}
