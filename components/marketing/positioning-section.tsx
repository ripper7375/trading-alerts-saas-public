'use client';

import { Check, X } from 'lucide-react';

import { useLocale } from '@/lib/context/locale-context';

/**
 * What DavinTrade is, who it is built for, and what it does not do. Shown on the
 * landing, pricing and about pages.
 */
export function PositioningSection(): React.ReactElement {
  const { t } = useLocale();

  const is = [
    t(
      'positioning.is_charts',
      'Charts and mathematical model overlays for XAUUSD on M5 and M15'
    ),
    t('positioning.is_alerts', 'Price alerts at levels you set (PRO)'),
    t('positioning.is_information', 'Information and analysis only'),
  ];

  const isNot = [
    t('positioning.not_broker', 'Not a broker, and it places no orders'),
    t(
      'positioning.not_accounts',
      'Does not connect to brokerage accounts or hold client funds'
    ),
    t(
      'positioning.not_signals',
      'Gives no buy or sell signals and no pinpoint stop-loss prices'
    ),
    t(
      'positioning.not_advice',
      'Not investment advice, and no promise of profit'
    ),
  ];

  return (
    <section
      aria-labelledby="positioning-title"
      className="px-4 py-16 md:px-6"
      data-testid="positioning-section"
    >
      <div className="container mx-auto max-w-5xl space-y-8">
        <div className="mx-auto max-w-3xl space-y-4 text-center">
          <h2
            id="positioning-title"
            className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl"
          >
            {t('positioning.title', 'What DavinTrade Is and Is Not')}
          </h2>
          <p className="text-base leading-relaxed text-slate-700 dark:text-slate-300">
            {t(
              'positioning.statement',
              'DavinTrade is quantitative analytics software (SaaS) for XAUUSD gold price reference data. It analyses price data with mathematical models on the M5 and M15 timeframes.'
            )}
          </p>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {t(
              'positioning.audience',
              'Built for gold businesses, financial institutions, news media, analysts, and institutional and individual gold investors.'
            )}
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-md dark:border-slate-800 dark:bg-[#0c0f18]">
            <h3 className="mb-4 text-lg font-bold text-slate-900 dark:text-white">
              {t('positioning.is_heading', 'What it is')}
            </h3>
            <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              {is.map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-md dark:border-slate-800 dark:bg-[#0c0f18]">
            <h3 className="mb-4 text-lg font-bold text-slate-900 dark:text-white">
              {t('positioning.not_heading', 'What it is not')}
            </h3>
            <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
              {isNot.map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <X className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
