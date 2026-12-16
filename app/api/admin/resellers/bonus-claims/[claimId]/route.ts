/**
 * PATCH /api/admin/resellers/bonus-claims/[claimId]   (Step-Up: `X-Payout-Step-Up`)
 *
 * One View Bonus decision: UNDER_REVIEW, APPROVE, PAY (records the Skrill / Wise payout reference
 * and date) or REJECT. The body is validated here and the VALIDATED body is forwarded to
 * money-service, which re-validates and owns the decision (integer-cent bonus, geo and bot gate,
 * W-8BEN gate, duplicate payout reference, audit row, one transaction). There is no local fallback.
 * money-service speaks POST: `forwardPrivileged` always dispatches POST.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  forwardPrivileged,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { bonusDecisionSchema } from '@/lib/reseller/admin-schemas';

interface RouteContext {
  params: Promise<{ claimId: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { claimId } = await params;
    const input = await parseJsonBody(request, bonusDecisionSchema);
    return await forwardPrivileged(
      request,
      `/v1/reseller/bonus-claims/${encodeURIComponent(claimId)}/decide`,
      input
    );
  } catch (error) {
    return handleAdminError(
      error,
      'PATCH /api/admin/resellers/bonus-claims/[claimId]'
    );
  }
}
