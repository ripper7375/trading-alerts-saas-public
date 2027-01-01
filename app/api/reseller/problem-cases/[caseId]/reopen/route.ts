/**
 * POST /api/reseller/problem-cases/[caseId]/reopen
 *
 * "This was not the replacement": the buyer opens again a case a working code had closed.
 *
 * @module app/api/reseller/problem-cases/[caseId]/reopen/route
 */

import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import {
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  portalJson,
} from '@/lib/reseller/portal-api';
import { reportingMissing } from '@/lib/security/user-ban/object-signal';
import { reopenCase } from '@/lib/reseller/problem-cases';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ caseId: string }>;
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) {
      return portalJson({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }
    await enforcePortalRateLimit(userId, PORTAL_BUDGETS.caseAppeal);
    const { caseId } = await params;
    await reportingMissing(
      reopenCase({ caseId, userId }),
      {
        route: '/api/reseller/problem-cases/[caseId]/reopen',
        user: { id: userId, role: session.user.role },
        request,
        objectId: caseId,
      },
      'Case not found'
    );
    return portalJson({ ok: true });
  } catch (error) {
    return handlePortalError(
      error,
      'POST /api/reseller/problem-cases/[caseId]/reopen'
    );
  }
}
