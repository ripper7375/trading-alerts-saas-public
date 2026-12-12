'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { formatOfferUsd } from '@/components/offers/offer-price';
import { useLocale } from '@/lib/context/locale-context';

export interface BannerOffer {
  id: string;
  priceUsd: number;
}

const dismissKey = (offerId: string): string =>
  `offer-bar-dismissed:${offerId}`;

/**
 * The "Privilege offer" bar across the top of the FREE workspace: a private one-month PRO offer
 * made for this account, with a link to the page that opens checkout. The page, not this bar,
 * checks the offer; the bar only points at it. It can be closed for the rest of the browser
 * session and comes back on the next visit while the offer is open.
 */
export function PrivateOfferBanner({
  offer,
}: {
  offer: BannerOffer;
}): React.ReactElement | null {
  const { t } = useLocale();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      setDismissed(window.sessionStorage.getItem(dismissKey(offer.id)) === '1');
    } catch {
      // storage blocked: the bar simply stays
    }
  }, [offer.id]);

  if (dismissed) return null;

  const close = (): void => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(dismissKey(offer.id), '1');
    } catch {
      // not persisted; it closes for this page view only
    }
  };

  return (
    <div
      data-testid="private-offer-banner"
      className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500 px-4 py-2 text-sm font-medium text-slate-950"
    >
      <span className="rounded bg-slate-950 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-amber-300">
        {t('offers.banner.label', 'Privilege offer')}
      </span>
      <span>
        {t(
          'offers.banner.text',
          'Made for you alone: PRO at {price} a month, billed monthly until you cancel.'
        ).replace('{price}', formatOfferUsd(offer.priceUsd))}
      </span>
      <Link
        href={`/offers/${encodeURIComponent(offer.id)}`}
        className="font-bold underline underline-offset-2 hover:no-underline"
      >
        {t('offers.banner.cta', 'See your offer')}
      </Link>
      <button
        type="button"
        onClick={close}
        aria-label="Close"
        className="ml-1 rounded px-1.5 leading-none hover:bg-black/10"
      >
        ×
      </button>
    </div>
  );
}
