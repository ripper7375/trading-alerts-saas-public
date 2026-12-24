'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, X, Sparkles, ArrowRight } from 'lucide-react';
import { usePlanTerms } from '@/lib/context/plan-terms-context';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatChargedAmount } from '@/lib/billing/invoice-amounts';
import { useLocale } from '@/lib/context/locale-context';
import { FxRateAttribution } from '@/components/payments/fx-rate-attribution';
import { useAffiliateConfig } from '@/lib/hooks/useAffiliateConfig';
import { FREE_TIER_CONFIG, PRO_TIER_CONFIG } from '@/lib/tier-config';
import { TaxExcludedNote } from '@/components/pricing/tax-excluded-note';
import { ResellerCta } from '@/components/pricing/reseller-cta';
import { PriceUnavailableNote } from '@/components/pricing/price-unavailable-note';
import { MarkedText } from '@/components/pricing/marked-text';
import { TrialBadge, TrialFootnote } from '@/components/pricing/trial-footnote';
import { useTrialOffer, type TrialOffer } from '@/lib/hooks/useTrialOffer';

/**
 * Ported from seed-code's tier-comparison.tsx, which hardcoded the PRO price
 * ($39/$49 monthly/annual toggle) and an entirely fabricated feature list
 * (multi-model AI chat, quad-RAG queries, live market comments feed, 500K
 * token quota) -- Stack D/E features from Phases 12/13, not built in this
 * repo yet ("the repo has zero LLM SDKs, no VANNA, no txtai" per
 * MASTER-ROADMAP-PHASES-7-15.md). Shipping that list would advertise
 * non-existent product capabilities to paying customers.
 *
 * This version keeps seed-code's visual design but binds price to the
 * admin's SystemConfig price (useAffiliateConfig().regularPrice, the amount
 * checkout charges) via useLocale().formatCurrency, and lists what the tiers
 * have today (alerts, drawing-engine line alerts, multi-timeframe
 * visualization, in-app notifications). Data export, priority support, the
 * Market Comments feed and e-mail/push alerts are not built, and no hourly API
 * limit is enforced, so they are not listed (M1.0, decision Q3). The AI Analyst
 * lines appear only when the server says the analyst is on for everybody
 * (`aiAnalystEnabled`).
 *
 * While the server flag is on, FREE, four months and annual are three cards.
 *
 * Otherwise a Monthly / Annual toggle: both are real plans (annual added 2026-09-26),
 * priced from SystemConfig (`affiliate_base_price`, `affiliate_annual_price`)
 * and bought through /checkout (`?billing=yearly` preselects annual). The
 * savings badge is computed from the two prices, never a fixed figure.
 */
/** What PRO adds, listed on every paid card. */
function ProHighlights({
  aiAnalystEnabled,
}: {
  aiAnalystEnabled: boolean;
}): React.ReactElement {
  const { t } = useLocale();
  const { maxAlerts } = usePlanTerms();
  return (
    <div className="space-y-3 border-t border-amber-500/30 pt-4">
      <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
        {t('EVERYTHING IN FREE, PLUS:')}
      </h4>
      <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-200">
        <li className="flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />{' '}
          {`${maxAlerts} ${t('Server-Side Price & Line Alert Rules')}`}
        </li>
        {aiAnalystEnabled && (
          <li className="flex items-center gap-2">
            <Check className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />{' '}
            {t('Interactive AI Analyst (500k Tokens/Mo)')}
          </li>
        )}
        <li className="flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />{' '}
          {t('Drawing-Engine Line Alerts')}
        </li>
        <li className="flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />{' '}
          {t('Multi-Timeframe Visualization')}
        </li>
        <li className="flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />{' '}
          {t('alerts.in_app_notifications', 'In-App Alert Notifications')}
        </li>
      </ul>
    </div>
  );
}

/**
 * The promotion on the card that saves money: the saving worked out from the
 * live prices, straddling the top of the card.
 */
