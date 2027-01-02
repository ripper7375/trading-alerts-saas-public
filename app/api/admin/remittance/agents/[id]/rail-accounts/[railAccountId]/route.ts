/**
 * POST /api/admin/remittance/agents/[id]/rail-accounts/[railAccountId]   (Step-Up: `X-Payout-Step-Up`, audience `money-service:remittance-admin`)
 *
 * Body `action`: verify (the micro-test passed), freeze, retire, or reveal the account number.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

interface RouteContext {
  params: Promise<{ id: string; railAccountId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id, railAccountId } = await params;
    return await forwardToRemittance(
      request,
      `/admin/agents/${encodeURIComponent(id)}/rail-accounts/${encodeURIComponent(railAccountId)}`,
      'POST'
    );
  } catch (error) {
    return remittanceError(
      error,
      'POST /api/admin/remittance/agents/[id]/rail-accounts/[railAccountId]'
    );
  }
}
