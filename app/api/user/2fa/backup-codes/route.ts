import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { compare } from 'bcryptjs';
import { z } from 'zod';

import {
  VIEW_AS_DENIED_BODY,
  resolveViewAsSubject,
} from '@/lib/admin/user-view-as';
import { authOptions } from '@/lib/auth/auth-options';
import { prisma } from '@/lib/db/prisma';
import {
  generateBackupCodes,
  formatBackupCodesForDisplay,
} from '@/lib/auth/two-factor';
import {
  TwoFactorUnavailableError,
  clearBackupCodesAttempts,
  reserveBackupCodesAttempt,
} from '@/lib/auth/two-factor-token';
import { shouldUseOperationServiceForUser2FA } from '@/lib/operation-service/flags';
import {
  forwardRequestToOperationService,
  OperationServiceError,
} from '@/lib/operation-service/write-routes';
import {
  reportForwardedSecretGuess,
  reportSecretGuess,
} from '@/lib/security/user-ban/guess-signal';

// Type for user with 2FA fields (until Prisma client is regenerated)
interface UserWith2FA {
  id: string;
  email: string;
  password: string | null;
  twoFactorEnabled: boolean;
  twoFactorBackupCodes: string | null;
}

/**
 * 2FA Backup Codes API Route
 *
 * POST: Regenerate backup codes
 * GET: Get backup codes count (remaining)
 *
 * Security:
 * - Requires authentication
 * - Requires password confirmation for regeneration
 * - Only works when 2FA is enabled
 * - 5 password attempts per user per 15 minutes, then 429. Redis down is a 503 (fails closed).
 */

const regenerateSchema = z.object({
  password: z.string().min(1, 'Password is required'),
});

/**
 * POST /api/user/2fa/backup-codes
 * Regenerate backup codes (invalidates old ones)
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
          await forwardRequestToOperationService(
            request,
            '/user/2fa/backup-codes'
          );
        return NextResponse.json(opBody, { status: opStatus });
      } catch (error) {
        reportForwardedSecretGuess(context, error);
        throw error;
      }
    }

    // Parse and validate request body
    const body = await request.json();
    const validation = regenerateSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          error: 'Invalid input',
          details: validation.error.errors,
        },
        { status: 400 }
      );
    }

    const { password } = validation.data;

    // Get user with password and 2FA status
    const user = (await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        email: true,
        password: true,
        twoFactorEnabled: true,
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

    // Verify password
    if (!user.password) {
      return NextResponse.json(
        { error: 'Password verification required' },
        { status: 400 }
      );
    }

    // Counted before the password is looked at. A request that could never replace the codes
    // (rejected above) spends nothing.
    const attempt = await reserveBackupCodesAttempt(user.id);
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

    // Cleared BEFORE the change: if Redis cannot, the request fails with the old codes still
    // valid, never with a 503 after they were replaced and the new ones lost.
    await clearBackupCodesAttempts(user.id);

    // Generate new backup codes
    const { plainCodes, hashedCodes } = await generateBackupCodes();

    // Update user with new backup codes
    await prisma.user.update({
      where: { id: session.user.id },
      data: {
        twoFactorBackupCodes: JSON.stringify(hashedCodes),
      },
      select: { id: true },
    });

    console.log(`[2FA] Backup codes regenerated for user: ${session.user.id}`);

    // Format backup codes for display
    const formattedCodes = formatBackupCodesForDisplay(plainCodes);

    return NextResponse.json({
      success: true,
      message:
        'Backup codes regenerated successfully. Old codes are no longer valid.',
      backupCodes: plainCodes,
      backupCodesFormatted: formattedCodes,
    });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(error.body, { status: error.status });
    }
    console.error('[POST /api/user/2fa/backup-codes] Error:', error);
    if (error instanceof TwoFactorUnavailableError) {
      return NextResponse.json(
        { error: 'Service temporarily unavailable. Please try again later.' },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: 'Failed to regenerate backup codes' },
      { status: 500 }
    );
  }
}

/**
 * GET /api/user/2fa/backup-codes
 * Get remaining backup codes count
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    // Check authentication
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Admin read-only "view as user" (lib/admin/user-view-as.ts): with
    // ?view_as=user, read the viewed user via Prisma, skipping the proxy
    // (it would authenticate as the admin).
    const subject = await resolveViewAsSubject(request, session.user);
    if (subject.kind === 'denied') {
      return NextResponse.json(VIEW_AS_DENIED_BODY, { status: 403 });
    }

    if (subject.kind === 'self' && shouldUseOperationServiceForUser2FA()) {
      const { status: opStatus, body } = await forwardRequestToOperationService(
        request,
        '/user/2fa/backup-codes'
      );
      return NextResponse.json(body, { status: opStatus });
    }

    // Get user with 2FA data (only the remaining count leaves this route)
    const user = (await prisma.user.findUnique({
      where: { id: subject.userId },
      select: {
        twoFactorEnabled: true,
        twoFactorBackupCodes: true,
      },
    })) as Pick<
      UserWith2FA,
      'twoFactorEnabled' | 'twoFactorBackupCodes'
    > | null;

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Check if 2FA is enabled
    if (!user.twoFactorEnabled) {
      return NextResponse.json({
        enabled: false,
        remainingCodes: 0,
      });
    }

    // Count remaining backup codes
    const backupCodes: string[] = user.twoFactorBackupCodes
      ? JSON.parse(user.twoFactorBackupCodes)
      : [];

    const remainingCodes = backupCodes.filter((code) => code !== '').length;

    return NextResponse.json({
      enabled: true,
      remainingCodes,
      totalCodes: 10,
    });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(error.body, { status: error.status });
    }
    console.error('[GET /api/user/2fa/backup-codes] Error:', error);
    return NextResponse.json(
      { error: 'Failed to get backup codes info' },
      { status: 500 }
    );
  }
}
