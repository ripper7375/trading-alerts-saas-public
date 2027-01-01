/**
 * POST /api/reseller/videos/[videoId]/bonus-claim
 *
 * The reseller files the View Bonus claim for ONE OF THEIR OWN videos. A video that belongs to
 * another reseller answers 404 before anything is stored or read; the video must be pre-publish
 * approved and published, and the contract's Day-N window must have elapsed. It pays nothing: the
 * Step-Up decision stays an admin action. The contract decides the evidence:
 *
 *  - `IMAGE_SCREENSHOT` (v3.1 / v3.2), multipart (Milestone 5): the Audience Analytics screenshot
 *    (`file`, JPEG / PNG / WebP, at most 4 MB, stored under `reseller-analytics/`, SHA-256
 *    deduplicated), `reportedOrganicViews`, `analyticsCapturedAt`.
 *  - `VIDEO_RECORDING` (v3.3), JSON (View Bonus v2 M2): `{ uploadId }` of a recording already PUT
 *    through `upload-url`. The server checks its size, magic bytes and SHA-256, then queues the AI
 *    pre-screen, which runs after the answer is sent.
 */

import { after, NextRequest } from 'next/server';

import { processBonusAiReview } from '@/lib/reseller/ai-video-review';
import {
  commitVideoBonusClaim,
  submitBonusClaim,
} from '@/lib/reseller/bonus-ops';
import { submitBonusClaimSchema } from '@/lib/reseller/admin-schemas';
import { requireReseller } from '@/lib/reseller/guard';
import {
  reportingMissing,
  type ObjectContext,
} from '@/lib/security/user-ban/object-signal';
import { reportUpload } from '@/lib/security/user-ban/upload-signal';
import {
  AdminApiError,
  PORTAL_BUDGETS,
  clientIp,
  enforcePortalRateLimit,
  handlePortalError,
  isMultipart,
  parseJsonBody,
  parseMultipart,
  portalJson,
} from '@/lib/reseller/portal-api';
import { serializePortalClaim } from '@/lib/reseller/portal-ops';
import { portalVideoClaimSchema } from '@/lib/reseller/portal-schemas';

export const runtime = 'nodejs';

/**
 * Seconds. The commit itself needs a few (hashing 30 MB takes about 66 ms plus the transfer), but
 * `after()` runs inside THIS limit: the AI pre-screen (download, upload to the provider, its
 * processing, inference, delete) needs the rest. A job cut off is picked up by the recovery cron.
 */
export const maxDuration = 300;

interface RouteContext {
  params: Promise<{ videoId: string }>;
}

const asked = (
  request: Request,
  user: { id: string; role?: string | null },
  objectId: string
): ObjectContext => ({
  route: '/api/reseller/videos/[videoId]/bonus-claim',
  user,
  request,
  objectId,
});

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const { session, reseller } = await requireReseller();
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.bonusClaim);
    const { videoId } = await params;
    const actor = { role: 'RESELLER' as const, resellerId: reseller.id };

    if (isMultipart(request)) {
      const form = await parseMultipart(request);
      const input = submitBonusClaimSchema.parse({
        reportedOrganicViews: form.fields['reportedOrganicViews'],
        analyticsCapturedAt: form.fields['analyticsCapturedAt'],
      });
      if (form.file) {
        reportUpload({
          userId: session.user.id,
          role: session.user.role,
          request,
          file: form.file,
        });
      }
      const claim = await reportingMissing(
        submitBonusClaim(
          videoId,
          input,
          form.file?.bytes ?? null,
          session.user.id,
          clientIp(request),
          actor
        ),
        asked(request, session.user, videoId),
        'Video not found'
      );
      return portalJson({ claim: serializePortalClaim(claim) }, 201);
    }

    if (
      !(request.headers.get('content-type') ?? '')
        .toLowerCase()
        .startsWith('application/json')
    ) {
      throw new AdminApiError(
        400,
        'INVALID_INPUT',
        'Send the screenshot as multipart form data, or the upload id as JSON'
      );
    }
    const input = await parseJsonBody(request, portalVideoClaimSchema);
    // Either the video or the upload named can be what is not theirs.
    const claim = await reportingMissing(
      reportingMissing(
        commitVideoBonusClaim(
          videoId,
          input.uploadId,
          session.user.id,
          clientIp(request),
          actor
        ),
        asked(request, session.user, videoId),
        'Video not found'
      ),
      asked(request, session.user, input.uploadId),
      'Upload not found'
    );
    // best-effort: a job that does not finish is recovered by the cron or the admin's Retry
    after(() => processBonusAiReview(claim.id));
    return portalJson({ claim: serializePortalClaim(claim) }, 201);
  } catch (error) {
    return handlePortalError(
      error,
      'POST /api/reseller/videos/[videoId]/bonus-claim'
    );
  }
}
