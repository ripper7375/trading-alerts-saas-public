/**
 * GET /api/admin/resellers/problem-cases/[caseId]/slip
 *
 * A 60-second link to the buyer's payment slip. Who looked is recorded.
 *
 * @module app/api/admin/resellers/problem-cases/[caseId]/slip/route
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
} from '@/lib/reseller/admin-api';
import { slipUrlForCase } from '@/lib/reseller/case-admin-ops';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ caseId: string }>;
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { caseId } = await params;
    const url = await slipUrlForCase(
      caseId,
      session.user.id,
      clientIp(request)
    );
    return adminJson({ url });
  } catch (error) {
    return handleAdminError(
      error,
      'GET /api/admin/resellers/problem-cases/[caseId]/slip'
    );
  }
}
