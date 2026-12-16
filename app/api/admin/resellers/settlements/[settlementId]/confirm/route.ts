/**
 * POST /api/admin/resellers/settlements/[settlementId]/confirm  (step 2 of the unlock)
 *
 * Step-Up route: `requireAdmin()`, zod-validate the body FIRST (`expectedUnitPriceUsd`,
 * `amountReceivedUsd`, `paidAt`, `receivedCurrency`), then FORWARD to money-service, which
 * re-verifies the contract, the price and the cash (`409 PRICE_CHANGED`, `422 UNDERPAID`) and
 * unlocks the bound codes atomically. No local fallback.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  forwardPrivileged,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { confirmSettlementSchema } from '@/lib/reseller/admin-schemas';

interface RouteContext {
  params: Promise<{ settlementId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { settlementId } = await params;
    const body = await parseJsonBody(request, confirmSettlementSchema);
    return await forwardPrivileged(
      request,
      `/v1/reseller/settlements/${encodeURIComponent(settlementId)}/confirm`,
      body
    );
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/settlements/[settlementId]/confirm'
    );
  }
}
