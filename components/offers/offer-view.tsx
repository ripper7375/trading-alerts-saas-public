'use client';

import { useState } from 'react';
import Link from 'next/link';

import { formatOfferUsd } from '@/components/offers/offer-price';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

export interface OfferViewData {
  id: string;
  priceUsd: number;
  expiresAt: string;
}

/**
 * The private offer page: the price, the renewal terms stated before any payment, the expiry, and
 * the button that opens Stripe Checkout for THIS offer. `offer` is null when the server found no
 * offer this account may use; the page then says only that it is not available.
 *
 * `monthlyIsPrivate` is true while monthly billing is not on public sale (PRICING_V2_ENABLED): the
 * page then warns, before the button, that cancelling can mean losing the monthly plan for good.
 */
export function OfferView({
  offer,
  monthlyIsPrivate,
}: {
  offer: OfferViewData | null;
  monthlyIsPrivate: boolean;
}): React.ReactElement {
  const { t, formatCurrency, formatDate, currency } = useLocale();
  const [phase, setPhase] = useState<'idle' | 'opening' | 'failed'>('idle');

  if (!offer) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
        <p role="status" data-testid="offer-unavailable">
          {t(
            'offers.page.unavailable',
            'This offer is not available. It may have expired, been used already, or belong to another account.'
          )}
        </p>
        <Link href="/free" className="font-medium underline">
          {t('offers.page.back', 'Back to my workspace')}
        </Link>
      </main>
    );
  }

  const usd = formatOfferUsd(offer.priceUsd);

  const subscribe = async (): Promise<void> => {
    setPhase('opening');
    try {
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offerId: offer.id }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        url?: string | null;
      };
      if (!response.ok || !data.url) throw new Error('checkout');
      window.location.assign(data.url);
    } catch {
      setPhase('failed');
    }
  };

  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-12">
      <span className="inline-block rounded bg-amber-400 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-slate-950">
        {t('offers.banner.label', 'Privilege offer')}
      </span>
      <h1 className="text-3xl font-bold">
        {t('offers.page.title', 'Your privilege offer')}
      </h1>
      <p>
        {t(
          'offers.page.intro',
          'This private offer was made for your account only. It is not available to anyone else, and the link does not work for other accounts.'
        )}
      </p>
      <p className="text-4xl font-extrabold" data-testid="offer-price">
        {t('offers.page.price', '{price} a month').replace('{price}', usd)}
      </p>
      {currency && currency !== 'USD' && (
        <p className="text-sm text-muted-foreground">
          ≈ {formatCurrency(offer.priceUsd)}
        </p>
      )}
      <p className="text-sm" data-testid="offer-terms">
        {t(
          'offers.page.terms',
          'Your card is charged {price} today and again every month until you cancel. You can cancel at any time in your billing settings; PRO then continues until the end of the month you have paid for. This offer does not include a free trial.'
        ).replace('{price}', usd)}
      </p>
      <p className="text-sm text-muted-foreground">
        {t(
          'offers.page.valid_until',
          'This offer is valid until {date}.'
        ).replace('{date}', formatDate(new Date(offer.expiresAt)))}
      </p>
      {monthlyIsPrivate && (
        <section
          className="space-y-2 rounded-md border border-amber-500 bg-amber-50 p-4 text-sm text-slate-900 dark:bg-amber-950 dark:text-amber-50"
          data-testid="offer-monthly-notice"
        >
          <h2 className="text-base font-bold">
            {t(
              'offers.page.notice_title',
              'Important: please read before you subscribe'
            )}
          </h2>
          <p>
            {t(
              'offers.page.notice_private',
              'DavinTrade App is offering you, personally, a special right to subscribe with a monthly credit or debit card payment. This right is not offered to the general public: other people cannot subscribe with a monthly card payment.'
            )}
          </p>
          <p>
            {t(
              'offers.page.notice_cancel',
              'If you cancel your monthly plan, you may not be able to return to monthly billing. If you want PRO again after cancelling, you will need to choose a plan billed every 4 months or every year, which DavinTrade App offers to the general public.'
            )}
          </p>
          <p>
            {t(
              'offers.page.notice_resume',
              'If you cancel and then change your mind before the period you have paid for ends, you can resume in your billing settings and keep your monthly plan.'
            )}
          </p>
          <p>
            {t(
              'offers.page.notice_yearly',
              'Switching from monthly to yearly billing also ends your monthly plan: you may not be able to switch back to monthly.'
            )}
          </p>
          <p>
            {t(
              'offers.page.notice_payment',
              'If a monthly payment fails and is not settled, your plan can be cancelled, and you may not be able to return to monthly billing.'
            )}
          </p>
        </section>
      )}
      <Button
        type="button"
        size="lg"
        disabled={phase === 'opening'}
        onClick={() => void subscribe()}
        className="w-full"
      >
        {phase === 'opening'
          ? t('offers.page.opening', 'Opening secure checkout…')
          : t('offers.page.cta', 'Subscribe for {price} a month').replace(
              '{price}',
              usd
            )}
      </Button>
      {phase === 'failed' && (
        <p role="alert" className="text-sm text-red-600">
          {t(
            'offers.page.error',
            'We could not open checkout. Please try again.'
          )}
        </p>
      )}
    </main>
  );
}
