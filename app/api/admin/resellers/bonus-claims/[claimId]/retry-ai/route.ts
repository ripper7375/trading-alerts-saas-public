/**
 * POST /api/admin/resellers/bonus-claims/[claimId]/retry-ai
 *
 * "Retry AI Pre-Screen" (View Bonus v2 M2): puts the claim's review back to QUEUED with a fresh
 * attempt count, writes an audit row, and runs the job after the answer. It decides nothing and
 * needs no Step-Up.
 */

import { after, NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
} from '@/lib/reseller/admin-api';
import { processBonusAiReview } from '@/lib/reseller/ai-video-review';
import { retryBonusAiReview } from '@/lib/reseller/bonus-queue-ops';

export const runtime = 'nodejs';
/** `after()` runs inside this limit, and the review needs most of it. */
export const maxDuration = 300;

interface RouteContext {
  params: Promise<{ claimId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { claimId } = await params;
    const result = await retryBonusAiReview(
      claimId,
      session.user.id,
      clientIp(request)
    );
    after(() => processBonusAiReview(claimId));
    return adminJson(result, 202);
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/bonus-claims/[claimId]/retry-ai'
    );
  }
}
