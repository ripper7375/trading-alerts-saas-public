/**
 * PATCH /api/admin/resellers/applications/[id]/checklist  (Milestone 6c)
 *
 * The admin lines of the rubric. Score, tier and gates are recomputed here; figures sent by the
 * client are dropped. Audit: `APPLICATION_CHECKLIST_UPDATED`.
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { updateApplicationChecklist } from '@/lib/reseller/application-admin-ops';
import { updateChecklistSchema } from '@/lib/reseller/application-schemas';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAdmin();
    const { id } = await params;
    const body = await parseJsonBody(request, updateChecklistSchema);
    const result = await updateApplicationChecklist({
      id,
      body,
      adminId: session.user.id,
      ipAddress: clientIp(request),
    });
    return adminJson({ application: result });
  } catch (error) {
    return handleAdminError(
      error,
      'PATCH /api/admin/resellers/applications/[id]/checklist'
    );
  }
}
