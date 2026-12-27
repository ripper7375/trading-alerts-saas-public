/**
 * Money hold for resellers whose profile is not ACTIVE: View Bonus payments, wholesale code unlocks
 * and contract renewals wait. Nothing is cancelled, so reactivating releases them, and a code that
 * was already paid for stays redeemable.
 */

import { ConflictException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';

export const RESELLER_ON_HOLD_CODE = 'RESELLER_NOT_ACTIVE';
export const RESELLER_PROFILE_ACTIVE = 'ACTIVE';

/** Fails closed: a reseller with no readable profile status is held. */
export function isResellerActive(status: string | null | undefined): boolean {
  return status === RESELLER_PROFILE_ACTIVE;
}

export function resellerOnHold(error: string): ConflictException {
  return new ConflictException({ error, code: RESELLER_ON_HOLD_CODE });
}

/** How many of these resellers are on hold. */
export async function countHeldResellers(
  db: Pick<PrismaService, 'resellerProfile'>,
  resellerIds: string[]
): Promise<number> {
  if (resellerIds.length === 0) return 0;
  return db.resellerProfile.count({
    where: {
      id: { in: resellerIds },
      status: { not: RESELLER_PROFILE_ACTIVE },
    },
  });
}
