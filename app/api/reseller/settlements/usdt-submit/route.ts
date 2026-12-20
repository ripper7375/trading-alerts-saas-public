/**
 * POST /api/reseller/settlements/usdt-submit  (Milestone 6a)
 *
 * `{ codeIds, txid, sourceAddress?, remittedAt? }`: the reseller declares a USDT/TRC-20 transfer
 * for selected unpaid codes. `requireReseller()`, the central CSRF origin check (`proxy.ts`), a
 * per-user budget and a strict zod body. The amount is computed from the contract price, the TXID
 * can stand on one settlement only (409 DUPLICATE_PAYMENT_PROOF), and nothing is unlocked here: an
 * admin checks the transfer and confirms it with Step-Up. A sending wallet that differs from the
 * registered one is accepted and flagged (`SOURCE_WALLET_MISMATCH`) for that check.
 */

import { NextRequest } from 'next/server';

import { requireReseller } from '@/lib/reseller/guard';
import {
  PORTAL_BUDGETS,
  clientIp,
  enforcePortalRateLimit,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';
import { portalUsdtSubmitSchema } from '@/lib/reseller/portal-schemas';
import { submitUsdtSettlement } from '@/lib/reseller/settlement-ops';
import { SOURCE_WALLET_MISMATCH } from '@/lib/reseller/usdt';

export async function POST(request: NextRequest) {
  try {
    const { session, reseller } = await requireReseller();
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.usdtSubmit);
    const input = await parseJsonBody(request, portalUsdtSubmitSchema);
    const settlement = await submitUsdtSettlement({
      resellerId: reseller.id,
      actorId: session.user.id,
      codeIds: input.codeIds,
      txid: input.txid,
      ...(input.sourceAddress ? { sourceAddress: input.sourceAddress } : {}),
      ...(input.remittedAt ? { remittedAt: input.remittedAt } : {}),
      ipAddress: clientIp(request),
    });
    return portalJson(
      {
        settlementId: settlement.id,
        reference: settlement.reference,
        totalUsd: settlement.totalAmountUsd,
        cutoffBatchDate: settlement.cutoffBatchDate,
        warnings:
          settlement.needsReviewReason === SOURCE_WALLET_MISMATCH
            ? [SOURCE_WALLET_MISMATCH]
            : [],
      },
      201
    );
  } catch (error) {
    return handlePortalError(
      error,
      'POST /api/reseller/settlements/usdt-submit'
    );
  }
}
