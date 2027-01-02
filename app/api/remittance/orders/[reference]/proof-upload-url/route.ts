/**
 * POST /api/remittance/orders/{reference}/proof-upload-url
 *
 * Body `{ contentType, byteSize }`. The order's owner gets a single-use, ten-minute presigned PUT
 * into the private remittance bucket for a JPEG, PNG, WebP or PDF of at most 5 MB.
 *
 * @module app/api/remittance/orders/[reference]/proof-upload-url/route
 */

import { NextRequest } from 'next/server';

import { handleUploadUrl } from '@/lib/remittance/proof-route';
import { reportObjectRefusal } from '@/lib/security/user-ban/object-signal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ reference: string }> }
): Promise<Response> {
  const { reference } = await params;
  return handleUploadUrl(request, reference, (user) =>
    reportObjectRefusal(
      {
        route: '/api/remittance/orders/[reference]/proof-upload-url',
        user,
        request,
        objectId: reference,
      },
      404
    )
  );
}
