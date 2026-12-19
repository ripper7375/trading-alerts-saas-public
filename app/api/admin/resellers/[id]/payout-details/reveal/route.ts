/**
 * POST /api/admin/resellers/[id]/payout-details/reveal
 *
 * Step-Up route (design H-09): `requireAdmin()`, then FORWARD to money-service, which checks the
 * fresh `X-Payout-Step-Up` token (one token, one call), decrypts the payout details, writes the
 * `PAYOUT_DETAILS_REVEALED` audit row and answers. There is NO local fallback: this monolith never
 * decrypts a payout for the reveal, and a money-service outage reveals nothing.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardPrivileged, handleAdminError } from '@/lib/reseller/admin-api';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id } = await params;
    return await forwardPrivileged(
      request,
      `/v1/reseller/resellers/${encodeURIComponent(id)}/payout-details/reveal`,
      undefined
    );
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/[id]/payout-details/reveal'
    );
  }
}
