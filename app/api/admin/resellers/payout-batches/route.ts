/**
 * GET /api/admin/resellers/payout-batches  (View Bonus v2 M4)
 *
 * The monthly Wise payout batches, newest first, from money-service. 404 while the feature is off.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  handleAdminError,
  parsePaging,
} from '@/lib/reseller/admin-api';
import {
  readFromMoneyService,
  requireResellerWisePayout,
} from '@/lib/reseller/wise-payout';

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    requireResellerWisePayout();
    const { page, pageSize } = parsePaging(request.nextUrl);
    return adminJson(
      await readFromMoneyService<unknown>(
        `/v1/reseller/payout-batches?page=${page}&pageSize=${pageSize}`
      )
    );
  } catch (error) {
    return handleAdminError(error, 'GET /api/admin/resellers/payout-batches');
  }
}
