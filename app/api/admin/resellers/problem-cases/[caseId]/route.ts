/**
 * PATCH /api/admin/resellers/problem-cases/[caseId]
 *   `{ decision: 'GRANT' | 'REJECT', reason, resellerLiable, cancelOtherCodes }`
 *
 * The decision on an appeal. GRANT issues a DavinTrade code to the buyer; `resellerLiable` records
 * the wholesale price as the reseller's debt and `cancelOtherCodes` also cancels the buyer's other
 * locked codes of that reseller. REJECT needs a reason, which the buyer is shown.
 *
 * @module app/api/admin/resellers/problem-cases/[caseId]/route
 */

import { NextRequest } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import { decideAppeal } from '@/lib/reseller/case-admin-ops';

export const dynamic = 'force-dynamic';

const bodySchema = z
  .object({
    decision: z.enum(['GRANT', 'REJECT']),
    reason: z.string().trim().max(500),
    resellerLiable: z.boolean(),
    cancelOtherCodes: z.boolean(),
  })
  .strict();

interface RouteContext {
  params: Promise<{ caseId: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { caseId } = await params;
    const body = await parseJsonBody(request, bodySchema);
    const result = await decideAppeal({
      caseId,
      adminId: session.user.id,
      ipAddress: clientIp(request),
      ...body,
    });
    return adminJson({ ok: true, ...result });
  } catch (error) {
    return handleAdminError(
      error,
      'PATCH /api/admin/resellers/problem-cases/[caseId]'
    );
  }
}
