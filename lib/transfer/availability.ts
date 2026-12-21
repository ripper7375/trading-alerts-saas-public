/**
 * Whether the bank-transfer option may be shown to this visitor (WP-B2).
 *
 * Server only: the feature flag, the platform's country header
 * (`trustedCountry`), the receiving details, and the account. A plan that a
 * transfer cannot be stacked on blocks it (`blocksPrepaidPayment`): a card
 * subscription that is live, or cancelled with paid time still ahead, so a
 * customer is never billed by card and by transfer for the same period; and a
 * partner's complimentary plan, which a payment would only overlap. The answer
 * is a boolean, never a reason.
 *
 * @module lib/transfer/availability
 */

import { blocksPrepaidPayment, heldPlanKindOf } from '@/lib/billing/held-plan';
import { prisma } from '@/lib/db/prisma';
import { isThTransferEnabled } from '@/lib/trial/th-transfer-flag';
import { isThailand, type HeaderReader } from '@/lib/trial/trusted-country';

import { transferConfigFrom } from './config';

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
    select: {
      status: true,
      stripeSubscriptionId: true,
      dLocalPaymentId: true,
      billingProvider: true,
      expiresAt: true,
    },
  });
  return !blocksPrepaidPayment(heldPlanKindOf(subscription));
}
