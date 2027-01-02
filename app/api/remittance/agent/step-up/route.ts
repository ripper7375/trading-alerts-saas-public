/**
 * POST /api/remittance/agent/step-up  (Remittance Agent, Milestone 3, D-5)
 *
 * A remittance agent buys a 120-second token for money-service's agent writes (rail accounts,
 * withdrawal requests; `audience: money-service:remittance-agent`), sent back in
 * `X-Payout-Step-Up`. An agent is NOT an administrator and never passes an admin check.
 *
 * - The caller must be an ACTIVE agent on an ACTIVE account (403 `REMITTANCE_AGENT_REQUIRED`).
 * - Two-factor authentication is MANDATORY: with it off there is no token at all
 *   (403 `TWO_FACTOR_REQUIRED`), and no password fallback.
 * - A current TOTP code only, good once. 5 attempts per 15 minutes, then 429. Redis down is a 503.
 */

import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { authOptions } from '@/lib/auth/auth-options';
import { decryptSecret, verifyTOTP } from '@/lib/auth/two-factor';
import {
  PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT,
  PAYOUT_STEP_UP_TTL_SECONDS,
  TOTP_REPLAY_TTL_SECONDS,
  TwoFactorUnavailableError,
  clearStepUpAttempts,
  consumeOnce,
  reserveStepUpAttempt,
  signPayoutStepUp,
  twoFactorKeys,
} from '@/lib/auth/two-factor-token';
import { findActiveRemittanceAgent } from '@/lib/remittance/agent-access';
import { reportSecretGuess } from '@/lib/security/user-ban/guess-signal';

const bodySchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'The code is six digits'),
});

function refusal(
  status: number,
  code: string,
  error: string,
  headers: Record<string, string> = {}
): NextResponse {
  return NextResponse.json({ error, code }, { status, headers });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return refusal(401, 'UNAUTHORIZED', 'Unauthorized');
    }
    const userId = session.user.id;
    // Detection only: it never changes what is answered.
    const guessed = (status: number): void =>
      reportSecretGuess({ user: session.user, request, status });

    const agent = await findActiveRemittanceAgent(userId);
    if (!agent) {
      return refusal(
        403,
        'REMITTANCE_AGENT_REQUIRED',
        'This account is not an active remittance agent'
      );
    }

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return refusal(400, 'INVALID_INPUT', 'Invalid request body');
    }
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return refusal(400, 'INVALID_INPUT', 'Enter the 6-digit code');
    }
    const { code } = parsed.data;

    if (!agent.twoFactorEnabled || !agent.twoFactorSecret) {
      return refusal(
        403,
        'TWO_FACTOR_REQUIRED',
        'Turn on two-factor authentication to do this'
      );
    }

    const attempt = await reserveStepUpAttempt(userId);
    if (attempt.blocked) {
      guessed(429);
      return refusal(
        429,
        'STEP_UP_RATE_LIMITED',
        'Too many attempts. Try again later.',
        { 'Retry-After': String(attempt.retryAfterSeconds) }
      );
    }

    let secret: string;
    try {
      secret = decryptSecret(agent.twoFactorSecret);
    } catch {
      console.error('[remittance-agent-step-up] Unreadable 2FA secret');
      return refusal(
        500,
        'INVALID_2FA_CONFIGURATION',
        'Invalid 2FA configuration'
      );
    }

    // A right code that was already used (to sign in, or for an earlier step-up) is refused.
    if (
      !verifyTOTP(code, secret) ||
      !(await consumeOnce(
        twoFactorKeys.totp(userId, code),
        TOTP_REPLAY_TTL_SECONDS
      ))
    ) {
      guessed(400);
      return refusal(400, 'INVALID_CODE', 'Invalid verification code');
    }

    await clearStepUpAttempts(userId);

    return NextResponse.json(
      {
        stepUpToken: signPayoutStepUp({
          userId,
          audience: PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT,
        }),
        expiresInSeconds: PAYOUT_STEP_UP_TTL_SECONDS,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof TwoFactorUnavailableError) {
      console.error('[POST /api/remittance/agent/step-up] Redis unavailable');
      return refusal(
        503,
        'STEP_UP_UNAVAILABLE',
        'The identity check is temporarily unavailable. Please try again.'
      );
    }
    console.error('[POST /api/remittance/agent/step-up] Error:', error);
    return refusal(
      500,
      'STEP_UP_ERROR',
      'Failed to complete the identity check'
    );
  }
}
