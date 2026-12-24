'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { usePlanTerms } from '@/lib/context/plan-terms-context';
import { Button } from '@/components/ui/button';
import { Check, Sparkles, Zap, ArrowRight } from 'lucide-react';
import { useLocale } from '@/lib/context/locale-context';
import { FxRateAttribution } from '@/components/payments/fx-rate-attribution';
import { useAffiliateConfig } from '@/lib/hooks/useAffiliateConfig';
import { useHydrationSafeCurrency } from '@/lib/hooks/useHydrationSafeCurrency';
import { TaxExcludedNote } from '@/components/pricing/tax-excluded-note';
import { ResellerCta } from '@/components/pricing/reseller-cta';
import { PriceUnavailableNote } from '@/components/pricing/price-unavailable-note';

/** What PRO adds, listed on every paid card. */
function ProList(): React.ReactElement {
  const { t } = useLocale();
  const { maxAlerts } = usePlanTerms();
  return (
    <ul className="mb-8 space-y-3 text-sm text-slate-800 dark:text-slate-200">
      <li className="flex items-center space-x-3">
        <Check className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span className="font-bold">{t('M5-on-M15 Channel Overlay')}</span>
      </li>
      <li className="flex items-center space-x-3">
        <Check className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          {t(
            'terminalAds.freeModal.pro_watermark',
            'Everything in Free — without any chart watermark'
          )}
        </span>
      </li>
      <li className="flex items-center space-x-3">
        <Check className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          {t(
            'pricing.landing_price_alerts',
            'Up to {count} Price Breach Alerts'
          ).replace('{count}', String(maxAlerts))}
        </span>
      </li>
    </ul>
  );
}

/**
 * The promotion on the card that saves money: the saving worked out from the
 * live prices, straddling the top of the card.
 */
function PromoBadge({ percent }: { percent: number }): React.ReactElement {
  const { t } = useLocale();
  return (
    <div className="absolute left-1/2 top-0 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 translate-y-[calc(1.25rem-100%)] flex-col items-center rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-3 py-1.5 text-center text-white shadow-lg shadow-red-600/40 ring-2 ring-white dark:ring-[#06070a]">
      <span className="text-2xl font-extrabold leading-tight">
        {t('pricing.save_percent', 'Save {percent}%').replace(
          '{percent}',
          String(percent)
        )}
      </span>
      <span className="flex flex-wrap items-center justify-center gap-x-1.5 text-xs font-bold">
        <span>{t('pricing.best_value', 'Best value')}</span>
      </span>
    </div>
  );
}

/** One paid plan as its own card, while four months and annual are on sale. */
function PlanCard({
  title,
  price,
  listPrice,
  months,
  period,
  href,
  savePercent = 0,
}: {
  title: string;
  price: number;
  /** The price before an affiliate discount, struck through when given. */
  listPrice?: number;
  /** Months one payment covers, for the average shown under the price. */
  months: number;
  period: string;
  href: string;
  savePercent?: number;
}): React.ReactElement {
  const { t } = useLocale();
  const formatCurrency = useHydrationSafeCurrency();
  const featured = savePercent > 0;

  return (
    <div
      className={`relative flex flex-col justify-between rounded-2xl border-2 bg-gradient-to-b from-amber-50 to-white p-8 pt-10 shadow-2xl shadow-amber-500/10 dark:from-[#131826] dark:to-[#0c0f18] ${
        featured
          ? 'border-red-500 ring-4 ring-red-500/20 max-lg:mt-4'
          : 'border-amber-500/40'
      }`}
    >
      {featured && <PromoBadge percent={savePercent} />}

      <div>
        <div className="mb-4 flex items-center justify-between">
          <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            <Sparkles className="h-3.5 w-3.5" />
            {title}
          </span>
        </div>
        <div className="mb-6 flex items-baseline space-x-2">
          {listPrice !== undefined && (
            <span className="font-mono text-lg text-slate-400 line-through dark:text-slate-600">
              {formatCurrency(listPrice)}
            </span>
          )}
          <span className="font-mono text-4xl font-extrabold text-slate-900 dark:text-white">
            {formatCurrency(price)}
          </span>
          <span className="text-sm text-slate-500 dark:text-slate-400">
            {period}
          </span>
        </div>
        {/* Not shown beside a discounted first payment, where an average
            would mislead. */}
        {listPrice === undefined && (
          <p className="-mt-4 mb-6 text-sm font-bold text-slate-900 dark:text-white">
            {t(
              'pricing.average_per_month',
              'Average {price} per month'
            ).replace('{price}', formatCurrency(price / months))}
          </p>
        )}
        <TaxExcludedNote className="-mt-4 mb-6 text-slate-500 dark:text-slate-400" />
        <ProList />
      </div>

      <Link href={href}>
        <Button className="h-11 w-full bg-gradient-to-r from-amber-500 via-amber-600 to-amber-500 font-extrabold text-slate-950 shadow-lg shadow-amber-500/25 hover:from-amber-400 hover:to-amber-500">
          {t('pricing.choose_plan', 'Choose {plan}').replace('{plan}', title)}
          <ArrowRight className="ml-1.5 h-4 w-4" />
        </Button>
      </Link>
      <p className="mt-3 text-center text-xs text-slate-600 dark:text-slate-400">
        {months === 12
          ? t(
              'pricing.renews_yearly',
              'Card payments renew automatically every year until you cancel in Settings → Billing.'
            )
          : t(
              'pricing.renews_four_months',
              'Card payments renew automatically every 4 months until you cancel in Settings → Billing.'
            )}
      </p>
    </div>
  );
}

