import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { compare } from 'bcryptjs';
import { z } from 'zod';

import { authOptions } from '@/lib/auth/auth-options';
import { withSessionBump } from '@/lib/auth/session-version';
import { prisma } from '@/lib/db/prisma';
import { verifyTOTP, decryptSecret } from '@/lib/auth/two-factor';
import {
  TwoFactorUnavailableError,
  clearDisableTwoFactorAttempts,
  reserveDisableTwoFactorAttempt,
} from '@/lib/auth/two-factor-token';
import { sendTwoFactorDisabledEmail } from '@/lib/email/email';
import { shouldUseOperationServiceForUser2FA } from '@/lib/operation-service/flags';
import {
  forwardRequestToOperationService,
  OperationServiceError,
} from '@/lib/operation-service/write-routes';
import {
  getLoginContext,
  formatLocation,
} from '@/lib/security/device-detection';
import {
  reportForwardedSecretGuess,
  reportSecretGuess,
} from '@/lib/security/user-ban/guess-signal';

// Type for user with 2FA fields (until Prisma client is regenerated)
interface UserWith2FA {
  id: string;
  email: string;
  name: string | null;
  password: string | null;
  twoFactorEnabled: boolean;
  twoFactorSecret: string | null;
}

/**
 * 2FA Disable API Route
 *
 * POST: Disable 2FA for the authenticated user
 *
 * Security:
 * - Requires authentication
 * - Requires password confirmation
 * - Requires valid TOTP code
 * - 5 attempts per user per 15 minutes, then 429. Redis down is a 503 (fails closed).
 * - Sends security alert email
 */

const disableSchema = z.object({
  password: z.string().min(1, 'Password is required'),
  code: z
    .string()
    .length(6, 'Code must be 6 digits')
    .regex(/^\d+$/, 'Code must be numeric'),
});

/**
 * POST /api/user/2fa/disable
 * Disable 2FA for the authenticated user
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    // Check authentication
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Detection only: it never changes what is answered.
    const context = { user: session.user, request };

    if (shouldUseOperationServiceForUser2FA()) {
      try {
        const { status: opStatus, body: opBody } =
          await forwardRequestToOperationService(request, '/user/2fa/disable');
        return NextResponse.json(opBody, { status: opStatus });
      } catch (error) {
        reportForwardedSecretGuess(context, error);
        throw error;
      }
    }

    // Parse and validate request body
    const body = await request.json();
    const validation = disableSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          error: 'Invalid input',
          details: validation.error.errors,
        },
        { status: 400 }
      );
    }

    const { password, code } = validation.data;

    // Get user with password and 2FA data
    const user = (await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        email: true,
        name: true,
        password: true,
        twoFactorEnabled: true,
        twoFactorSecret: true,
      },
    })) as UserWith2FA | null;

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Check if 2FA is enabled
    if (!user.twoFactorEnabled) {
      return NextResponse.json(
        { error: 'Two-factor authentication is not enabled' },
        { status: 400 }
      );
    }

    // Verify password (OAuth-only users can't have 2FA without password)
    if (!user.password) {
      return NextResponse.json(
        { error: 'Password verification required' },
        { status: 400 }
      );
    }

    if (!user.twoFactorSecret) {
      return NextResponse.json(
        { error: 'Invalid 2FA configuration' },
        { status: 500 }
      );
    }

    let secret: string;
    try {
      secret = decryptSecret(user.twoFactorSecret);
    } catch {
      return NextResponse.json(
        { error: 'Invalid 2FA configuration' },
        { status: 500 }
      );
    }

    // Counted before the password or the code is looked at. A request that could never switch
    // 2FA off (rejected above) spends nothing.
    const attempt = await reserveDisableTwoFactorAttempt(user.id);
    if (attempt.blocked) {
      reportSecretGuess({ ...context, status: 429 });
      return NextResponse.json(
        { error: 'Too many failed attempts. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(attempt.retryAfterSeconds) },
        }
      );
    }

    const isPasswordValid = await compare(password, user.password);
    if (!isPasswordValid) {
      reportSecretGuess({ ...context, status: 401 });
      return NextResponse.json(
        { error: 'Incorrect password' },
        { status: 401 }
      );
    }

    const isValidCode = verifyTOTP(code, secret);
    if (!isValidCode) {
      reportSecretGuess({ ...context, status: 400 });
      return NextResponse.json(
        { error: 'Invalid verification code' },
        { status: 400 }
      );
    }

    // Cleared BEFORE the change: if Redis cannot, the request fails with 2FA still on. The other
    // way round a 503 could follow a switch-off that did happen. (If the change below then fails,
    // only the counter is lost, after both factors were proved.)
    await clearDisableTwoFactorAttempts(user.id);

    // Disable 2FA. Every session of the account ends with it (CODE-02B): the change, the new
    // session version and the deleted refresh tokens commit together.
    const userId = session.user.id;
    await withSessionBump(userId, (tx) =>
      tx.user.update({
        where: { id: userId },
        data: {
          twoFactorEnabled: false,
          twoFactorSecret: null,
          twoFactorBackupCodes: null,
          twoFactorVerifiedAt: null,
        },
        select: { id: true },
      })
    );

    console.log(`[2FA] Disabled for user: ${session.user.id}`);

    // Create security alert
    try {
      const context = await getLoginContext();
      const location = formatLocation(context.location);

      await prisma.securityAlert.create({
        data: {
          userId: session.user.id,
          type: 'TWO_FACTOR_DISABLED',
          title: 'Two-Factor Authentication Disabled',
          message:
            'Two-factor authentication has been disabled on your account.',
          ipAddress: context.ipAddress,
          location,
          emailSent: true,
          emailSentAt: new Date(),
        },
      });

      // Send email notification
      await sendTwoFactorDisabledEmail(
        user.email,
        user.name || 'User',
        context.ipAddress,
        location,
        // The signed-in owner's own action: the language they use now wins.
        { preferRequest: true }
      );
    } catch (alertError) {
      console.error('[2FA] Failed to send security alert:', alertError);
    }

    return NextResponse.json({
      success: true,
      message: 'Two-factor authentication disabled successfully',
    });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(error.body, { status: error.status });
    }
    console.error('[POST /api/user/2fa/disable] Error:', error);
    if (error instanceof TwoFactorUnavailableError) {
      return NextResponse.json(
        { error: 'Service temporarily unavailable. Please try again later.' },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: 'Failed to disable two-factor authentication' },
      { status: 500 }
    );
  }
}
