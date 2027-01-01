/**
 * Whether an account is not an administrator, read from the database as `requireAdmin()` does. A
 * session cannot tell: its role can be behind a promotion, and an administrator without a completed
 * second factor reads as a user (WS-20).
 *
 * @module lib/security/user-ban/account-role
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

/** False when the account is an administrator, is gone or cannot be read. Never throws. */
export async function isNotAnAdministrator(userId: string): Promise<boolean> {
  try {
    const account = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true },
    });
    return account !== null && account.role !== 'ADMIN';
  } catch (error) {
    console.warn(
      '[security] a signal was not made:',
      error instanceof Error ? error.name : 'unknown'
    );
    return false;
  }
}
