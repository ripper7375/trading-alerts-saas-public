/**
 * POST /api/reseller/problem-cases/[caseId]/slip   (multipart/form-data)
 *
 *   file     the image
 *   consent  exactly "true": the buyer agrees to DavinTrade keeping it
 *
 * A signed-in buyer attaches the payment slip to their own problem case: a JPEG, PNG or WebP image
 * of at most 4 MB. Not behind the claim switch: a case that exists must stay usable.
 *
 * @module app/api/reseller/problem-cases/[caseId]/slip/route
 */

import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import {
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  portalJson,
} from '@/lib/reseller/portal-api';
import { reportingMissing } from '@/lib/security/user-ban/object-signal';
import { attachSlip } from '@/lib/reseller/problem-slips';
import {
  reportUpload,
  reportUploadAttempt,
} from '@/lib/security/user-ban/upload-signal';
import { MAX_SLIP_BYTES } from '@/lib/transfer/slip-image';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ caseId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) {
      return portalJson({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }
    await enforcePortalRateLimit(userId, PORTAL_BUDGETS.caseSlip);

    const form = await request.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) {
      return portalJson(
        { error: 'Attach an image', code: 'INVALID_INPUT' },
        400
      );
    }
    reportUploadAttempt({ userId, role: session.user.role, request });
    // Declared size first: do not read a huge body into memory.
    if (file.size > MAX_SLIP_BYTES) {
      return portalJson(
        { error: 'A file is at most 4 MB', code: 'FILE_TOO_LARGE' },
        413
      );
    }

    if (form?.get('consent') !== 'true') {
      return portalJson(
        { error: 'Agree to keeping the image', code: 'CONSENT_REQUIRED' },
        400
      );
    }

    const { caseId } = await params;
    const bytes = new Uint8Array(await file.arrayBuffer());
    reportUpload({
      userId,
      role: session.user.role,
      request,
      file: { bytes, name: file.name, type: file.type },
    });
    await reportingMissing(
      attachSlip({ caseId, userId, bytes }),
      {
        route: '/api/reseller/problem-cases/[caseId]/slip',
        user: { id: userId, role: session.user.role },
        request,
        objectId: caseId,
      },
      'Case not found'
    );
    return portalJson({ ok: true }, 201);
  } catch (error) {
    return handlePortalError(
      error,
      'POST /api/reseller/problem-cases/[caseId]/slip'
    );
  }
}
