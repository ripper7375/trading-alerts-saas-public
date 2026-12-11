/**
 * POST /api/admin/transfers/{id}/approve
 * { bankReference, amountReceivedThb, transferredAt }  Admin only (WP-B3).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { asAdmin, REFUSAL_STATUS, reply } from '@/lib/transfer/admin-route';
import { approveTransfer } from '@/lib/transfer/review';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Body = z.object({
  bankReference: z.string().min(1).max(100),
  amountReceivedThb: z.number().int().positive(),
  transferredAt: z.string().datetime({ offset: true }),
});

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  return asAdmin(async (adminId) => {
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return reply({ code: 'INVALID_INPUT' }, 400);

    const result = await approveTransfer({
      orderId: (await params).id,
      adminId,
      bankReference: parsed.data.bankReference,
      amountReceivedThb: parsed.data.amountReceivedThb,
      transferredAt: new Date(parsed.data.transferredAt),
    });
    if (!result.ok) {
      return reply(
        { code: result.reason },
        REFUSAL_STATUS[result.reason] ?? 400
      );
    }
    return reply({
      periodEndsAt: result.periodEndsAt.toISOString(),
      bonusMonths: result.bonusMonths,
      differenceThb: result.differenceThb,
    });
  });
}
