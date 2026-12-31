/**
 * GET /api/reseller/problem-cases
 *
 * The signed-in buyer's problem cases, for the redeem page. Not behind the claim switch: a case that
 * exists stays visible.
 *
 * @module app/api/reseller/problem-cases/route
 */

import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import { handlePortalError, portalJson } from '@/lib/reseller/portal-api';
import { listCasesForUser } from '@/lib/reseller/problem-cases';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const userId = session?.user?.id;
    if (!userId) {
      return portalJson({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }
    return portalJson({ cases: await listCasesForUser(userId) });
  } catch (error) {
    return handlePortalError(error, 'GET /api/reseller/problem-cases');
  }
}
