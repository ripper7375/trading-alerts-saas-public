/** POST /api/admin/transfers/{id}/reject  { reason }  Admin only (WP-B3). */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { asAdmin, REFUSAL_STATUS, reply } from '@/lib/transfer/admin-route';
import { rejectTransfer } from '@/lib/transfer/review';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({ reason: z.string().min(1).max(500) });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  return asAdmin(async (adminId) => {
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({ code: 'INVALID_INPUT' }, 400);
    const result = await rejectTransfer({
      orderId: (await params).id,
      adminId,
      reason: parsed.data.reason,
    });
    return result.ok
      ? reply({ ok: true })
      : reply({ code: result.reason }, REFUSAL_STATUS[result.reason] ?? 400);
  });
}
