/**
 * /api/reseller/reviews/mine  (ratings and reviews, Stage 2)
 *
 * The signed-in customer's own review of a reseller. Without `handle`, GET lists the resellers they
 * are asked to rate. Everything is 404 while reviews are off. Ten writes an hour per account.
 *
 * @module app/api/reseller/reviews/mine/route
 */

import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';

import { authOptions } from '@/lib/auth/auth-options';
import { prisma } from '@/lib/db/prisma';
import { isResellerReviewsEnabled } from '@/lib/reseller/config';
import {
  AdminApiError,
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';
import { REVIEW_MAX_LENGTH } from '@/lib/reseller/review-text';
import {
  deleteMyReview,
  getMyReviewState,
  listReviewPrompts,
  resellerIdForHandle,
  saveMyReview,
} from '@/lib/reseller/reviews';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z
  .object({
    handle: z.string().min(1).max(20),
    rating: z.number().int().min(1).max(5),
    body: z.string().max(REVIEW_MAX_LENGTH).nullable().optional(),
  })
  .strict();

/** Reviews must be on and the account usable (a session can outlive a deletion), as for redeem. */
async function assertMayUseReviews(userId: string): Promise<void> {
  if (!(await isResellerReviewsEnabled())) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Not found');
  }
  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { isActive: true, deletedAt: true },
  });
  if (!account || account.isActive !== true || account.deletedAt !== null) {
    throw new AdminApiError(
      403,
      'ACCOUNT_INACTIVE',
      'This account is inactive'
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) {
      return portalJson({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }
    await assertMayUseReviews(userId);
    const handle = request.nextUrl.searchParams.get('handle');
    if (handle === null) {
      return portalJson({ prompts: await listReviewPrompts(userId) });
    }
    return portalJson(
      await getMyReviewState(userId, await resellerIdForHandle(handle))
    );
  } catch (error) {
    return handlePortalError(error, 'GET /api/reseller/reviews/mine');
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) {
      return portalJson({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }
    await assertMayUseReviews(userId);
    await enforcePortalRateLimit(userId, PORTAL_BUDGETS.review);
    const input = await parseJsonBody(request, bodySchema);
    return portalJson(
      await saveMyReview({
        userId,
        resellerId: await resellerIdForHandle(input.handle),
        rating: input.rating,
        body: input.body ?? null,
      })
    );
  } catch (error) {
    return handlePortalError(error, 'PUT /api/reseller/reviews/mine');
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) {
      return portalJson({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }
    await assertMayUseReviews(userId);
    await enforcePortalRateLimit(userId, PORTAL_BUDGETS.review);
    const handle = request.nextUrl.searchParams.get('handle') ?? '';
    await deleteMyReview(userId, await resellerIdForHandle(handle));
    return portalJson({ ok: true });
  } catch (error) {
    return handlePortalError(error, 'DELETE /api/reseller/reviews/mine');
  }
}
