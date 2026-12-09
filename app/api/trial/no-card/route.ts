/**
 * GET /api/trial/no-card  ->  { available: boolean }
 *
 * Whether to show the "No card?" button (WP-B1b). Decided on the server by
 * `isNoCardTrialAvailable`: the feature flag, the platform's country header,
 * the LINE channel and the account. A signed-out visitor gets `false`, not an
 * error, and nobody ever gets a reason. Never cached.
 *
 * @module app/api/trial/no-card/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import { isNoCardTrialAvailable } from '@/lib/trial/no-card-availability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;

  const available = userId
    ? await isNoCardTrialAvailable({ userId, headers: request.headers })
    : false;

  const response = NextResponse.json({ available });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
