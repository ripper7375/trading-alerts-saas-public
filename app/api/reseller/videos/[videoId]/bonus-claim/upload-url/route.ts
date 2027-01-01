/**
 * POST /api/reseller/videos/[videoId]/bonus-claim/upload-url  (JSON, View Bonus v2 M2)
 *
 * Step 1 of a screen-recording claim on a `VIDEO_RECORDING` contract: `{ contentType, bytes }`.
 * Checks ownership and that the video may still be claimed (window, grace, cap), records the upload
 * intent and answers a 5-minute presigned PUT into the dedicated evidence bucket, with the headers
 * the browser must send. Its own rate-limit budget. Answers 503 while the feature is switched off.
 */

import { NextRequest } from 'next/server';

import { createEvidenceUpload } from '@/lib/reseller/bonus-ops';
import { requireReseller } from '@/lib/reseller/guard';
import {
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';
import { portalEvidenceUploadSchema } from '@/lib/reseller/portal-schemas';
import { reportingMissing } from '@/lib/security/user-ban/object-signal';

interface RouteContext {
  params: Promise<{ videoId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const { session, reseller } = await requireReseller();
    await enforcePortalRateLimit(
      session.user.id,
      PORTAL_BUDGETS.bonusClaimUploadUrl
    );
    const { videoId } = await params;
    const input = await parseJsonBody(request, portalEvidenceUploadSchema);
    const upload = await reportingMissing(
      createEvidenceUpload(
        videoId,
        { contentType: input.contentType, bytes: input.bytes },
        { role: 'RESELLER', resellerId: reseller.id }
      ),
      {
        route: '/api/reseller/videos/[videoId]/bonus-claim/upload-url',
        user: session.user,
        request,
        objectId: videoId,
      },
      'Video not found'
    );
    return portalJson(upload, 201);
  } catch (error) {
    return handlePortalError(
      error,
      'POST /api/reseller/videos/[videoId]/bonus-claim/upload-url'
    );
  }
}
