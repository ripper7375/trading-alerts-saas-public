/**
 * POST /api/admin/transfers/{id}/refund  Admin only (WP-B3). Records that the
 * money was returned by hand and takes back what the order bought.
 */

import { NextRequest, NextResponse } from 'next/server';

import { asAdmin, REFUSAL_STATUS, reply } from '@/lib/transfer/admin-route';
import { refundTransfer } from '@/lib/transfer/review';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  return asAdmin(async (adminId) => {
    const result = await refundTransfer({
      orderId: (await params).id,
      adminId,
    });
    return result.ok
      ? reply({ accessEnded: result.accessEnded })
      : reply({ code: result.reason }, REFUSAL_STATUS[result.reason] ?? 400);
  });
}
