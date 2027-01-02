/**
 * POST /api/reseller/payout-step-up  (View Bonus v2 M4)
 *
 * The reseller twin of `/api/affiliate/payout-step-up` (CODE-06B): before a reseller adds or
 * replaces their Wise payout recipient they prove the CURRENT password and, when two-factor
 * authentication is on, a current authenticator code. The answer is a 120-second token for
 * money-service (`audience: money-service:wise-recipient`), sent back in `X-Payout-Step-Up`.
 *
 * - An account with no password cannot step up: 403 `PASSWORD_REQUIRED`.
 * - A TOTP code only, good once. 5 attempts per 15 minutes, then 429. Redis down is a 503.
 * - 404 while `RESELLER_WISE_PAYOUT_ENABLED` is off.
 */

import { compare } from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { decryptSecret, verifyTOTP } from '@/lib/auth/two-factor';
import {
  PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT,
  PAYOUT_STEP_UP_TTL_SECONDS,
  TOTP_REPLAY_TTL_SECONDS,
  TwoFactorUnavailableError,
  clearStepUpAttempts,
  consumeOnce,
  reserveStepUpAttempt,
  signPayoutStepUp,
  twoFactorKeys,
} from '@/lib/auth/two-factor-token';
import { prisma } from '@/lib/db/prisma';
import { AdminApiError, adminError } from '@/lib/reseller/admin-api';
import { requireReseller } from '@/lib/reseller/guard';
import {
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
  portalJson,
} from '@/lib/reseller/portal-api';
import { requireResellerWisePayout } from '@/lib/reseller/wise-payout';
import { reportSecretGuess } from '@/lib/security/user-ban/guess-signal';

const bodySchema = z.object({
  password: z.string().min(1),
  code: z.string().optional(),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const { session } = await requireReseller();
    requireResellerWisePayout();
    const userId = session.user.id;
    // Detection only: it never changes what is answered.
    const guessed = (status: number): void =>
      reportSecretGuess({ user: session.user, request, status });
    try {
      // A refusal here is reported by `guessed`, below.
      await enforcePortalRateLimit(userId, PORTAL_BUDGETS.payoutStepUp, null);
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 429) guessed(429);
      throw error;
    }

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return adminError(400, 'INVALID_INPUT', 'Invalid request body');
    }
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      return adminError(400, 'INVALID_INPUT', 'Enter your current password');
    }
    const { password, code } = parsed.data;

    const attempt = await reserveStepUpAttempt(userId);
    if (attempt.blocked) {
      guessed(429);
      const refused = adminError(
        429,
        'STEP_UP_RATE_LIMITED',
        'Too many attempts. Try again later.'
      );
      refused.headers.set('Retry-After', String(attempt.retryAfterSeconds));
      return refused;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        password: true,
        twoFactorEnabled: true,
        twoFactorSecret: true,
      },
    });
    if (!user) {
      return adminError(404, 'USER_NOT_FOUND', 'User not found');
    }
    if (!user.password) {
      return adminError(
        403,
        'PASSWORD_REQUIRED',
        'Set a password on your account before changing payout details'
      );
    }
    if (!(await compare(password, user.password))) {
      guessed(401);
      return adminError(401, 'INVALID_PASSWORD', 'Incorrect password');
    }

    if (user.twoFactorEnabled) {
      if (!code) {
        return adminError(
          400,
          'TWO_FACTOR_CODE_REQUIRED',
          'Enter the code from your authenticator app'
        );
      }
      let secret: string;
      try {
        if (!user.twoFactorSecret) throw new Error('missing');
        secret = decryptSecret(user.twoFactorSecret);
      } catch {
        console.error('[reseller-payout-step-up] Unreadable 2FA secret');
        return adminError(
          500,
          'INVALID_2FA_CONFIGURATION',
          'Invalid 2FA configuration'
        );
      }
      if (
        !/^\d{6}$/.test(code) ||
        !verifyTOTP(code, secret) ||
        !(await consumeOnce(
          twoFactorKeys.totp(userId, code),
          TOTP_REPLAY_TTL_SECONDS
        ))
      ) {
        guessed(400);
        return adminError(400, 'INVALID_CODE', 'Invalid verification code');
      }
    }

    await clearStepUpAttempts(userId);
    return portalJson({
      stepUpToken: signPayoutStepUp({
        userId,
        audience: PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT,
      }),
      expiresInSeconds: PAYOUT_STEP_UP_TTL_SECONDS,
    });
  } catch (error) {
    if (error instanceof TwoFactorUnavailableError) {
      console.error('[POST /api/reseller/payout-step-up] Redis unavailable');
      return adminError(
        503,
        'STEP_UP_UNAVAILABLE',
        'The identity check is temporarily unavailable. Please try again.'
      );
    }
    return handlePortalError(error, 'POST /api/reseller/payout-step-up');
  }
}