/**
 * Ported from seed-code's landing-pricing.tsx, which hardcoded the PRO price
 * ($49/month) with no live-data binding at all. The main repo's prior landing
 * page (app/(marketing)/landing-content.tsx, retired this session) had real,
 * SystemConfig-backed affiliate pricing via useAffiliateConfig() -- a
 * ?ref=CODE query param drives a discount banner + discounted price +
 * commission calc. Grafted that wiring into this component's new visual
 * design rather than dropping it (Session 9-2, Decision per Davin's live
 * call: keep the working affiliate feature under the new look).
 */
export function LandingPricing() {
  const { t } = useLocale();
  // This section has its own Suspense boundary (app/(marketing)/page.tsx).
  const formatCurrency = useHydrationSafeCurrency();
  const searchParams = useSearchParams();
  const affiliateCode = searchParams.get('ref');

  const {
    discountPercent,
    regularPrice,
    annualPrice,
    annualSavingsPercent,
    calculateDiscountedPrice,
    fourMonthPrice = 0,
    pricingV2 = false,
  } = useAffiliateConfig();
  // The plan on sale: four months while the server flag is on (WP-A3).
  const basePrice = pricingV2 ? fourMonthPrice : regularPrice;

  // A ?ref= link changes the page only while a discount exists
  const refDiscount = Boolean(affiliateCode) && discountPercent > 0;
  const discountedPrice = calculateDiscountedPrice(basePrice);
  const proPriceDisplay = refDiscount
    ? discountedPrice.toFixed(2)
    : basePrice.toFixed(2);

  return (
    <section
      id="pricing"
      className="relative bg-slate-50 py-20 dark:bg-[#06070a]"
    >
      <div className="container mx-auto px-4 md:px-6">
        {/* Section Title */}
        <div className="mx-auto mb-10 max-w-3xl space-y-4 text-center">
          <div className="inline-flex items-center space-x-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
            <Zap className="h-3.5 w-3.5" />
            <span>{t('TRANSPARENT SAAS PRICING')}</span>
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            {t('Choose Your Plan')}
          </h2>
          <p className="text-base text-slate-500 dark:text-slate-400 sm:text-lg">
            {t(
              'Start free, or upgrade to PRO for alerts and multi-timeframe charts.'
            )}
          </p>
        </div>

        {/* Affiliate discount banner -- only when a ?ref= code is present */}
        {refDiscount && (
          <div className="mx-auto mb-10 max-w-2xl rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-emerald-500/15 via-emerald-500/5 to-slate-100 p-4 text-center dark:from-emerald-500/10 dark:via-[#0d101a] dark:to-[#090b14]">
            <p className="text-sm text-slate-700 dark:text-slate-300">
              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                {t('Referral discount.')}
              </span>{' '}
              {t('Sign up with code')}{' '}
              <code className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono text-xs text-emerald-800 dark:text-emerald-200">
                {affiliateCode}
              </code>{' '}
              {t('and get')}{' '}
              <span className="font-bold text-emerald-700 dark:text-emerald-400">
                {discountPercent}% {t('off your first payment')}
              </span>
            </p>
          </div>
        )}

        {/* Pricing Cards Grid */}
        <div
          className={`mx-auto grid grid-cols-1 gap-8 ${
            pricingV2 ? 'max-w-6xl lg:grid-cols-3' : 'max-w-4xl md:grid-cols-2'
          }`}
        >
          {/* FREE Tier Card */}
          <div className="relative flex flex-col justify-between rounded-2xl border border-slate-200 bg-white/80 p-8 shadow-xl backdrop-blur-md dark:border-slate-800 dark:bg-[#0c101a]/80">
            <div>
              <div className="mb-4 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t('FREE STARTER TIER')}
                </span>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {t('Live Charts')}
                </span>
              </div>
              <div className="mb-6 flex items-baseline space-x-2">
                <span className="font-mono text-4xl font-extrabold text-slate-900 dark:text-white">
                  {formatCurrency(0)}
                </span>
                <span className="text-sm text-slate-500 dark:text-slate-400">
                  {t('/ forever free')}
                </span>
              </div>
              <p className="mb-6 text-sm text-slate-500 dark:text-slate-400">
                {t('Live XAUUSD M5 and M15 charts with no time limit.')}
              </p>

              <ul className="mb-8 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                <li className="flex items-center space-x-3">
                  <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {t(
                      'alerts.free_includes_1',
                      'XAUUSD (Gold) charts on M5 and M15'
                    )}
                  </span>
                </li>
                <li className="flex items-center space-x-3 text-slate-600 dark:text-slate-500">
                  <span className="flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 text-[10px] dark:border-slate-700">
                    ✕
                  </span>
                  <span>{t('0 Active Alerts (PRO Exclusive)')}</span>
                </li>
                <li className="flex items-center space-x-3 text-slate-600 dark:text-slate-500">
                  <span className="flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 text-[10px] dark:border-slate-700">
                    ✕
                  </span>
                  <span>{t('Multi-Timeframe Overlay (PRO)')}</span>
                </li>
              </ul>
            </div>

            <Link href="/free">
              <Button
                variant="outline"
                className="h-11 w-full border-slate-300 bg-slate-100 font-bold text-slate-900 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white dark:hover:bg-slate-700"
              >
                {t('Try Free Terminal')}
              </Button>
            </Link>
          </div>

          {/* PRO: one card for monthly; four months and annual each have one */}
          {pricingV2 ? (
            <>
              <PlanCard
                title={t('checkout.pro_four_month', 'PRO 4-Month')}
                price={Number(proPriceDisplay)}
                listPrice={refDiscount ? basePrice : undefined}
                months={4}
                period={t('pricing.per_four_months', '/ 4 months')}
                href="/checkout?billing=four_month"
              />
              <PlanCard
                title={t('checkout.pro_annual', 'PRO Annual')}
                price={
                  refDiscount
                    ? calculateDiscountedPrice(annualPrice)
                    : annualPrice
                }
                listPrice={refDiscount ? annualPrice : undefined}
                months={12}
                period={`/ ${t('checkout.year', 'year')}`}
                href="/checkout?billing=yearly"
                savePercent={annualSavingsPercent}
              />
            </>
          ) : (
            <div className="relative flex flex-col justify-between rounded-2xl border-2 border-amber-500/60 bg-gradient-to-b from-amber-50 to-white p-8 shadow-2xl shadow-amber-500/10 dark:from-[#131826] dark:to-[#0c0f18]">
              <div className="absolute -top-3.5 right-8 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-950 shadow-md">
                {t('PRO Tier')}
              </div>

              <div>
                <div className="mb-4 flex items-center justify-between">
                  <span className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    <Sparkles className="h-3.5 w-3.5" />
                    {t('PRO QUANTITATIVE SUITE')}
                  </span>
                </div>
                <div className="mb-6 flex items-baseline space-x-2">
                  {affiliateCode && (
                    <span className="font-mono text-lg text-slate-400 line-through dark:text-slate-600">
                      {formatCurrency(basePrice)}
                    </span>
                  )}
                  <span className="font-mono text-4xl font-extrabold text-slate-900 dark:text-white">
                    {formatCurrency(Number(proPriceDisplay))}
                  </span>
                  <span className="text-sm text-slate-500 dark:text-slate-400">
                    {t('/ month')}
                  </span>
                </div>
                <p className="-mt-4 mb-6 text-xs text-slate-600 dark:text-slate-400">
                  {(annualSavingsPercent > 0
                    ? t(
                        'pricing.or_annual_save',
                        'or {price} per year (save {percent}%)'
                      )
                    : t('pricing.or_annual', 'or {price} per year')
                  )
                    .replace('{price}', formatCurrency(annualPrice))
                    .replace('{percent}', String(annualSavingsPercent))}
                </p>
                <TaxExcludedNote className="-mt-4 mb-6 text-slate-500 dark:text-slate-400" />
                <p className="mb-6 text-sm text-slate-700 dark:text-slate-300">
                  {t(
                    'Multi-timeframe channel overlay, up to 100 price alerts, and charts without watermark.'
                  )}
                </p>

                <ProList />
              </div>

              <Link href="/checkout">
                <Button className="h-11 w-full bg-gradient-to-r from-amber-500 via-amber-600 to-amber-500 font-extrabold text-slate-950 shadow-lg shadow-amber-500/25 hover:from-amber-400 hover:to-amber-500">
                  {t('Upgrade to PRO Access')}
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              </Link>
              <p className="mt-3 text-center text-xs text-slate-600 dark:text-slate-400">
                {t(
                  'pricing.renews_monthly',
                  'Card payments renew automatically every month until you cancel in Settings → Billing.'
                )}
              </p>
            </div>
          )}
        </div>
        <FxRateAttribution className="mt-5 text-center" />
        <PriceUnavailableNote price={basePrice} />
        <ResellerCta />
      </div>
    </section>
  );
}
