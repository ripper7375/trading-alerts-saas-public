/**
 * POST /api/reseller/reviews/[reviewId]/report  `{ reason, note? }`  (ratings and reviews, Stage 2)
 *
 * Asks an admin to look at a published review of the reseller of the session, for one of four
 * reasons. Nothing public changes.
 *
 * @module app/api/reseller/reviews/[reviewId]/report/route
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
import { REVIEW_REASONS, reportReview } from '@/lib/reseller/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z
  .object({
    reason: z.enum(REVIEW_REASONS),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

export async function POST(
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
        reportReview(reseller.id, reviewId, input.reason, input.note || null),
        {
          route: '/api/reseller/reviews/[reviewId]/report',
          user: session.user,
          request,
          objectId: reviewId,
        },
        'Review not found'
      )
    );
  } catch (error) {
    return handlePortalError(error, 'POST /api/reseller/reviews/report');
  }
}
