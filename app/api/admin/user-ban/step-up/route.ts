import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { readBody } from '@/lib/admin/user-ban/actions';
import { banError, banJson } from '@/lib/admin/user-ban/api';
import { requireAdmin } from '@/lib/auth/session';
import { decryptSecret, verifyTOTP } from '@/lib/auth/two-factor';
import {
  TOTP_REPLAY_TTL_SECONDS,
  TwoFactorUnavailableError,
  USER_BAN_STEP_UP_TTL_SECONDS,
  clearStepUpAttempts,
  consumeOnce,
  reserveStepUpAttempt,
  signUserBanStepUp,
  twoFactorKeys,
} from '@/lib/auth/two-factor-token';
import { prisma } from '@/lib/db/prisma';

/**
 * POST /api/admin/user-ban/step-up { code } (order UB-3, UB3-7), the checks of
 * `/api/admin/payout-step-up`: a CURRENT authenticator code buys a 120-second token that opens one
 * terminate or one undo.
 *
 * - `requireAdmin()` first; a TOTP code only, no backup code.
 * - A code is good once (the replay marker is shared with sign-in and the payout step-up).
 * - 5 attempts per admin per 15 minutes (the budget is shared with the payout step-up), then 429.
 * - Redis down is a 503: fails closed.
 */

const bodySchema = z.object({ code: z.string().regex(/^\d{6}$/) });

const refusal = (status: number, code: string, error: string): NextResponse =>
  banJson({ error, code }, status);

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireAdmin();
    const userId = session.user.id;

    const parsed = bodySchema.safeParse(await readBody(request));
    if (!parsed.success) {
      return refusal(400, 'INVALID_INPUT', 'Enter the 6-digit code');
    }
    const { code } = parsed.data;

    const attempt = await reserveStepUpAttempt(userId);
    if (attempt.blocked) {
      const response = refusal(
        429,
        'STEP_UP_RATE_LIMITED',
        'Too many attempts. Try again later.'
      );
      response.headers.set('Retry-After', String(attempt.retryAfterSeconds));
      return response;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, twoFactorEnabled: true, twoFactorSecret: true },
    });
    if (!user?.twoFactorEnabled || !user.twoFactorSecret) {
      return refusal(
        403,
        'ADMIN_2FA_REQUIRED',
        'Two-factor authentication is required for this action'
      );
    }

    let secret: string;
    try {
      secret = decryptSecret(user.twoFactorSecret);
    } catch {
      console.error('[user-ban] Unreadable 2FA secret for an admin');
      return refusal(
        500,
        'INVALID_2FA_CONFIGURATION',
        'Invalid 2FA configuration'
      );
    }

    if (
      !verifyTOTP(code, secret) ||
      !(await consumeOnce(
        twoFactorKeys.totp(userId, code),
        TOTP_REPLAY_TTL_SECONDS
      ))
    ) {
      return refusal(400, 'INVALID_CODE', 'Invalid verification code');
    }

    await clearStepUpAttempts(userId);

    return banJson({
      stepUpToken: signUserBanStepUp({ userId }),
      expiresInSeconds: USER_BAN_STEP_UP_TTL_SECONDS,
    });
  } catch (error) {
    if (error instanceof TwoFactorUnavailableError) {
      console.error('[user-ban] step-up: Redis unavailable');
      return refusal(
        503,
        'STEP_UP_UNAVAILABLE',
        'The identity check is temporarily unavailable. Please try again.'
      );
    }
    return banError(error, 'step-up');
  }
}
