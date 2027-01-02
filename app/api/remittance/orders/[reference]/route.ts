/**
 * GET /api/remittance/orders/{reference}
 *
 * The signed-in owner's local payment order. Someone else's and an unknown reference are the same
 * 404 (and are reported, see OBJECT_ROUTES). money-service decides; there is no local fallback.
 *
 * @module app/api/remittance/orders/[reference]/route
 */

import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';

import { authOptions } from '@/lib/auth/auth-options';
import { MoneyServiceError } from '@/lib/money-service/write-routes';
import {
  forwardToRemittance,
  remittanceError,
  remittanceJson,
} from '@/lib/remittance/proxy';
import { reportObjectRefusal } from '@/lib/security/user-ban/object-signal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The shape money-service makes; nothing else is ever put into its address. */
const REFERENCE = /^RMT-[A-Z]{2}-\d{8}-[A-Z0-9]{4,16}$/;

interface RouteParams {
  params: Promise<{ reference: string }>;
}

export async function GET(
  request: NextRequest,
  { params }: RouteParams
): Promise<NextResponse> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return remittanceJson(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        401
      );
    }
    const { reference } = await params;
    const refused = () =>
      reportObjectRefusal(
        {
          route: '/api/remittance/orders/[reference]',
          user: { id: session.user.id, role: session.user.role },
          request,
          objectId: reference,
        },
        404
      );

    if (!REFERENCE.test(reference)) {
      refused();
      return remittanceJson(
        { error: 'Order not found', code: 'REMITTANCE_ORDER_NOT_FOUND' },
        404
      );
    }

    try {
      return await forwardToRemittance(request, `/orders/${reference}`, 'GET');
    } catch (error) {
      // Only the order's own "not found": a missing route upstream says nothing about the account.
      if (
        error instanceof MoneyServiceError &&
        (error.body as { code?: string }).code === 'REMITTANCE_ORDER_NOT_FOUND'
      ) {
        refused();
      }
      throw error;
    }
  } catch (error) {
    return remittanceError(error, 'GET /api/remittance/orders/[reference]');
  }
}
