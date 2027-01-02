/**
 * POST /api/admin/remittance/treasury/import   (Step-Up: `X-Payout-Step-Up`, audience `money-service:remittance-admin`)
 *
 * Body `{ rows: [...] }` (up to 200 a request). money-service drops repeats and sets each match status.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    return await forwardToRemittance(request, '/admin/treasury/import', 'POST');
  } catch (error) {
    return remittanceError(error, 'POST /api/admin/remittance/treasury/import');
  }
}
