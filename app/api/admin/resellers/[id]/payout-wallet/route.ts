/**
 * POST /api/admin/resellers/[id]/payout-wallet   (Step-Up: `X-Payout-Step-Up`)
 *
 * Changes (or, with `''`, clears) the TRC-20 wallet the View Bonus is paid to. A swapped wallet
 * redirects real USDT, so this is a Step-Up route (design H-09): `requireAdmin()`, the body is
 * validated here (shape and Base58Check checksum), then the VALIDATED body is FORWARDED to
 * money-service, which checks the fresh `X-Payout-Step-Up` token (one token, one call), checks the
 * checksum again, writes the wallet and the `PAYOUT_WALLET_UPDATED` audit row in one transaction.
 * There is NO local fallback: this monolith never writes `payoutWalletTrc20` after onboarding, and a
 * money-service outage or a missing token changes nothing.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  forwardPrivileged,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { payoutWalletUpdateSchema } from '@/lib/reseller/admin-schemas';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id } = await params;
    const input = await parseJsonBody(request, payoutWalletUpdateSchema);
    return await forwardPrivileged(
      request,
      `/v1/reseller/resellers/${encodeURIComponent(id)}/payout-wallet`,
      input
    );
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/[id]/payout-wallet'
    );
  }
}
