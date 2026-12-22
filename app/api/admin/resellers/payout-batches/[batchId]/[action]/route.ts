/**
 * POST /api/admin/resellers/payout-batches/[batchId]/{prepare | complete | mark-funded | cancel}
 * (View Bonus v2 M4, Step-Up: `X-Payout-Step-Up`)
 *
 * One lifecycle step of a monthly batch. money-service owns every rule (Step-Up, pause switch,
 * batch state, claim release); there is no local fallback. A 504 means "unknown": reload the batch
 * before trying again (each step is safe to repeat).
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  AdminApiError,
  forwardPrivileged,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { payoutBatchFundedSchema } from '@/lib/reseller/admin-schemas';
import { requireResellerWisePayout } from '@/lib/reseller/wise-payout';

const ACTIONS = ['prepare', 'complete', 'mark-funded', 'cancel'];

interface RouteContext {
  params: Promise<{ batchId: string; action: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    requireResellerWisePayout();
    const { batchId, action } = await params;
    if (!ACTIONS.includes(action)) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Not found');
    }
    const body =
      action === 'mark-funded'
        ? await parseJsonBody(request, payoutBatchFundedSchema)
        : undefined;
    return await forwardPrivileged(
      request,
      `/v1/reseller/payout-batches/${encodeURIComponent(batchId)}/${action}`,
      body
    );
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/payout-batches/[batchId]/[action]'
    );
  }
}
