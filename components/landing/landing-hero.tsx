'use client';

import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useLocale } from '@/lib/context/locale-context';
import { ArrowRight, PlayCircle } from 'lucide-react';
import { CurrencyIndexHeroWidget } from '@/components/market/currency-index-hero-widget';
import { isCurrencyIndexEntryOpen } from '@/lib/features/currency-index-entry';
import { HeroSlideshow } from './hero-slideshow';

/**
 * Session 9-1 deferred the seed-code support-chat widget
 * (components/chat-widget/*) to Phase 14 -- it isn't wired into
 * ClientProviders yet. This hero drops seed-code's "Support Centre"
 * textarea/quick-chips sandbox (entirely built around
 * useSupportChat().openChatWithMessage()) rather than ship an input box
 * that has nothing to call.
 */
export function LandingHero() {
  const { t } = useLocale();
  const { data: session, status } = useSession();
  const userTier = (session?.user as { tier?: string } | undefined)?.tier;
  const workbenchHref = userTier === 'PRO' ? '/terminal' : '/free';
  const signedIn = status === 'authenticated' && Boolean(session?.user);
  const getStartedHref = signedIn ? workbenchHref : '/login';

  return (
    <section className="-mb-8 pb-2 pt-10 md:pt-12">
      <div className="container mx-auto flex flex-col items-center px-4 text-center md:px-6">
        <h1 className="text-balance text-4xl font-extrabold leading-tight tracking-tight text-amber-600 dark:text-yellow-400 sm:text-5xl md:text-6xl xl:text-[5rem]">
          {t('XAUUSD Quantitative Research')}
        </h1>
        <p className="mt-5 text-balance text-base font-semibold leading-relaxed text-slate-900 dark:text-white md:text-xl xl:text-2xl">
          {/* Owner's decision (2026-12-25): pre-launch marketing names the core
              service, conversational AI, ahead of its launch (REPLY_ENABLED),
              to set expectations and qualify the audience. */}
          {t(
            'Adaptive mathematical models and real-time chart analysis, delivered through conversational AI'
          )}
        </p>

        {/* The picture keeps its own proportions. On a short screen it narrows,
            so the buttons stay in the first view. */}
        <div className="mt-8 w-full max-w-[min(100%,max(48rem,calc((100svh_-_24rem)*2.33)))]">
          <HeroSlideshow />

          {/* From md up the buttons sit across the picture's bottom edge. */}
          <div className="relative mx-auto mt-4 flex w-fit max-w-full flex-wrap items-center justify-center gap-4 md:-mt-8 md:rounded-xl md:bg-background md:px-4 md:py-2.5">
            <Link href={getStartedHref}>
              <button className="inline-flex h-11 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 px-6 font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition-colors hover:from-amber-400 hover:to-amber-500">
                {t('Get Started Free')}
                <ArrowRight className="h-4 w-4 rtl:rotate-180" />
              </button>
            </Link>
            <Link href="/pricing">
              <button className="inline-flex h-11 items-center justify-center rounded-lg border-2 border-slate-300 bg-white px-6 font-bold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                {t('View Pricing')}
              </button>
            </Link>
          </div>
          {/* The guest preview of the PRO workspace. A signed-in trader is
              sent from it to their own workspace, so it is not offered. */}
          {!signedIn && (
            <Link
              href="/terminal-ads"
              prefetch={false}
              className="mx-auto mt-3 flex h-10 w-fit items-center gap-2 rounded-lg border-2 border-amber-500/60 bg-amber-500/10 px-5 text-sm font-bold text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
            >
              <PlayCircle className="h-4 w-4" />
              {t('landing.hero.preview_cta', 'Try the 5-minute preview')}
            </Link>
          )}
        </div>

        {/* The currency index entrances, shown only while they are open: the
            G8 widget (Lane 4, architecture doc section 7.1; nothing until it
            has data) and the public XAUX vs USDX chart. */}
        {isCurrencyIndexEntryOpen() && (
          <div className="mt-6 flex w-full max-w-md flex-col items-center gap-4">
            <CurrencyIndexHeroWidget />
            <Link href="/xaux-vs-usdx" className="block w-full">
              <button className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border-2 border-amber-500/60 bg-amber-500/10 px-4 text-sm font-bold text-amber-600 transition-colors hover:bg-amber-500/20 dark:text-amber-400">
                {t('XAUX vs USDX Comparison chart')}
                <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
              </button>
            </Link>
          </div>
        )}
      </div>
    </section>
  );
}
