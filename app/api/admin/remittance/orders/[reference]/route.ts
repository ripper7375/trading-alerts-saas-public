/**
 * GET /api/admin/remittance/orders/[reference]   one order with its proof facts, disputes and history
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

interface RouteContext {
  params: Promise<{ reference: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { reference } = await params;
    return await forwardToRemittance(
      request,
      `/admin/orders/${encodeURIComponent(reference)}`,
      'GET'
    );
  } catch (error) {
    return remittanceError(
      error,
      'GET /api/admin/remittance/orders/[reference]'
    );
  }
}
