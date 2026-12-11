/** GET /api/admin/transfers/{id}/slip  Redirects to a short-lived slip URL. Admin only. */

import { NextRequest, NextResponse } from 'next/server';

import { slipUrlOf } from '@/lib/transfer/admin';
import { asAdmin, reply } from '@/lib/transfer/admin-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  return asAdmin(async () => {
    const url = await slipUrlOf((await params).id);
    return url ? NextResponse.redirect(url) : reply({ error: 'No slip' }, 404);
  });
}
