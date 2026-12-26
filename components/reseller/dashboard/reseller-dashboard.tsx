'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import { BonusTab } from './bonus-tab';
import { CodesTab } from './codes-tab';
import { OverviewTab } from './overview-tab';
import { ReviewsTab } from './reviews-tab';
import { SamplesTab } from './samples-tab';
import type { DashboardData } from './types';
import { VideosTab } from './videos-tab';

type TabId =
  | 'overview'
  | 'inventory'
  | 'videos'
  | 'bonus'
  | 'samples'
  | 'reviews';
const TABS: TabId[] = ['overview', 'inventory', 'videos', 'bonus', 'samples'];

/** The card payment is confirmed by Stripe's webhook, so after a return the page re-reads for up to a minute. */
const POLL_MS = 5_000;
const POLL_MAX = 12;

export function ResellerDashboard(): React.ReactElement {
  const { t } = useLocale();
  const params = useSearchParams();
  const checkout = params.get('checkout');
  // the word the YouTube callback returns with (View Bonus v2 M3)
  const youtube = params.get('youtube');
  const [data, setData] = useState<DashboardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<TabId>(
    checkout ? 'inventory' : youtube ? 'bonus' : 'overview'
  );
  const polls = useRef(0);

  const load = useCallback(async (): Promise<DashboardData | null> => {
    try {
      const response = await fetch('/api/reseller/dashboard', {
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as DashboardData;
      setData(next);
      setFailed(false);
      return next;
    } catch {
      setFailed(true);
      return null;
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Never mark anything paid from the URL: re-read the server's state until the webhook has run.
  useEffect(() => {
    if (checkout !== 'success') return;
    const timer = window.setInterval(async () => {
      polls.current += 1;
      const next = await load();
      const waiting = next?.settlements.some(
        (s) => s.status === 'PENDING_VERIFICATION'
      );
      if (!waiting || polls.current >= POLL_MAX) window.clearInterval(timer);
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [checkout, load]);

  const tabLabel: Record<TabId, string> = {
    overview: t('reseller.tab.overview', 'Contract'),
    inventory: t('reseller.tab.codes', 'Codes and payment'),
    videos: t('reseller.tab.videos', 'Videos and ads'),
    bonus: t('reseller.tab.bonus', 'View Bonus'),
    samples: t('reseller.tab.samples', 'Free samples'),
    reviews: t('reseller.tab.reviews', 'Reviews'),
  };
  // Offered only while ratings and reviews are on.
  const tabs: TabId[] = data?.reviewsEnabled ? [...TABS, 'reviews'] : TABS;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <header className="space-y-1">
        <h1 className="text-3xl font-bold text-foreground">
          {t('reseller.page.title', 'Reseller dashboard')}
        </h1>
        <p className="text-muted-foreground">
          {t(
            'reseller.page.subtitle',
            'Your contract, codes, payments, videos and View Bonus claims in one place.'
          )}
        </p>
      </header>

      {checkout === 'success' ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted p-4 text-foreground"
          data-testid="reseller-checkout-success"
        >
          {t(
            'reseller.checkout.success',
            'Thank you. We are confirming your card payment. Your codes unlock automatically as soon as Stripe confirms it, usually within a minute.'
          )}
        </p>
      ) : null}
      {checkout === 'cancelled' ? (
        <p
          role="status"
          className="rounded-md border border-border bg-muted p-4 text-foreground"
          data-testid="reseller-checkout-cancelled"
        >
          {t(
            'reseller.checkout.cancelled',
            'The payment was cancelled. Your codes are still waiting for payment.'
          )}
        </p>
      ) : null}

      <div
        role="tablist"
        className="flex flex-wrap gap-2 border-b border-border pb-2"
      >
        {tabs.map((id) => (
          <Button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            variant={tab === id ? 'default' : 'outline'}
            size="sm"
            onClick={() => setTab(id)}
          >
            {tabLabel[id]}
          </Button>
        ))}
      </div>

      {failed && !data ? (
        <div className="space-y-3" role="alert">
          <p className="text-destructive">
            {t(
              'reseller.error.load',
              'Your dashboard could not be loaded. Please try again.'
            )}
          </p>
          <Button type="button" variant="outline" onClick={() => void load()}>
            {t('reseller.retry', 'Try again')}
          </Button>
        </div>
      ) : null}
      {!data && !failed ? (
        <p className="text-muted-foreground">
          {t('reseller.loading', 'Loading your dashboard...')}
        </p>
      ) : null}

      {data ? (
        <>
          {tab === 'overview' ? <OverviewTab data={data} /> : null}
          {tab === 'inventory' ? (
            <CodesTab data={data} onChanged={() => void load()} />
          ) : null}
          {tab === 'videos' ? (
            <VideosTab data={data} onChanged={() => void load()} />
          ) : null}
          {tab === 'bonus' ? (
            <BonusTab
              data={data}
              onChanged={() => void load()}
              youtubeResult={youtube}
            />
          ) : null}
          {tab === 'samples' ? <SamplesTab /> : null}
          {tab === 'reviews' ? <ReviewsTab /> : null}
        </>
      ) : null}
    </main>
  );
}
