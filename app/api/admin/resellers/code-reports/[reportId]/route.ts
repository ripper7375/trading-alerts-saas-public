/**
 * PATCH /api/admin/resellers/code-reports/[reportId]  `{ decision: 'UPHELD' | 'DISMISSED' }`
 *
 * Records the admin's decision. An upheld report takes back the reseller's raised ceiling.
 *
 * @module app/api/admin/resellers/code-reports/[reportId]/route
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
import { decideCodeReport } from '@/lib/reseller/code-reports';

export const dynamic = 'force-dynamic';

const bodySchema = z
  .object({ decision: z.enum(['UPHELD', 'DISMISSED']) })
  .strict();

interface RouteContext {
  params: Promise<{ reportId: string }>;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { reportId } = await params;
    const { decision } = await parseJsonBody(request, bodySchema);
    await decideCodeReport(
      reportId,
      decision,
      session.user.id,
      clientIp(request)
    );
    return adminJson({ ok: true });
  } catch (error) {
    return handleAdminError(
      error,
      'PATCH /api/admin/resellers/code-reports/[reportId]'
    );
  }
}
