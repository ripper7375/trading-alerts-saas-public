/**
 * Whether the bank-transfer option may be shown to this visitor (WP-B2).
 *
 * Server only: the feature flag, the platform's country header
 * (`trustedCountry`), the receiving details, and the account. A card
 * subscription that is live (ACTIVE, TRIALING or PAST_DUE with a Stripe
 * subscription) blocks it, so a customer is never billed by card and by
 * transfer for the same period. The answer is a boolean, never a reason.
 *
 * @module lib/transfer/availability
 */

import { prisma } from '@/lib/db/prisma';
import { isThTransferEnabled } from '@/lib/trial/th-transfer-flag';
import { isThailand, type HeaderReader } from '@/lib/trial/trusted-country';

import { transferConfigFrom } from './config';

const LIVE_CARD_STATUSES = ['ACTIVE', 'TRIALING', 'PAST_DUE'];

export async function isTransferAvailable(input: {
  userId: string;
  headers: HeaderReader | null | undefined;
  env?: Record<string, string | undefined>;
}): Promise<boolean> {
  const env = input.env ?? process.env;

  if (!isThTransferEnabled(env)) return false;
  if (!isThailand(input.headers)) return false;
  if (transferConfigFrom(env) === null) return false;

  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: {
      role: true,
      isActive: true,
      deletedAt: true,
      emailVerified: true,
    },
  });
  if (
    !user ||
    user.role !== 'USER' ||
    !user.isActive ||
    user.deletedAt !== null ||
    user.emailVerified === null
  ) {
    return false;
  }

  const subscription = await prisma.subscription.findUnique({
    where: { userId: input.userId },
    select: { status: true, stripeSubscriptionId: true },
  });
  return !(
    subscription?.stripeSubscriptionId &&
    LIVE_CARD_STATUSES.includes(subscription.status)
  );
}
