/**
 * POST /api/admin/resellers/applications/[id]/decide  (Milestone 6c)
 *
 * APPROVE re-checks every hard gate (409 `PHONE_NOT_VERIFIED` / `HARD_GATES_FAILED`); REJECT
 * needs a `rejectionReason`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { decideApplication } from '@/lib/reseller/application-admin-ops';
import { decideApplicationSchema } from '@/lib/reseller/application-schemas';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const body = await parseJsonBody(request, decideApplicationSchema);
    const result = await decideApplication({
      id,
      body,
      adminId: session.user.id,
      ipAddress: clientIp(request),
    });
    return adminJson({ application: result });
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/applications/[id]/decide'
    );
  }
}
