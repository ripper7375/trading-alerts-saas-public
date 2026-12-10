/** GET /api/admin/transfers?status=  Admin only (WP-B3). */

import { NextRequest, NextResponse } from 'next/server';

import {
  listTransfers,
  TRANSFER_STATUSES,
  type TransferStatus,
} from '@/lib/transfer/admin';
import { asAdmin, reply } from '@/lib/transfer/admin-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  return asAdmin(async () => {
    const wanted = request.nextUrl.searchParams.get('status');
    const status = (TRANSFER_STATUSES as readonly string[]).includes(
      wanted ?? ''
    )
      ? (wanted as TransferStatus)
      : undefined;
    return reply({ transfers: await listTransfers(status) });
  });
}
