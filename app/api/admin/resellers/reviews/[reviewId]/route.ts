/**
 * PATCH /api/admin/resellers/reviews/[reviewId]
 * `{ action: 'APPROVE' | 'HIDE' | 'RESTORE' | 'DISMISS_REPORT', reason?, note? }`
 *
 * Records the admin's decision on a review. A hide needs one of the four reasons and a note.
 *
 * @module app/api/admin/resellers/reviews/[reviewId]/route
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { reviewDecisionSchema } from '@/lib/reseller/admin-schemas';
import { decideReview } from '@/lib/reseller/review-admin-ops';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ reviewId: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { reviewId } = await params;
    const decision = await parseJsonBody(request, reviewDecisionSchema);
    await decideReview(reviewId, decision, session.user.id, clientIp(request));
    return adminJson({ ok: true });
  } catch (error) {
    return handleAdminError(
      error,
      'PATCH /api/admin/resellers/reviews/[reviewId]'
    );
  }
}
