/**
 * POST /api/admin/remittance/agents/[id]/credit-review   (Step-Up: `X-Payout-Step-Up`, audience `money-service:remittance-admin`)
 *
 * Forwarded to money-service, which records a credit review (append-only) and sets the tier.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id } = await params;
    return await forwardToRemittance(
      request,
      `/admin/agents/${encodeURIComponent(id)}/credit-review`,
      'POST'
    );
  } catch (error) {
    return remittanceError(
      error,
      'POST /api/admin/remittance/agents/[id]/credit-review'
    );
  }
}
