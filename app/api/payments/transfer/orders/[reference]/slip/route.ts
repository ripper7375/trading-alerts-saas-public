/**
 * POST /api/payments/transfer/orders/{reference}/slip   (multipart/form-data)
 *
 *   file     the slip image (JPEG, PNG or WebP by content, at most 4 MB)
 *   consent  exactly "true": the customer agrees to DavinTrade keeping the image
 *
 * WP-B2. 204 on success; the order then waits for review. The declared size is
 * checked before the file is read. The service re-checks size and content,
 * refuses a slip already used for another order, and stores the image in the
 * private bucket.
 *
 *   400 CONSENT_REQUIRED / INVALID_REQUEST   413 TOO_LARGE   415 NOT_AN_IMAGE
 *   409 NOT_OPEN / SLIP_REUSED               404 plain
 *
 * @module app/api/payments/transfer/orders/[reference]/slip/route
 */

import { NextRequest, NextResponse } from 'next/server';

import { reportObjectRefusal } from '@/lib/security/user-ban/object-signal';
import {
  reportUpload,
  reportUploadAttempt,
} from '@/lib/security/user-ban/upload-signal';
import { notifyAdminOfSlip } from '@/lib/transfer/notify-admin';
import { attachSlip } from '@/lib/transfer/orders';
import { gate, notFound, respond } from '@/lib/transfer/route-helpers';
import { MAX_SLIP_BYTES } from '@/lib/transfer/slip-image';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteParams {
  params: Promise<{ reference: string }>;
}

const STATUS: Record<string, number> = {
  CONSENT_REQUIRED: 400,
  NOT_AN_IMAGE: 415,
  TOO_LARGE: 413,
  NOT_OPEN: 409,
  SLIP_REUSED: 409,
};

export async function POST(
  request: NextRequest,
  { params }: RouteParams
): Promise<NextResponse> {
  const entry = await gate(request);
  if (!entry.ok) return entry.response;

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!form || !(file instanceof File)) {
    return respond({ code: 'INVALID_REQUEST' }, 400);
  }
  reportUploadAttempt({ userId: entry.userId, role: entry.role, request });
  // Declared size first: do not read a huge body into memory.
  if (file.size > MAX_SLIP_BYTES) return respond({ code: 'TOO_LARGE' }, 413);

  const { reference } = await params;
  const bytes = new Uint8Array(await file.arrayBuffer());
  reportUpload({
    userId: entry.userId,
    role: entry.role,
    request,
    file: { bytes, name: file.name, type: file.type },
  });
  const result = await attachSlip({
    reference,
    userId: entry.userId,
    bytes,
    consent: form.get('consent') === 'true',
  });

  if (result.ok) {
    await notifyAdminOfSlip(reference);
    return respond(null, 204);
  }
  if (result.reason === 'NOT_FOUND') {
    reportObjectRefusal(
      {
        route: '/api/payments/transfer/orders/[reference]/slip',
        user: { id: entry.userId, role: entry.role },
        request,
        objectId: reference,
      },
      404
    );
    return notFound();
  }
  return respond({ code: result.reason }, STATUS[result.reason] ?? 400);
}
