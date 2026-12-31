/**
 * POST /api/admin/resellers/problem-cases/[caseId]/debt-settled
 *
 * The admin records that the reseller has paid this debt. A record only: no money moves here.
 *
 * @module app/api/admin/resellers/problem-cases/[caseId]/debt-settled/route
 */

import { NextRequest } from 'next/server';

import { requireAdmin } from '@/lib/auth/session';
import {
  adminJson,
  clientIp,
  handleAdminError,
} from '@/lib/reseller/admin-api';
import { markDebtSettled } from '@/lib/reseller/case-admin-ops';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ caseId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await requireAdmin();
    const { caseId } = await params;
    await markDebtSettled(caseId, session.user.id, clientIp(request));
    return adminJson({ ok: true });
  } catch (error) {
    return handleAdminError(
      error,
      'POST /api/admin/resellers/problem-cases/[caseId]/debt-settled'
    );
  }
}
