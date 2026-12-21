/**
 * Which `/reseller` a visitor gets: the public introduction, or their own portal.
 *
 * @module lib/reseller/membership
 */
import 'server-only';

import { getSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

/**
 * True when the signed-in account has a reseller profile, whatever its status: the portal itself
 * tells a pending, suspended or terminated reseller why it is closed.
 */
export async function isResellerAccount(): Promise<boolean> {
  const session = await getSession();
  if (!session?.user?.id) return false;
  const profile = await prisma.resellerProfile.findUnique({
    where: { userId: session.user.id },
    select: { id: true },
  });
  return profile !== null;
}
