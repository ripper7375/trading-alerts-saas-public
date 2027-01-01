/**
 * POST /api/reseller/problem-cases/[caseId]/appeal   `{ message }`
 *
 * A signed-in buyer appeals to the admin, after the case's appeal date and with a slip attached.
 *
 * @module app/api/reseller/problem-cases/[caseId]/appeal/route
 */

import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';
import { z } from 'zod';

import { authOptions } from '@/lib/auth/auth-options';
import {
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  parseJsonBody,
  portalJson,
} from '@/lib/reseller/portal-api';
import { reportingMissing } from '@/lib/security/user-ban/object-signal';
import {
  APPEAL_MESSAGE_MAX,
  APPEAL_MESSAGE_MIN,
  fileAppeal,
} from '@/lib/reseller/problem-cases';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z
  .object({
    message: z.string().trim().min(APPEAL_MESSAGE_MIN).max(APPEAL_MESSAGE_MAX),
  })
  .strict();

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
    const { message } = await parseJsonBody(request, bodySchema);
    const { caseId } = await params;
    await reportingMissing(
      fileAppeal({ caseId, userId, message }),
      {
        route: '/api/reseller/problem-cases/[caseId]/appeal',
        user: { id: userId, role: session.user.role },
        request,
        objectId: caseId,
      },
      'Case not found'
    );
    return portalJson({ ok: true }, 201);
  } catch (error) {
    return handlePortalError(
      error,
      'POST /api/reseller/problem-cases/[caseId]/appeal'
    );
  }
}
