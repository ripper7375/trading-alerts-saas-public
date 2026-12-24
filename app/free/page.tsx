import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { isPrivateOfferEnabled } from '@/lib/offers/offer-flag';
import { findActiveOffer, type OfferDb } from '@/lib/offers/offer-rules';
import { isChartZoomEnabled } from '@/lib/charts/zoom-flag';
import { localizedMetadata } from '@/lib/i18n/server-metadata';
import { isInstantPromptsEnabled } from '@/lib/intake/server/flags';
import { isReplyEnabled, replyAvailability } from '@/lib/reply/server/flags';

import { FreeWorkspace } from './free-workspace';

export async function generateMetadata(): Promise<Metadata> {
  return localizedMetadata(
    { key: 'free.meta_title', fallback: 'Free Workspace | DavinTrade' },
    {
      key: 'free.meta_description',
      fallback: 'XAUUSD price charts and analysis workspace',
    }
  );
}

/**
 * `/free` -- Protected Page #3 (FREE-tier workspace).
 *
 * Any authenticated user (FREE or PRO) can view it -- there is no reason to
 * redirect a PRO user away, mirroring `AppHeader`'s own tier-switcher which
 * lets either tier navigate to either workspace page directly.
 */
export default async function FreePage(): Promise<React.ReactElement> {
  const session = await getSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  // The private monthly offer this account holds, if the feature is on and the
  // offer is still valid for it. A failed lookup shows no bar, never an error.
  let privateOffer: { id: string; priceUsd: number } | null = null;
  if (isPrivateOfferEnabled()) {
    try {
      const found = await findActiveOffer(
        prisma as unknown as OfferDb,
        session.user.id,
        new Date()
      );
      privateOffer = found ? { id: found.id, priceUsd: found.priceUsd } : null;
    } catch (error) {
      console.error('[Free] Could not look up the private offer:', error);
    }
  }

  // read here, on the server, at request time: the browser never sees the variables
  return (
    <FreeWorkspace
      instantPromptsEnabled={isInstantPromptsEnabled()}
      replyEnabled={isReplyEnabled(process.env)}
      zoomEnabled={isChartZoomEnabled()}
      isFreeTier={(session.user.tier ?? 'FREE') !== 'PRO'}
      aiAnalystEnabled={replyAvailability(process.env) === 'live'}
      privateOffer={privateOffer}
    />
  );
}
