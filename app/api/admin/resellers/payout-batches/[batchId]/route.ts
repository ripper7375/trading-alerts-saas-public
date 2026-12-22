/**
 * GET /api/admin/resellers/payout-batches/[batchId]  (View Bonus v2 M4)
 *
 * One batch with its items, transfers and Wise pay-in details.
 */

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, handleAdminError } from '@/lib/reseller/admin-api';
import {
  readFromMoneyService,
  requireResellerWisePayout,
} from '@/lib/reseller/wise-payout';

interface RouteContext {
  params: Promise<{ batchId: string }>;
}

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    await requireAdmin();
    requireResellerWisePayout();
    const { batchId } = await params;
    return adminJson(
      await readFromMoneyService<unknown>(
        `/v1/reseller/payout-batches/${encodeURIComponent(batchId)}`
      )
    );
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/payout-batches/[batchId]'
    );
  }
}
