/**
 * GET  /api/admin/remittance/agents   the agents and their wallets
 * POST /api/admin/remittance/agents   onboard one (Step-Up: `X-Payout-Step-Up`, audience `money-service:remittance-admin`)
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    return await forwardToRemittance(request, '/admin/agents', 'GET');
  } catch (error) {
    return remittanceError(error, 'GET /api/admin/remittance/agents');
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    return await forwardToRemittance(request, '/admin/agents', 'POST');
  } catch (error) {
    return remittanceError(error, 'POST /api/admin/remittance/agents');
  }
}
