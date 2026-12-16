/**
 * POST /api/reseller/videos  (Milestone 5)
 *
 * The reseller's own video workflow:
 *  - `{ platform, title, captionText?, draftUrl }`              submit a draft (`https://` URL);
 *  - `{ action: 'publish', videoId, publishedUrl, publishedAt }` record the live post, ONLY after
 *    the admin approved the draft (`prePublishApproved`) and inside the contract term;
 *  - `{ action: 'set_ad_codes', videoId, sparkAdsAuthCode?, ... }` store a Spark Ads / Partnership
 *    Ads authorization code, encrypted at rest (never returned).
 * Review decisions and strikes stay admin-only: they cannot be reached from here. Ownership is
 * enforced by the reseller id from the session (a video of another reseller answers 404).
 */

import { NextRequest } from 'next/server';

import { requireReseller } from '@/lib/reseller/guard';
import {
  PORTAL_BUDGETS,
  clientIp,
  enforcePortalRateLimit,
  handlePortalError,
  portalJson,
} from '@/lib/reseller/portal-api';
import { parsePortalVideoBody } from '@/lib/reseller/portal-schemas';
import { patchVideo, submitVideo } from '@/lib/reseller/video-ops';
import { AdminApiError } from '@/lib/reseller/admin-api';

export async function POST(request: NextRequest) {
  try {
    const { session, reseller } = await requireReseller();
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.video);

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      throw new AdminApiError(400, 'INVALID_INPUT', 'Invalid request body');
    }
    const parsed = parsePortalVideoBody(raw);
    const ip = clientIp(request);

    const video =
      parsed.action === 'submit'
        ? await submitVideo(
            reseller.id,
            parsed.input,
            session.user.id,
            ip,
            'RESELLER'
          )
        : await patchVideo(
            reseller.id,
            parsed.input,
            session.user.id,
            ip,
            'RESELLER'
          );
    return portalJson({ video }, parsed.action === 'submit' ? 201 : 200);
  } catch (error) {
    return handlePortalError(error, 'POST /api/reseller/videos');
  }
}
