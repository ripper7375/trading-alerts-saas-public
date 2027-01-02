/**
 * POST /api/remittance/agent/withdrawals
 *
 * A signed-in agent asks to withdraw excess float.
 * Needs the agent Step-Up token (`X-Payout-Step-Up`).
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
    return await forwardToRemittance(request, '/agent/withdrawals', 'POST');
  } catch (error) {
    return remittanceError(error, 'POST /api/remittance/agent/withdrawals');
  }
}
