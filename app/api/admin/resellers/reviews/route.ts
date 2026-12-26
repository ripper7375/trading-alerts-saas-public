/**
 * GET /api/admin/resellers/reviews?filter=HELD|REPORTED|HIDDEN: one moderation queue (held by
 * default) and how many reviews are waiting. Moderation stays available while reviews are off.
 *
 * @module app/api/admin/resellers/reviews/route
 */

import { z } from 'zod';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, handleAdminError } from '@/lib/reseller/admin-api';
import {
  countOpenReviews,
  listReviewsForAdmin,
} from '@/lib/reseller/review-admin-ops';

export const dynamic = 'force-dynamic';

const filterSchema = z.enum(['HELD', 'REPORTED', 'HIDDEN']);

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const filter = filterSchema.parse(
      new URL(request.url).searchParams.get('filter') ?? 'HELD'
    );
    const [reviews, open] = await Promise.all([
      listReviewsForAdmin(filter),
      countOpenReviews(),
    ]);
    return adminJson({ reviews, open });
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/reviews');
  }
}
