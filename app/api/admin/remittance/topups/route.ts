/**
 * GET /api/admin/remittance/topups?status=   the newest 200
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const status = request.nextUrl.searchParams.get('status');
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return await forwardToRemittance(request, `/admin/topups${query}`, 'GET');
  } catch (error) {
    return remittanceError(error, 'GET /api/admin/remittance/topups');
  }
}
