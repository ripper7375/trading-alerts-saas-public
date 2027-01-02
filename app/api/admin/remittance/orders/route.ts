/**
 * GET /api/admin/remittance/orders?view=attention|open|all
 *
 * `attention` (the default): disputed orders (late proofs among them), orders past the
 * confirmation deadline and high-risk proofs an agent may not confirm.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { forwardToRemittance, remittanceError } from '@/lib/remittance/proxy';

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const view = request.nextUrl.searchParams.get('view');
    const query = view ? `?view=${encodeURIComponent(view)}` : '';
    return await forwardToRemittance(request, `/admin/orders${query}`, 'GET');
  } catch (error) {
    return remittanceError(error, 'GET /api/admin/remittance/orders');
  }
}
