/**
 * POST /api/admin/resellers/problem-cases/[caseId]/debt-waived
 *
 * The admin cancels a debt recorded by mistake. The amount stays in the audit log.
 *
 * @module app/api/admin/resellers/problem-cases/[caseId]/debt-waived/route
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
} from '@/lib/reseller/admin-api';
import { waiveDebt } from '@/lib/reseller/case-admin-ops';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ caseId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { caseId } = await params;
    await waiveDebt(caseId, session.user.id, clientIp(request));
    return adminJson({ ok: true });
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/problem-cases/[caseId]/debt-waived'
    );
  }
}
