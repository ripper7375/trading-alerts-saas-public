/** GET /api/admin/transfers/export  CSV for the accountant. Admin only (WP-B3). */

import { NextRequest, NextResponse } from 'next/server';

import { exportTransfersCsv } from '@/lib/transfer/admin';
import { asAdmin } from '@/lib/transfer/admin-route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest): Promise<NextResponse> {
  return asAdmin(async () => {
    const day = new Date().toISOString().slice(0, 10);
    return new NextResponse(await exportTransfersCsv(), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="transfers-${day}.csv"`,
      },
    });
  });
}
