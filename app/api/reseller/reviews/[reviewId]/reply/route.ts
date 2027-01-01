/**
 * PUT /api/reseller/reviews/[reviewId]/reply  `{ body }`  (ratings and reviews, Stage 2)
 *
 * The reseller's one reply to a published review of theirs; `null` removes it. Contact details are
 * refused. Ownership comes from the session: another reseller's review answers 404.
 *
 * @module app/api/reseller/reviews/[reviewId]/reply/route
 */

import { z } from 'zod';

import { isResellerReviewsEnabled } from '@/lib/reseller/config';
import { requireReseller } from '@/lib/reseller/guard';
import {
  AdminApiError,
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';
import { reportingMissing } from '@/lib/security/user-ban/object-signal';
import { REVIEW_MAX_LENGTH } from '@/lib/reseller/review-text';
import { setReviewReply } from '@/lib/reseller/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z
  .object({ body: z.string().max(REVIEW_MAX_LENGTH).nullable() })
  .strict();

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ reviewId: string }> }
) {
  try {
    const { session, reseller } = await requireReseller();
    if (!(await isResellerReviewsEnabled())) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Not found');
    }
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.reviewReply);
    const input = await parseJsonBody(request, bodySchema);
    const { reviewId } = await params;
    return portalJson(
      await reportingMissing(
        setReviewReply(reseller.id, reviewId, input.body),
        {
          route: '/api/reseller/reviews/[reviewId]/reply',
          user: session.user,
          request,
          objectId: reviewId,
        },
        'Review not found'
      )
    );
  } catch (error) {
    return handlePortalError(error, 'PUT /api/reseller/reviews/reply');
  }
}
