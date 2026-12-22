/**
 * POST /api/admin/resellers/bonus-claims/batch-decide   (Step-Up: `X-Payout-Step-Up`,
 * `Idempotency-Key` required)
 *
 * View Bonus v2 M2: approve up to 50 GREEN recording claims with one Step-Up token. APPROVE only.
 * The body is validated here; rows whose AI review is not GREEN, or no longer holds the figures the
 * admin saw, are answered in `skipped` and not sent on. The rest is forwarded to money-service,
 * which re-validates and owns every decision (its own drift check, one transaction per claim).
 * There is no local fallback. A 504 means "unknown": reload the queue before trying again.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  AdminApiError,
  adminJson,
  forwardPrivileged,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { bonusBatchDecisionSchema } from '@/lib/reseller/admin-schemas';
import { checkBatchAgainstReviews } from '@/lib/reseller/bonus-queue-ops';

interface ForwardedBatch {
  approved: unknown[];
  skipped: Array<{ claimId: string; code: string }>;
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    if (!request.headers.get('Idempotency-Key')) {
      throw new AdminApiError(
        400,
        'IDEMPOTENCY_KEY_REQUIRED',
        'Send an Idempotency-Key with a batch approval'
      );
    }
    const input = await parseJsonBody(request, bonusBatchDecisionSchema);
    const { forward, skipped } = await checkBatchAgainstReviews(input.claims);
    if (forward.length === 0) return adminJson({ approved: [], skipped });
    return await forwardPrivileged(
      request,
      '/v1/reseller/bonus-claims/batch-decide',
      { action: input.action, claims: forward },
      (data) => {
        const answer = data as ForwardedBatch;
        return {
          approved: answer.approved,
          skipped: [...skipped, ...answer.skipped],
        };
      }
    );
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/bonus-claims/batch-decide'
    );
  }
}
