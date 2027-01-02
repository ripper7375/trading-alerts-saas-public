/**
 * POST /api/admin/remittance/orders/[reference]/resolve
 * (Step-Up: `X-Payout-Step-Up`, audience `money-service:remittance-admin`; `Idempotency-Key`)
 *
 * Body `{ action: 'confirm' | 'reject', reason, fraud? }`. money-service decides and moves the
 * float; there is no local fallback.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

interface RouteContext {
  params: Promise<{ reference: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { reference } = await params;
    return await forwardToRemittance(
      request,
      `/admin/orders/${encodeURIComponent(reference)}/resolve`,
      'POST'
    );
  } catch (error) {
    return remittanceError(
      error,
      'POST /api/admin/remittance/orders/[reference]/resolve'
    );
  }
}