function PromoBadge({ percent }: { percent: number }): React.ReactElement {
  const { t } = useLocale();
  return (
    <div className="absolute left-1/2 top-0 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 translate-y-[calc(1.25rem-100%)] flex-col items-center rounded-xl bg-gradient-to-r from-red-600 to-rose-600 px-3 py-1.5 text-center text-white shadow-lg shadow-red-600/40 ring-2 ring-white dark:ring-[#080a10]">
      <span className="text-xl font-extrabold leading-tight">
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

/**
 * One paid plan as its own card (WP-A3 follow-up): while four-month and annual
 * are on sale, each has its price and its own button, so nothing has to be
 * switched before choosing.
 */
function PlanCard({
  title,
  price,
  months,
  period,
  href,
  savePercent = 0,
  aiAnalystEnabled,
  trialOffer,
}: {
  title: string;
  price: number;
  /** Months one payment covers, for the average shown under the price. */
  months: number;
  period: string;
  href: string;
  savePercent?: number;
  aiAnalystEnabled: boolean;
  /** Whether this visitor is told about the 7-day free trial under the button. */
  trialOffer: TrialOffer;
}): React.ReactElement {
  const { t, formatCurrency } = useLocale();
  const featured = savePercent > 0;

  return (
    <div
      className={`relative flex flex-col justify-between gap-6 rounded-2xl border-2 bg-gradient-to-b from-amber-500/10 via-amber-500/5 to-slate-100 p-6 pt-8 shadow-2xl dark:from-[#0e121e] dark:to-[#080a10] ${
        featured
          ? 'border-red-500 ring-4 ring-red-500/20 max-lg:mt-4'
          : 'border-amber-500/40'
      }`}
    >
      {featured && <PromoBadge percent={savePercent} />}

      <div className="space-y-4">
        <h3 className="flex items-center gap-1.5 text-lg font-extrabold text-amber-700 dark:text-amber-300">
          <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />{' '}
          {title}
        </h3>
        <div className="flex items-baseline gap-1">
          <span className="font-mono text-3xl font-extrabold text-amber-700 dark:text-amber-300">
            {formatCurrency(price)}
          </span>
          <span className="text-xs text-slate-600 dark:text-slate-400">
            {period}
          </span>
        </div>
        <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
          {t('pricing.average_per_month', 'Average {price} per month').replace(
            '{price}',
            formatCurrency(price / months)
          )}
        </p>
        <TaxExcludedNote className="text-slate-600 dark:text-slate-400" />
        <Button
          asChild
          className="h-10 w-full bg-gradient-to-r from-amber-500 to-amber-600 text-xs font-extrabold text-slate-950 shadow-lg shadow-amber-500/25 hover:from-amber-400 hover:to-amber-500"
        >
          <Link href={href}>
            {t('pricing.choose_plan', 'Choose {plan}').replace('{plan}', title)}{' '}
            <ArrowRight className="ml-1.5 h-4 w-4" />
          </Link>
        </Button>
        <p className="text-center text-xs text-slate-600 dark:text-slate-400">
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
        <TrialBadge offer={trialOffer} />
      </div>

      <ProHighlights aiAnalystEnabled={aiAnalystEnabled} />
    </div>
  );
}

export function TierComparison({
  aiAnalystEnabled = false,
}: {
  aiAnalystEnabled?: boolean;
}): React.ReactElement {
  const { t, formatCurrency, currency, language } = useLocale();
  const { maxAlerts } = usePlanTerms();
  const {
    regularPrice: monthlyPrice,
    annualPrice,
    annualSavingsPercent,
    fourMonthPrice = 0,
    pricingV2 = false,
  } = useAffiliateConfig();
  const [isAnnual, setIsAnnual] = useState(false);
  const trialOffer = useTrialOffer();
  const periodPrice = isAnnual ? annualPrice : monthlyPrice;

  const features = [
    {
      name: t('XAUUSD Real-Time M5/M15 Data Stream'),
      free: true,
      pro: true,
    },
    {
      name: t('Server-Side Price & Line Alert Rules'),
      free: `${FREE_TIER_CONFIG.maxAlerts} ${t('Active Alerts')}`,
      pro: `${maxAlerts} ${t('Active Alerts')}`,
    },
    ...(aiAnalystEnabled
      ? [
          {
            name: t('Interactive AI Analyst'),
            free: false,
            pro: true,
          },
          {
            name: t('Monthly AI Token Quota'),
            free: `${FREE_TIER_CONFIG.aiMonthlyTokenQuota.toLocaleString()}`,
            pro: `${PRO_TIER_CONFIG.aiMonthlyTokenQuota.toLocaleString()}`,
          },
        ]
      : []),
    {
      name: t('Drawing-Engine Line Alerts'),
      free: false,
      pro: true,
    },
    {
      name: t('Multi-Timeframe Visualization'),
      free: false,
      pro: true,
    },
    {
      name: t('Alert Notifications'),
      free: false,
      pro: true,
    },
  ];

  return (
    <div className="mx-auto max-w-5xl select-none space-y-8">
      <div className="flex flex-col items-center space-y-3 text-center">
        <Badge className="max-w-full whitespace-normal border-amber-500/40 bg-amber-500/10 px-3 py-1 text-center font-mono text-xs text-amber-700 dark:text-amber-300">
          ⚡{t('ONE SYMBOL, FULL DATA ACCESS, PRO UNLOCKS ALERTS & MORE')}
        </Badge>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
          {t('Plans for XAUUSD Price Analytics')}
        </h1>

        {/* Four months and annual have a card each; only monthly/annual toggles */}
        {!pricingV2 && (
          <div
            className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#0b0e17]"
            role="radiogroup"
            aria-label={t('checkout.billing_period', 'Billing period')}
          >
            <button
              type="button"
              role="radio"
              aria-checked={!isAnnual}
              onClick={() => setIsAnnual(false)}
              className={`rounded-lg px-4 py-1.5 text-xs font-bold transition-all ${
                !isAnnual
                  ? 'bg-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t('Monthly Billing')}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={isAnnual}
              onClick={() => setIsAnnual(true)}
              className={`flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-bold transition-all ${
                isAnnual
                  ? 'bg-amber-500 text-slate-950 shadow-md'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t('Annual Billing')}
              {annualSavingsPercent > 0 && (
                <span className="rounded bg-amber-300 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-slate-950">
                  {t('pricing.save_percent', 'Save {percent}%').replace(
                    '{percent}',
                    String(annualSavingsPercent)
                  )}
                </span>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Pricing Cards Grid */}
      <div
        className={`grid grid-cols-1 gap-6 ${
          pricingV2 ? 'lg:grid-cols-3 lg:pt-3' : 'md:grid-cols-2'
        }`}
      >
        {/* FREE Tier Card */}
        <div className="flex flex-col justify-between space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-[#090c14]">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-200">
                  {t('FREE Tier')}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {t('Full XAUUSD M5 and M15 data access')}
                </p>
              </div>
              <Badge
                variant="outline"
                className="border-slate-300 bg-slate-100 font-mono text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                FREE
              </Badge>
            </div>

            <div className="flex items-baseline gap-1">
              <span className="font-mono text-3xl font-extrabold text-slate-900 dark:text-slate-100">
                {formatCurrency(0)}
              </span>
              <span className="text-xs text-slate-600 dark:text-slate-400">
                / {t('forever')}
              </span>
            </div>

            <Button
              variant="outline"
              asChild
              className="h-10 w-full border-slate-300 bg-slate-100 text-xs font-bold text-slate-800 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Link href="/register">{t('Get Started Free')}</Link>
            </Button>
          </div>

          <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800/80">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              {t('PLAN HIGHLIGHTS:')}
            </h4>
            <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <li className="flex items-center gap-2">
                <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />{' '}
                {t('Full XAUUSD M5/M15 Data & Indicator Access')}
              </li>
              {aiAnalystEnabled && (
                <li className="flex items-center gap-2 text-slate-400 dark:text-slate-500">
                  <X className="h-4 w-4 shrink-0 text-rose-500" />{' '}
                  {t('Read-Only AI Analyst (Chat Locked)')}
                </li>
              )}
              <li className="flex items-center gap-2 text-slate-400 dark:text-slate-500">
                <X className="h-4 w-4 shrink-0 text-rose-500" />{' '}
                {t('0 Active Alerts (PRO Exclusive)')}
              </li>
              <li className="flex items-center gap-2 text-slate-400 dark:text-slate-500">
                <X className="h-4 w-4 shrink-0 text-rose-500" />{' '}
                {t('Multi-Timeframe Visualization Locked')}
              </li>
            </ul>
          </div>
        </div>

        {pricingV2 ? (
          <>
            <PlanCard
              title={t('checkout.pro_four_month', 'PRO 4-Month')}
              price={fourMonthPrice}
              months={4}
              period={t('pricing.per_four_months', '/ 4 months')}
              href="/checkout?billing=four_month"
              aiAnalystEnabled={aiAnalystEnabled}
              trialOffer={trialOffer}
            />
            <PlanCard
              title={t('checkout.pro_annual', 'PRO Annual')}
              price={annualPrice}
              months={12}
              period={`/ ${t('checkout.year', 'year')}`}
              href="/checkout?billing=yearly"
              savePercent={annualSavingsPercent}
              aiAnalystEnabled={aiAnalystEnabled}
              trialOffer={trialOffer}
            />
          </>
        ) : (
          <div className="relative flex flex-col justify-between space-y-6 rounded-2xl border-2 border-amber-500/60 bg-gradient-to-b from-amber-500/10 via-amber-500/5 to-slate-100 p-6 shadow-2xl dark:from-[#0e121e] dark:to-[#080a10]">
            <div className="absolute -top-3 right-6 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-950 shadow-md">
              {t('PRO Tier')}
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="flex items-center gap-1.5 text-lg font-extrabold text-amber-700 dark:text-amber-300">
                    <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />{' '}
                    {t('PRO Tier')}
                  </h3>
                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    {t(
                      'pricing.pro_card_subtitle',
                      'Alerts & multi-timeframe visualization'
                    )}
                  </p>
                </div>
                <Badge className="border-amber-500/50 bg-amber-500/20 font-mono text-[10px] text-amber-700 dark:text-amber-300">
                  {`${maxAlerts} ${t('ALERTS')}`}
                </Badge>
              </div>

              <div className="flex items-baseline gap-1">
                <span className="font-mono text-3xl font-extrabold text-amber-700 dark:text-amber-300">
                  {formatCurrency(isAnnual ? annualPrice / 12 : monthlyPrice)}
                </span>
                <span className="text-xs text-slate-600 dark:text-slate-400">
                  {`/ ${t('month')}`}
                </span>
              </div>
              {isAnnual && (
                <p className="-mt-2 text-xs text-slate-600 dark:text-slate-400">
                  {t(
                    'pricing.billed_yearly',
                    '{price} billed once a year'
                  ).replace('{price}', formatCurrency(annualPrice))}
                </p>
              )}
              <TaxExcludedNote className="text-slate-600 dark:text-slate-400" />

              <Button
                asChild
                className="h-10 w-full bg-gradient-to-r from-amber-500 to-amber-600 text-xs font-extrabold text-slate-950 shadow-lg shadow-amber-500/25 hover:from-amber-400 hover:to-amber-500"
              >
                <Link
                  href={isAnnual ? '/checkout?billing=yearly' : '/checkout'}
                >
                  {t('Upgrade to PRO Now')}{' '}
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
              <p className="text-center text-xs text-slate-600 dark:text-slate-400">
                {isAnnual
                  ? t(
                      'pricing.renews_yearly',
                      'Card payments renew automatically every year until you cancel in Settings → Billing.'
                    )
                  : t(
                      'pricing.renews_monthly',
                      'Card payments renew automatically every month until you cancel in Settings → Billing.'
                    )}
              </p>
            </div>

            <ProHighlights aiAnalystEnabled={aiAnalystEnabled} />
          </div>
        )}
      </div>

      {/* How to cancel the free trial without a charge, and when it ends */}
      {pricingV2 && <TrialFootnote offer={trialOffer} />}

      {/* Local prices are an approximation of the USD charge; what the card is
          charged is stressed in red so no one reads the local figure as the charge */}
      {currency && currency !== 'USD' && (
        <p className="mx-auto max-w-3xl text-center text-xs text-slate-600 dark:text-slate-400">
          <MarkedText
            text={t(
              'pricing.approx_note',
              'Prices in {currency} are approximate: converted from USD at a recent market rate. **Card payments are charged in USD ({usdPrice})**, and your bank converts them at its own rate.'
            )
              .replace('{currency}', currency)
              .replace(
                '{usdPrice}',
                (pricingV2
                  ? [
                      [fourMonthPrice, t('checkout.four_months', '4 months')],
                      [annualPrice, t('checkout.year', 'year')],
                    ]
                  : [
                      [
                        periodPrice,
                        isAnnual
                          ? t('checkout.year', 'year')
                          : t('checkout.month', 'month'),
                      ],
                    ]
                )
                  .map(
                    ([usd, per]) =>
                      `${formatChargedAmount(usd as number, 'USD', language)} / ${per}`
                  )
                  .join(', ')
              )}
            render={(part) => (
              <strong
                data-testid="card-charge-note"
                className="font-extrabold text-red-600 dark:text-red-400"
              >
                {part}
              </strong>
            )}
          />
        </p>
      )}

      {/* Feature Comparison Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#090c14]">
        <div className="border-b border-slate-200 bg-slate-100/80 p-4 dark:border-slate-800 dark:bg-[#0d101a]">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
            {t('DETAILED TIER FEATURE COMPARISON')}
          </h3>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800/60">
          {features.map((item, idx) => (
            <div
              key={idx}
              className="grid grid-cols-3 items-center p-3.5 text-xs"
            >
              <span className="col-span-1 font-medium text-slate-900 dark:text-slate-300">
                {item.name}
              </span>
              <span className="text-center font-mono text-slate-600 dark:text-slate-400">
                {typeof item.free === 'boolean' ? (
                  item.free ? (
                    <Check className="mx-auto h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <X className="mx-auto h-4 w-4 text-rose-500" />
                  )
                ) : (
                  item.free
                )}
              </span>
              <span className="text-center font-mono font-bold text-amber-700 dark:text-amber-300">
                {typeof item.pro === 'boolean' ? (
                  item.pro ? (
                    <Check className="mx-auto h-4 w-4 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <X className="mx-auto h-4 w-4 text-rose-500" />
                  )
                ) : (
                  item.pro
                )}
              </span>
            </div>
          ))}
        </div>
      </div>
      <FxRateAttribution className="mt-5 text-center" />
      <PriceUnavailableNote price={annualPrice} />
      <ResellerCta />
    </div>
  );
}

export default TierComparison;
