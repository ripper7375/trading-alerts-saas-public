/**
 * GET /api/payments/transfer  ->  { available: boolean }
 *
 * Whether to offer bank transfer to this visitor (WP-B2): the feature flag, the
 * platform's country header, the receiving details and the account, decided on
 * the server by `isTransferAvailable`. Signed out is `false`, not an error, and
 * nobody ever gets a reason. Never cached.
 *
 * @module app/api/payments/transfer/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import { isTransferAvailable } from '@/lib/transfer/availability';
import { respond } from '@/lib/transfer/route-helpers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  const available = userId
    ? await isTransferAvailable({ userId, headers: request.headers })
    : false;
  return respond({ available });
}
