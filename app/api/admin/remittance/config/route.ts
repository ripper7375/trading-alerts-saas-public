/**
 * GET   /api/admin/remittance/config   settings and countries
 * PATCH /api/admin/remittance/config   (Step-Up: `X-Payout-Step-Up`, audience `money-service:remittance-admin`)
 *
 * Forwarded to money-service, which trims and checks each value with the strict setting parser,
 * keeps the history, and refuses to enable the program while a required setting is unset.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    return await forwardToRemittance(request, '/admin/config', 'GET');
  } catch (error) {
    return remittanceError(error, 'GET /api/admin/remittance/config');
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await requireAdmin();
    return await forwardToRemittance(request, '/admin/config', 'PATCH');
  } catch (error) {
    return remittanceError(error, 'PATCH /api/admin/remittance/config');
  }
}
