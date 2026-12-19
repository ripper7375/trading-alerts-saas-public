/**
 * POST /api/admin/resellers/[id]/contracts/[contractId]/serve-notice  (Clause 9.3)
 *
 * Serves the 7-day convenience termination notice: `terminationNoticeAt = now`,
 * `terminationEffectiveAt = now + 7 days`, `terminatingParty`. The contract stays ACTIVE until
 * the `expire-reseller-contracts` cron finalizes it. A contract of another reseller is a 404.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { serveNoticeSchema } from '@/lib/reseller/admin-schemas';
import { serveTerminationNotice } from '@/lib/reseller/contract-ops';

interface RouteContext {
  params: Promise<{ id: string; contractId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id, contractId } = await params;
    const input = await parseJsonBody(request, serveNoticeSchema);
    const contract = await serveTerminationNotice(
      id,
      contractId,
      input.terminatingParty,
      session.user.id,
      clientIp(request)
    );
    return adminJson({ contract });
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/[id]/contracts/[contractId]/serve-notice'
    );
  }
}
