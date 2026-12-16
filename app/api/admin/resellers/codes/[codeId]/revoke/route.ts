/**
 * POST /api/admin/resellers/codes/[codeId]/revoke
 *
 * Revokes an unpaid PENDING_PAYMENT code, or a paid ACTIVE code only with a verified defect /
 * fraud basis and a written reason. A redeemed code is never revoked here.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { revokeCodeSchema } from '@/lib/reseller/admin-schemas';
import { revokeCode } from '@/lib/reseller/inventory-ops';

interface RouteContext {
  params: Promise<{ codeId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { codeId } = await params;
    const input = await parseJsonBody(request, revokeCodeSchema);
    return adminJson(
      await revokeCode(codeId, input, session.user.id, clientIp(request))
    );
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/codes/[codeId]/revoke'
    );
  }
}
