/**
 * POST /api/remittance/agent/topups
 *
 * A signed-in agent reports a transfer to the treasury; an admin verifies it before anything is credited.
 * money-service's RemittanceAgentGuard decides who is an agent; there is no local fallback.
 */

import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';

import { authOptions } from '@/lib/auth/auth-options';
import {
  forwardToRemittance,
  remittanceError,
  remittanceJson,
} from '@/lib/remittance/proxy';

export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return remittanceJson(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        401
      );
    }
    return await forwardToRemittance(request, '/agent/topups', 'POST');
  } catch (error) {
    return remittanceError(error, 'POST /api/remittance/agent/topups');
  }
}
