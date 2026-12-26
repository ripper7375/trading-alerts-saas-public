/**
 * GET /api/reseller/reviews?page=1  (ratings and reviews, Stage 2)
 *
 * The published reviews of the reseller of the session, with their count and average. 404 while
 * reviews are off.
 *
 * @module app/api/reseller/reviews/route
 */

import { parsePaging } from '@/lib/reseller/admin-api';
import { isResellerReviewsEnabled } from '@/lib/reseller/config';
import { requireReseller } from '@/lib/reseller/guard';
import {
  AdminApiError,
  handlePortalError,
  portalJson,
} from '@/lib/reseller/portal-api';
import {
  getRatingSummary,
  listReviewsForReseller,
} from '@/lib/reseller/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const { reseller } = await requireReseller();
    if (!(await isResellerReviewsEnabled())) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Not found');
    }
    const { page } = parsePaging(new URL(request.url));
    const [list, rating] = await Promise.all([
      listReviewsForReseller(reseller.id, page),
      getRatingSummary(reseller.id),
    ]);
    return portalJson({ ...list, ...rating });
  } catch (error) {
    return handlePortalError(error, 'GET /api/reseller/reviews');
  }
}
