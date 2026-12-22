/**
 * POST /api/reseller/wise-recipient/requirements/refresh  (View Bonus v2 M4)
 *
 * Some bank fields change which other fields Wise asks for. 404 while the feature is off.
 */

import { NextRequest } from 'next/server';

import { requireReseller } from '@/lib/reseller/guard';
import {
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';
import { portalWiseRefreshSchema } from '@/lib/reseller/portal-schemas';
import {
  requireResellerWisePayout,
  writeToMoneyService,
} from '@/lib/reseller/wise-payout';

export async function POST(request: NextRequest) {
  try {
    const { session } = await requireReseller();
    requireResellerWisePayout();
    await enforcePortalRateLimit(
      session.user.id,
      PORTAL_BUDGETS.wiseRequirements
    );
    const input = await parseJsonBody(request, portalWiseRefreshSchema);
    return portalJson(
      await writeToMoneyService<unknown>(
        request,
        '/v1/reseller/wise-recipient/requirements/refresh',
        input
      )
    );
  } catch (error) {
    return handlePortalError(
      error,
      'POST /api/reseller/wise-recipient/requirements/refresh'
    );
  }
}
