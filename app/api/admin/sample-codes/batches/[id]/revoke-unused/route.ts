/**
 * POST /api/admin/sample-codes/batches/[id]/revoke-unused
 *
 * Revokes every unused, unexpired code of a batch, with a written reason.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, clientIp, parseJsonBody } from '@/lib/reseller/admin-api';
import { revokeUnusedInBatch } from '@/lib/sample-code/admin-ops';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';
import { revokeSampleSchema } from '@/lib/sample-code/schemas';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const { reason } = await parseJsonBody(request, revokeSampleSchema);
    return adminJson(
      await revokeUnusedInBatch(id, reason, session.user.id, clientIp(request))
    );
  } catch (error) {
    return handleSampleCodeError(
      error,
      'POST /api/admin/sample-codes/batches/[id]/revoke-unused'
    );
  }
}
