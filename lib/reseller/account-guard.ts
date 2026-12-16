/**
 * Account-deletion guard (Milestone 3, design H-10, C-07, `RESELLER_ACCOUNT_ACTIVE`).
 *
 * A user who owns a Reseller profile cannot request deletion while the program still depends on
 * the account: an ACTIVE or SCHEDULED contract, a settlement waiting for verification or review,
 * or a View Bonus claim that is not yet paid or rejected. Checked in the monolith route BEFORE the
 * request is forwarded to operation-service (zero edits to `operation-service/src/account-deletion`).
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

export const RESELLER_ACCOUNT_ACTIVE_CODE = 'RESELLER_ACCOUNT_ACTIVE';

export const RESELLER_ACCOUNT_ACTIVE_BODY = {
  error:
    'This account is part of the reseller program. Close the contract and settle open items before deleting the account.',
  code: RESELLER_ACCOUNT_ACTIVE_CODE,
} as const;

const OPEN_SETTLEMENTS = ['PENDING_VERIFICATION', 'NEEDS_REVIEW'];
const OPEN_CLAIMS = ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'];

/** True when the user's reseller activity blocks account deletion. */
export async function resellerBlocksDeletion(userId: string): Promise<boolean> {
  const profile = await prisma.resellerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!profile) return false;

  const resellerId = profile.id;
  const [contracts, settlements, claims] = await Promise.all([
    prisma.resellerContract.count({
      where: { resellerId, status: { in: ['ACTIVE', 'SCHEDULED'] } },
    }),
    prisma.resellerSettlement.count({
      where: { resellerId, status: { in: OPEN_SETTLEMENTS } },
    }),
    prisma.resellerViewBonusClaim.count({
      where: { resellerId, status: { in: OPEN_CLAIMS } },
    }),
  ]);
  return contracts > 0 || settlements > 0 || claims > 0;
}
