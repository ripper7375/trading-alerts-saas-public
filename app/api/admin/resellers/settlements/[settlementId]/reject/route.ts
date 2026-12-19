/**
 * POST /api/admin/resellers/settlements/[settlementId]/reject
 *
 * Marks an open settlement REJECTED and releases its codes (`settlementId = null`), so the same
 * slip hash / transaction reference can be resubmitted once corrected (the unique indexes ignore
 * REJECTED rows). Moves no money, so it needs no Step-Up.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { rejectSettlementSchema } from '@/lib/reseller/admin-schemas';
import { rejectSettlement } from '@/lib/reseller/settlement-ops';

interface RouteContext {
  params: Promise<{ settlementId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { settlementId } = await params;
    const input = await parseJsonBody(request, rejectSettlementSchema);
    return adminJson(
      await rejectSettlement(
        settlementId,
        input.reason,
        session.user.id,
        clientIp(request)
      )
    );
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/settlements/[settlementId]/reject'
    );
  }
}
