/**
 * POST /api/remittance/orders/{reference}/proof
 *
 * Body `{ intentId, referenceId, declaredPaidAt, consent: true }`, after the file was PUT to the
 * upload URL. The file is read back, checked, cleaned and attached to the order, which goes to
 * review.
 *
 * @module app/api/remittance/orders/[reference]/proof/route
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
          route: '/api/remittance/orders/[reference]/proof',
          user,
          request,
          objectId: reference,
        },
        404
      ),
    'CUSTOMER_PROOF'
  );
}
