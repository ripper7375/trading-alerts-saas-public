/**
 * POST /api/remittance/orders
 *
 * A signed-in customer opens a local payment order. money-service checks who may buy, prices it,
 * assigns an agent and reserves the float; the web route adds the origin check and the limit per
 * address (money-service limits per account). There is no local fallback.
 */

import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { clientIp } from '@/lib/auth/auth-throttle';
import { authOptions } from '@/lib/auth/auth-options';
import { csrfErrorResponse, validateOrigin } from '@/lib/csrf';
import { checkOrderAddressLimit } from '@/lib/remittance/order-limit';
import {
  forwardToRemittance,
  remittanceError,
  remittanceJson,
} from '@/lib/remittance/proxy';
import { reportRateRefusal } from '@/lib/security/user-ban/rate-refusal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return remittanceJson(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        401
      );
    }
    if (!(await validateOrigin(request))) return csrfErrorResponse();

    const verdict = await checkOrderAddressLimit(clientIp(request.headers));
    if (verdict === 'UNAVAILABLE') {
      return remittanceJson(
        {
          error: 'Local payment is not available right now.',
          code: 'RATE_LIMIT_UNAVAILABLE',
        },
        503
      );
    }
    if (verdict === 'LIMITED') {
      await reportRateRefusal(session.user.id);
      return remittanceJson(
        {
          error: 'Too many payment orders. Please try again later.',
          code: 'REMITTANCE_ORDER_RATE_LIMITED',
        },
        429
      );
    }

    return await forwardToRemittance(request, '/orders', 'POST');
  } catch (error) {
    return remittanceError(error, 'POST /api/remittance/orders');
  }
}
