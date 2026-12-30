/**
 * POST /api/admin/fraud-alerts/[id]/restore-sample
 *
 * Gives back a sample that was ended here, while its period still runs, with a written reason.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, clientIp, parseJsonBody } from '@/lib/reseller/admin-api';
import { restoreMemberSample } from '@/lib/sample-code/cluster-actions';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';
import { sampleMemberActionSchema } from '@/lib/sample-code/schemas';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const { userId, reason } = await parseJsonBody(
      request,
      sampleMemberActionSchema
    );
    await restoreMemberSample({
      alertId: id,
      userId,
      reason,
      adminId: session.user.id,
      ipAddress: clientIp(request),
    });
    return adminJson({ success: true });
  } catch (error) {
    return handleSampleCodeError(
      error,
      'POST /api/admin/fraud-alerts/[id]/restore-sample'
    );
  }
}
