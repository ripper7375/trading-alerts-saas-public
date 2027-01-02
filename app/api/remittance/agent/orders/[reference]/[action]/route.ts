/**
 * POST /api/remittance/agent/orders/{reference}/{action}
 *
 * The assigned agent's answer to a payment proof: `confirm`, `pending-clearing`, `reject` or
 * `amount-mismatch`. money-service decides everything: who the agent is, whether the order is
 * theirs, the risk block, the two-factor session for `confirm` and the `Idempotency-Key`, which is
 * forwarded as sent. There is no local fallback. Another agent's order and an unknown one are the
 * same 404 (and are reported, see OBJECT_ROUTES).
 *
 * @module app/api/remittance/agent/orders/[reference]/[action]/route
 */

import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { authOptions } from '@/lib/auth/auth-options';
import { csrfErrorResponse, validateOrigin } from '@/lib/csrf';
import { MoneyServiceError } from '@/lib/money-service/write-routes';
import {
  forwardToRemittance,
  remittanceError,
  remittanceJson,
} from '@/lib/remittance/proxy';
import { REMITTANCE_REFERENCE } from '@/lib/remittance/reference';
import { reportObjectRefusal } from '@/lib/security/user-ban/object-signal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ACTIONS = new Set([
  'confirm',
  'pending-clearing',
  'reject',
  'amount-mismatch',
]);

const notFound = () =>
  remittanceJson({ error: 'Order not found', code: 'NOT_FOUND' }, 404);

interface RouteParams {
  params: Promise<{ reference: string; action: string }>;
}

export async function POST(
  request: NextRequest,
  { params }: RouteParams
): Promise<Response> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return remittanceJson(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        401
      );
    }
    if (!(await validateOrigin(request))) return csrfErrorResponse();
    const { reference, action } = await params;
    if (!ACTIONS.has(action)) return notFound();

    const refused = () =>
      reportObjectRefusal(
        {
          route: '/api/remittance/agent/orders/[reference]/[action]',
          user: { id: session.user.id, role: session.user.role },
          request,
          objectId: reference,
        },
        404
      );
    if (!REMITTANCE_REFERENCE.test(reference)) {
      refused();
      return notFound();
    }

    try {
      return await forwardToRemittance(
        request,
        `/agent/orders/${reference}/${action}`,
        'POST'
      );
    } catch (error) {
      // Only the order's own "not found": a missing route upstream says nothing about the account.
      if (
        error instanceof MoneyServiceError &&
        (error.body as { code?: string }).code === 'NOT_FOUND'
      ) {
        refused();
      }
      throw error;
    }
  } catch (error) {
    return remittanceError(
      error,
      'POST /api/remittance/agent/orders/[reference]/[action]'
    );
  }
}
