import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { OfferView } from '@/components/offers/offer-view';
import { getSession } from '@/lib/auth/session';
import { isPricingV2Enabled } from '@/lib/billing/pricing-flag';
import { prisma } from '@/lib/db/prisma';
import { isPrivateOfferEnabled } from '@/lib/offers/offer-flag';
import { findValidOffer, type OfferDb } from '@/lib/offers/offer-rules';

// A private page: never indexed, never cached, whatever the offer.
export const metadata: Metadata = {
  title: 'DavinTrade',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/**
 * `/offers/{id}` -- the private monthly offer.
 *
 * Opens only for the account the offer was sent to: the server looks the offer up by id AND by the
 * signed-in user, so another account, an expired, used or revoked offer, and a switched-off
 * feature all get the same "not available" answer. It never says which of those it was.
 */
export default async function OfferPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.ReactElement> {
  const { id } = await params;
  const session = await getSession();
  if (!session?.user?.id) {
    redirect(`/login?callbackUrl=${encodeURIComponent(`/offers/${id}`)}`);
  }

  let offer: { id: string; priceUsd: number; expiresAt: string } | null = null;
  if (isPrivateOfferEnabled()) {
    try {
      const found = await findValidOffer(
        prisma as unknown as OfferDb,
        session.user.id,
        id,
        new Date()
      );
      offer = found
        ? {
            id: found.id,
            priceUsd: found.priceUsd,
            expiresAt: found.expiresAt.toISOString(),
          }
        : null;
    } catch (error) {
      console.error('[Offer] Could not look up the offer:', error);
    }
  }

  return <OfferView offer={offer} monthlyIsPrivate={isPricingV2Enabled()} />;
}
