/**
 * GET /api/admin/remittance/agents/[id]   one agent: wallet, drift, rail accounts, reviews
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    await requireAdmin();
    const { id } = await params;
    return await forwardToRemittance(
      request,
      `/admin/agents/${encodeURIComponent(id)}`,
      'GET'
    );
  } catch (error) {
    return remittanceError(error, 'GET /api/admin/remittance/agents/[id]');
  }
}
