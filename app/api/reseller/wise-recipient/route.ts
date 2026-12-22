/**
 * GET / POST /api/reseller/wise-recipient  (View Bonus v2 M4)
 *
 * GET: the signed-in reseller's own Wise payout destination (masked: last 4 digits only), 204 when
 * none. POST: add or replace it. money-service refuses a POST without the fresh step-up token of
 * `/api/reseller/payout-step-up` (password, plus TOTP when 2FA is on) and starts the 72-hour payout
 * hold. 404 while `RESELLER_WISE_PAYOUT_ENABLED` is off.
 */

import { NextRequest, NextResponse } from 'next/server';

import { syncAccountLocaleFromRequest } from '@/lib/email/recipient-locale';
import { requireReseller } from '@/lib/reseller/guard';
import {
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';
import { portalWiseRecipientSchema } from '@/lib/reseller/portal-schemas';
import {
  readFromMoneyService,
  requireResellerWisePayout,
  writeToMoneyService,
} from '@/lib/reseller/wise-payout';

export async function GET() {
  try {
    await requireReseller();
    requireResellerWisePayout();
    const data = await readFromMoneyService<{ targetCurrency?: string }>(
      '/v1/reseller/wise-recipient'
    );
    if (!data?.targetCurrency) return new NextResponse(null, { status: 204 });
    return portalJson(data);
  } catch (error) {
    return handlePortalError(error, 'GET /api/reseller/wise-recipient');
  }
}

export async function POST(request: NextRequest) {
  try {
    const { session } = await requireReseller();
    requireResellerWisePayout();
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.wiseRecipient);
    const input = await parseJsonBody(request, portalWiseRecipientSchema);
    // the payout-details notice is written in the language the reseller is using now
    await syncAccountLocaleFromRequest(session.user.id, request);
    const data = await writeToMoneyService<unknown>(
      request,
      '/v1/reseller/wise-recipient',
      input
    );
    return portalJson(data, 201);
  } catch (error) {
    return handlePortalError(error, 'POST /api/reseller/wise-recipient');
  }
}
