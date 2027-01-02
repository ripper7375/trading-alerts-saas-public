/**
 * GET /api/remittance/agent/queue
 *
 * The signed-in agent's open tickets and wallet. money-service's RemittanceAgentGuard decides who
 * is an agent; there is no local fallback.
 */

import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { authOptions } from '@/lib/auth/auth-options';
import {
  forwardToRemittance,
  remittanceError,
  remittanceJson,
} from '@/lib/remittance/proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return remittanceJson(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        401
      );
    }
    return await forwardToRemittance(request, '/agent/queue', 'GET');
  } catch (error) {
    return remittanceError(error, 'GET /api/remittance/agent/queue');
  }
}
