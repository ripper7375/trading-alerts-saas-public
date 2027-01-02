/**
 * POST /api/admin/remittance/withdrawals/[id]/[action]   (Step-Up: `X-Payout-Step-Up`, audience `money-service:remittance-admin`)
 *
 * approve, then mark-paid with the transfer reference; reject returns the float; reveal shows
 * where to send it (audited).
 * Forwarded to money-service. An unknown action is a 404 here and is never forwarded.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  forwardToRemittance,
  remittanceError,
  remittanceJson,
} from '@/lib/remittance/proxy';

const ACTIONS = new Set(['approve', 'mark-paid', 'reject', 'reveal']);

interface RouteContext {
  params: Promise<{ id: string; action: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id, action } = await params;
    if (!ACTIONS.has(action)) {
      return remittanceJson({ error: 'Not found', code: 'NOT_FOUND' }, 404);
    }
    return await forwardToRemittance(
      request,
      `/admin/withdrawals/${encodeURIComponent(id)}/${action}`,
      'POST'
    );
  } catch (error) {
    return remittanceError(
      error,
      'POST /api/admin/remittance/withdrawals/[id]/[action]'
    );
  }
}
