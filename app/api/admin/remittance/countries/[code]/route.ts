/**
 * PATCH /api/admin/remittance/countries/[code]   (Step-Up: `X-Payout-Step-Up`, audience `money-service:remittance-admin`)
 *
 * Creates the country and its queue, or changes the given fields. Forwarded to money-service.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

interface RouteContext {
  params: Promise<{ code: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { code } = await params;
    return await forwardToRemittance(
      request,
      `/admin/countries/${encodeURIComponent(code)}`,
      'PATCH'
    );
  } catch (error) {
    return remittanceError(
      error,
      'PATCH /api/admin/remittance/countries/[code]'
    );
  }
}
