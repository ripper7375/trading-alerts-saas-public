/**
 * POST /api/admin/resellers/applications/[id]/verify-phone  (Milestone 6c)
 *
 * Records how the applicant proved control of the number (the DT-KYC code from their chat app, a
 * call, or the phone bill) and recomputes the score. Audit: `APPLICATION_PHONE_VERIFIED`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { verifyApplicationPhone } from '@/lib/reseller/application-admin-ops';
import { verifyPhoneSchema } from '@/lib/reseller/application-schemas';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const body = await parseJsonBody(request, verifyPhoneSchema);
    const result = await verifyApplicationPhone({
      id,
      body,
      adminId: session.user.id,
      ipAddress: clientIp(request),
    });
    return adminJson({ application: result });
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/applications/[id]/verify-phone'
    );
  }
}
