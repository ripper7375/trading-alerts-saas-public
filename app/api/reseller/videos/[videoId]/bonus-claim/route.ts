/**
 * POST /api/reseller/videos/[videoId]/bonus-claim  (multipart, Milestone 5)
 *
 * The reseller files the Day-30 View Bonus claim for ONE OF THEIR OWN videos: the Audience
 * Analytics screenshot (`file`, JPEG / PNG / WebP, at most 4 MB, stored under `reseller-analytics/`,
 * SHA-256 deduplicated), `reportedOrganicViews`, `analyticsCapturedAt`. A video that belongs to
 * another reseller answers 404 before anything is stored; the video must be pre-publish approved
 * and published, and the contract's Day-N window must have elapsed. It pays nothing: the Step-Up
 * decision stays an admin action.
 */

import { NextRequest } from 'next/server';

import { submitBonusClaim } from '@/lib/reseller/bonus-ops';
import { submitBonusClaimSchema } from '@/lib/reseller/admin-schemas';
import { requireReseller } from '@/lib/reseller/guard';
import {
  AdminApiError,
  PORTAL_BUDGETS,
  clientIp,
  enforcePortalRateLimit,
  handlePortalError,
  isMultipart,
  parseMultipart,
  portalJson,
} from '@/lib/reseller/portal-api';
import { serializePortalClaim } from '@/lib/reseller/portal-ops';

interface RouteContext {
  params: Promise<{ videoId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const { session, reseller } = await requireReseller();
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.bonusClaim);
    const { videoId } = await params;
    if (!isMultipart(request)) {
      throw new AdminApiError(
        400,
        'INVALID_INPUT',
        'Send the screenshot as multipart form data'
      );
    }
    const form = await parseMultipart(request);
    const input = submitBonusClaimSchema.parse({
      reportedOrganicViews: form.fields['reportedOrganicViews'],
      analyticsCapturedAt: form.fields['analyticsCapturedAt'],
    });
    const claim = await submitBonusClaim(
      videoId,
      input,
      form.file?.bytes ?? null,
      session.user.id,
      clientIp(request),
      { role: 'RESELLER', resellerId: reseller.id }
    );
    return portalJson({ claim: serializePortalClaim(claim) }, 201);
  } catch (error) {
    return handlePortalError(
      error,
      'POST /api/reseller/videos/[videoId]/bonus-claim'
    );
  }
}
