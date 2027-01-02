/**
 * GET /api/remittance/agent/funding
 *
 * Where the signed-in agent sends a top-up, and their latest top-ups and withdrawals.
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
    return await forwardToRemittance(request, '/agent/funding', 'GET');
  } catch (error) {
    return remittanceError(error, 'GET /api/remittance/agent/funding');
  }
}
