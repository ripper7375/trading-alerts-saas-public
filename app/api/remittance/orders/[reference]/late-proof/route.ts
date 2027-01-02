/**
 * POST /api/remittance/orders/{reference}/late-proof
 *
 * The same as `/proof`, for an order whose payment time ran out at most 24 hours ago. The order
 * goes to `DISPUTED` for an administrator; the agent's float stays released.
 *
 * @module app/api/remittance/orders/[reference]/late-proof/route
 */

import { NextRequest } from 'next/server';

import { handleProofCommit } from '@/lib/remittance/proof-route';
import { reportObjectRefusal } from '@/lib/security/user-ban/object-signal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ reference: string }> }
): Promise<Response> {
  const { reference } = await params;
  return handleProofCommit(
    request,
    reference,
    (user) =>
      reportObjectRefusal(
        {
          route: '/api/remittance/orders/[reference]/late-proof',
          user,
          request,
          objectId: reference,
        },
        404
      ),
    'LATE_PROOF'
  );
}
