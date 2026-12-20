/**
 * `requireReseller()`: the guard of every self-serve reseller route and of the `/reseller` portal
 * (Milestone 5, design 7.1).
 *
 * The reseller is DERIVED from the session (`ResellerProfile.userId = session.user.id`): no route
 * ever reads a `resellerId` from the client, and a record that belongs to another reseller is
 * answered 404 by the caller (never 403, so ownership is not confirmed). Order of checks, each
 * before any other database access:
 *   1. `requireAuth()`                     401 UNAUTHORIZED
 *   2. the user row is active, not deleted 403 ACCOUNT_DEACTIVATED
 *   3. the user owns a ResellerProfile     404 NOT_FOUND (a non-reseller learns nothing)
 *   4. the profile is ACTIVE               403 RESELLER_NOT_ACTIVE (pending, suspended, terminated)
 *   5. the program switch is on            403 RESELLER_PROGRAM_DISABLED (fail-closed)
 */

import 'server-only';

import type { Session } from 'next-auth';

import { AuthError } from '@/lib/auth/errors';
import { requireAuth } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

import { isResellerProgramEnabled } from './config';

export interface ResellerContext {
  session: Session;
  reseller: {
    id: string;
    userId: string;
    partnerHandle: string;
    status: string;
    complianceStrikes: number;
    taxDocStatus: string;
    utmUrl: string;
    registeredTronWallet?: string | null;
  };
}

export const RESELLER_NOT_FOUND_CODE = 'NOT_FOUND';
export const RESELLER_NOT_ACTIVE_CODE = 'RESELLER_NOT_ACTIVE';
export const RESELLER_PROGRAM_DISABLED_CODE = 'RESELLER_PROGRAM_DISABLED';

export async function requireReseller(): Promise<ResellerContext> {
  const session = await requireAuth();
  const userId = session.user.id;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isActive: true, deletedAt: true },
  });
  if (!user || !user.isActive || user.deletedAt !== null) {
    throw new AuthError(
      'This account is deactivated',
      'ACCOUNT_DEACTIVATED',
      403
    );
  }

  const reseller = await prisma.resellerProfile.findUnique({
    where: { userId },
    select: {
      id: true,
      userId: true,
      partnerHandle: true,
      status: true,
      complianceStrikes: true,
      taxDocStatus: true,
      utmUrl: true,
      registeredTronWallet: true,
    },
  });
  if (!reseller) {
    throw new AuthError('Not found', RESELLER_NOT_FOUND_CODE, 404);
  }
  if (reseller.status !== 'ACTIVE') {
    throw new AuthError(
      'The reseller account is not active',
      RESELLER_NOT_ACTIVE_CODE,
      403
    );
  }
  if (!(await isResellerProgramEnabled())) {
    throw new AuthError(
      'The reseller program is not available right now',
      RESELLER_PROGRAM_DISABLED_CODE,
      403
    );
  }
  return { session, reseller };
}

/** Where the `/reseller` server pages send a user, from the guard's refusal. */
export type ResellerPageAccess =
  | { kind: 'ok'; context: ResellerContext }
  | { kind: 'login' }
  | { kind: 'not-a-reseller' }
  | { kind: 'unavailable'; code: string };

/** The same guard for server components: a refusal becomes a destination, not an exception. */
export async function resolveResellerPageAccess(): Promise<ResellerPageAccess> {
  try {
    return { kind: 'ok', context: await requireReseller() };
  } catch (error) {
    if (error instanceof AuthError) {
      if (error.statusCode === 401) return { kind: 'login' };
      if (error.statusCode === 404) return { kind: 'not-a-reseller' };
      return { kind: 'unavailable', code: error.code };
    }
    throw error;
  }
}
