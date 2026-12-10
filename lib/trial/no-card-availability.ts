/**
 * Whether a visitor may be offered the no-card trial (WP-B1b).
 *
 * Read-only and decided on the server: the feature flag, the platform's
 * country header (`trustedCountry`), the LINE channel and the HMAC key, then
 * the account. Same rules `startNoCardTrial` enforces transactionally; this is
 * the cheap pre-check that decides whether to show the button and whether to
 * send the visitor to LINE at all. The answer is a boolean, never a reason, so
 * it cannot be used to probe the rules.
 *
 * @module lib/trial/no-card-availability
 */

import { prisma } from '@/lib/db/prisma';

import { lineConfigFrom } from './line-login';
import { isThTransferEnabled } from './th-transfer-flag';
import { isThailand, type HeaderReader } from './trusted-country';

/** Same floor `hashIdentity` enforces. */
const MIN_KEY_LENGTH = 32;

export interface NoCardAvailabilityInput {
  userId: string;
  headers: HeaderReader | null | undefined;
  env?: Record<string, string | undefined>;
}

/**
 * The part that needs no account: the flag, the visitor's country, the LINE
 * channel and the HMAC key. The ad texts ask only this, to choose their
 * wording (WP-B4).
 */
export function isNoCardTrialOfferedHere(
  headers: HeaderReader | null | undefined,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (!isThTransferEnabled(env)) return false;
  if (!isThailand(headers)) return false;
  if (lineConfigFrom(env) === null) return false;
  const key = env['TRIAL_IDENTITY_HMAC_KEY'];
  return !!key && key.length >= MIN_KEY_LENGTH;
}

export async function isNoCardTrialAvailable(
  input: NoCardAvailabilityInput
): Promise<boolean> {
  const env = input.env ?? process.env;

  if (!isNoCardTrialOfferedHere(input.headers, env)) return false;

  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: {
      role: true,
      tier: true,
      isActive: true,
      deletedAt: true,
      emailVerified: true,
      hasUsedFreeTrial: true,
      hasUsedStripeTrial: true,
    },
  });
  if (
    !user ||
    user.role !== 'USER' ||
    user.tier !== 'FREE' ||
    !user.isActive ||
    user.deletedAt !== null ||
    user.emailVerified === null ||
    user.hasUsedFreeTrial ||
    user.hasUsedStripeTrial
  ) {
    return false;
  }

  const subscription = await prisma.subscription.findUnique({
    where: { userId: input.userId },
    select: { id: true },
  });
  if (subscription) return false;

  const grant = await prisma.trialGrant.findUnique({
    where: { userId: input.userId },
    select: { id: true },
  });
  return grant === null;
}
