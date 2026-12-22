/**
 * GET /api/admin/resellers/payout-batches/preview  (View Bonus v2 M4)
 *
 * Who the next monthly batch would pay or hold, computed now without writing anything.
 */

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, handleAdminError } from '@/lib/reseller/admin-api';
import {
  readFromMoneyService,
  requireResellerWisePayout,
} from '@/lib/reseller/wise-payout';

export async function GET() {
  try {
    await requireAdmin();
    requireResellerWisePayout();
    return adminJson(
      await readFromMoneyService<unknown>('/v1/reseller/payout-batches/preview')
    );
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/payout-batches/preview'
    );
  }
}
