import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { hash, compare } from 'bcryptjs';
import { z } from 'zod';

import { authOptions } from '@/lib/auth/auth-options';
import { withSessionBump } from '@/lib/auth/session-version';
import { prisma } from '@/lib/db/prisma';
import { sendPasswordChangedEmail } from '@/lib/email/email';
import { shouldUseOperationServiceForUserProfile } from '@/lib/operation-service/flags';
import {
  forwardRequestToOperationService,
  OperationServiceError,
} from '@/lib/operation-service/write-routes';
import {
  getLoginContext,
  getSecurityPreferences,
  formatLocation,
} from '@/lib/security/device-detection';

/**
 * Password Change API Route
 *
 * POST: Change password
 *
 * Security:
 * - Requires authentication
 * - Validates current password
 * - Enforces password requirements (8+ chars, uppercase, lowercase, number)
 * - Hashes new password with bcrypt
 */

// Password validation schema
const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
});

/**
 * POST /api/user/password
 * Change the authenticated user's password
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    // Check authentication
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (shouldUseOperationServiceForUserProfile()) {
      const { status: opStatus, body: opBody } =
        await forwardRequestToOperationService(request, '/user/password');
      return NextResponse.json(opBody, { status: opStatus });
    }

    // Parse and validate request body
    const body = await request.json();
    const validation = passwordChangeSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        {
          error: 'Invalid input',
          details: validation.error.errors,
        },
        { status: 400 }
      );
    }

    const { currentPassword, newPassword } = validation.data;

    // Get user with password
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        email: true,
        name: true,
        password: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Check if user has a password (OAuth-only users don't)
    if (!user.password) {
      return NextResponse.json(
        {
          error: 'Cannot change password',
          message:
            'Your account uses social login. Please set a password first in your account settings.',
        },
        { status: 400 }
      );
    }

    // Verify current password
    const isCurrentPasswordValid = await compare(
      currentPassword,
      user.password
    );
    if (!isCurrentPasswordValid) {
      return NextResponse.json(
        { error: 'Current password is incorrect' },
        { status: 401 }
      );
    }

    // Check that new password is different from current
    const isSamePassword = await compare(newPassword, user.password);
    if (isSamePassword) {
      return NextResponse.json(
        { error: 'New password must be different from current password' },
        { status: 400 }
      );
    }

    // Hash new password
    const hashedPassword = await hash(newPassword, 12);

    // Update password. Every session of the account ends with it (CODE-02B): the new password,
    // the new session version and the deleted refresh tokens commit together. The caller's own
    // session ends too and the page must sign in again.
    const userId = session.user.id;
    await withSessionBump(userId, (tx) =>
      tx.user.update({
        where: { id: userId },
        data: { password: hashedPassword },
        select: { id: true },
      })
    );

    console.log(`[Password] Password changed for user: ${user.email}`);

    // Send password change security alert if enabled
    try {
      const prefs = await getSecurityPreferences(session.user.id);
      if (prefs.passwordChangeAlerts) {
        const context = await getLoginContext();
        const location = formatLocation(context.location);

        // Create security alert record
        await prisma.securityAlert.create({
          data: {
            userId: session.user.id,
            type: 'PASSWORD_CHANGED',
            title: 'Password Changed',
            message: 'Your account password was changed.',
            ipAddress: context.ipAddress,
            location,
            emailSent: true,
            emailSentAt: new Date(),
          },
        });

        // Send email notification
        await sendPasswordChangedEmail(
          user.email,
          user.name || 'User',
          context.ipAddress,
          location,
          // The signed-in owner's own action: the language they use now wins.
          { preferRequest: true }
        );
      }
    } catch (alertError) {
      // Don't fail the password change if alert fails
      console.error('[Password] Failed to send security alert:', alertError);
    }

    return NextResponse.json({
      success: true,
      message: 'Password changed successfully',
    });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(error.body, { status: error.status });
    }
    console.error('[POST /api/user/password] Error:', error);
    return NextResponse.json(
      { error: 'Failed to change password' },
      { status: 500 }
    );
  }
}
