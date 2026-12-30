/**
 * POST /api/admin/fraud-alerts/[id]/end-sample
 *
 * Ends one account's free sample from a cluster finding, with a written reason.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import { adminJson, clientIp, parseJsonBody } from '@/lib/reseller/admin-api';
import { endMemberSample } from '@/lib/sample-code/cluster-actions';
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
    await endMemberSample({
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
      'POST /api/admin/fraud-alerts/[id]/end-sample'
    );
  }
}
