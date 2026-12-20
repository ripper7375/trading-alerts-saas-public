/**
 * POST /api/admin/resellers/applications/[id]/onboard  (Milestone 6c)
 *
 * Creates the PENDING_ONBOARDING reseller profile of an APPROVED application (same writer and
 * validation as manual onboarding) and copies the registered TRC-20 wallet.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { onboardFromApplication } from '@/lib/reseller/application-admin-ops';
import { onboardApplicationSchema } from '@/lib/reseller/application-schemas';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const body = await parseJsonBody(request, onboardApplicationSchema);
    const result = await onboardFromApplication({
      id,
      body,
      adminId: session.user.id,
      ipAddress: clientIp(request),
    });
    return adminJson(result, 201);
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/applications/[id]/onboard'
    );
  }
}
