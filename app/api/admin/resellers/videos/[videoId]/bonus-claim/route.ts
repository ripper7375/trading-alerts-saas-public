/**
 * POST /api/admin/resellers/videos/[videoId]/bonus-claim  (multipart)
 *
 * Files a Day-30 View Bonus claim: the Audience Analytics screenshot (`file`, JPEG / PNG / WebP,
 * at most 4 MB, stored under `reseller-analytics/`), `reportedOrganicViews` and
 * `analyticsCapturedAt`. The video must be pre-publish approved and published, and the contract's
 * Day-N window must have elapsed (422 BONUS_WINDOW_NOT_ELAPSED). The rate and cap come from the
 * contract. This decides and pays nothing: the Step-Up decision is `PATCH .../bonus-claims/[claimId]`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  AdminApiError,
  adminJson,
  clientIp,
  handleAdminError,
  isMultipart,
  parseMultipart,
} from '@/lib/reseller/admin-api';
import { submitBonusClaimSchema } from '@/lib/reseller/admin-schemas';
import { submitBonusClaim } from '@/lib/reseller/bonus-ops';

interface RouteContext {
  params: Promise<{ videoId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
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
      clientIp(request)
    );
    return adminJson({ claim }, 201);
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/videos/[videoId]/bonus-claim'
    );
  }
}
