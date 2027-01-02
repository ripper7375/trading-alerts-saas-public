/**
 * GET / POST /api/remittance/agent/availability
 *
 * A signed-in agent reads or sets whether they take orders, their hours and their holidays.
 * money-service's RemittanceAgentGuard decides who is an agent; there is no local fallback.
 */

import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { authOptions } from '@/lib/auth/auth-options';
import { csrfErrorResponse, validateOrigin } from '@/lib/csrf';
import {
  forwardToRemittance,
  remittanceError,
  remittanceJson,
} from '@/lib/remittance/proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const unauthorized = () =>
  remittanceJson({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) return unauthorized();
    return await forwardToRemittance(request, '/agent/availability', 'GET');
  } catch (error) {
    return remittanceError(error, 'GET /api/remittance/agent/availability');
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) return unauthorized();
    if (!(await validateOrigin(request))) return csrfErrorResponse();
    return await forwardToRemittance(request, '/agent/availability', 'POST');
  } catch (error) {
    return remittanceError(error, 'POST /api/remittance/agent/availability');
  }
}
