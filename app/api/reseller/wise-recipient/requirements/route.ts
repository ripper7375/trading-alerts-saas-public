/**
 * GET /api/reseller/wise-recipient/requirements?targetCurrency=THB  (View Bonus v2 M4)
 *
 * The bank fields Wise asks for, forwarded from money-service. 404 while the feature is off.
 */

import { NextRequest } from 'next/server';

import { requireReseller } from '@/lib/reseller/guard';
import {
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  portalJson,
} from '@/lib/reseller/portal-api';
import { portalWiseRequirementsSchema } from '@/lib/reseller/portal-schemas';
import {
  readFromMoneyService,
  requireResellerWisePayout,
} from '@/lib/reseller/wise-payout';

export async function GET(request: NextRequest) {
  try {
    const { session } = await requireReseller();
    requireResellerWisePayout();
    await enforcePortalRateLimit(
      session.user.id,
      PORTAL_BUDGETS.wiseRequirements
    );
    const { targetCurrency } = portalWiseRequirementsSchema.parse({
      targetCurrency: request.nextUrl.searchParams.get('targetCurrency'),
    });
    return portalJson(
      await readFromMoneyService<unknown>(
        `/v1/reseller/wise-recipient/requirements?targetCurrency=${encodeURIComponent(targetCurrency)}`
      )
    );
  } catch (error) {
    return handlePortalError(
      error,
      'GET /api/reseller/wise-recipient/requirements'
    );
  }
}
