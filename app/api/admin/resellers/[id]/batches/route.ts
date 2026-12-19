/**
 * POST /api/admin/resellers/[id]/batches
 *
 * Issues 5..10 PENDING_PAYMENT codes under an ACTIVE, unexpired contract, within the contract's
 * `maxUnpaidCodes`, atomically advancing `ResellerProfile.nextCodeSequence` (lib/reseller/
 * inventory-ops.ts). Codes start inactive; only a CONFIRMED settlement unlocks them.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { issueBatchSchema } from '@/lib/reseller/admin-schemas';
import { issueBatch } from '@/lib/reseller/inventory-ops';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const input = await parseJsonBody(request, issueBatchSchema);
    const result = await issueBatch(
      id,
      input,
      session.user.id,
      clientIp(request)
    );
    return adminJson(result, 201);
  } catch (error) {
    return handleAdminError(error, 'POST /api/admin/resellers/[id]/batches');
  }
}
