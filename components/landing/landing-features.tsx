'use client';

import { LineChart, BellRing, Layers, Cpu } from 'lucide-react';
import { useLocale } from '@/lib/context/locale-context';

const features = [
  {
    icon: LineChart,
    title: 'Live Charts',
    description: 'Live XAUUSD M5 and M15 charts with no time limit.',
    badge: 'FREE',
    color: 'from-amber-500 to-amber-600',
    borderColor: 'hover:border-amber-500/50',
    glowColor: 'group-hover:shadow-amber-500/10',
  },
  {
    icon: BellRing,
    title: 'Price Alerts',
    description:
      'Set price alerts on XAUUSD M5 and M15. Our server checks them and marks triggered alerts on your Alerts page.',
    badge: 'PRO',
    color: 'from-emerald-500 to-emerald-600',
    borderColor: 'hover:border-emerald-500/50',
    glowColor: 'group-hover:shadow-emerald-500/10',
  },
  {
    icon: Layers,
    title: 'Multi-Timeframe Overlay',
    description:
      'Show the M5 channel on your M15 chart to compare both timeframes.',
    badge: 'PRO',
    color: 'from-cyan-500 to-cyan-600',
    borderColor: 'hover:border-cyan-500/50',
    glowColor: 'group-hover:shadow-cyan-500/10',
  },
];

export function LandingFeatures() {
  const { t } = useLocale();

  return (
    <section
      id="features"
      className="relative bg-slate-50 py-20 dark:bg-[#06070a]"
    >
      <div className="container mx-auto px-4 md:px-6">
        {/* Section Header */}
        <div className="mx-auto mb-16 max-w-3xl space-y-4 text-center">
          <div className="inline-flex items-center space-x-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
            <Cpu className="h-3.5 w-3.5" />
            <span>{t('POWERFUL QUANTITATIVE STACK')}</span>
          </div>
          <h2 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            {t('Engineered for Precision Traders & Analysts')}
          </h2>
          <p className="text-base text-slate-500 dark:text-slate-400 sm:text-lg">
            {t(
              'DavinTrade brings XAUUSD charts and PRO price alerts into one place. It places no orders.'
            )}
          </p>
        </div>

        {/* Feature Grid */}
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={idx}
                className={`group relative rounded-2xl border border-slate-200 bg-white/80 p-6 backdrop-blur-md transition-all duration-300 dark:border-slate-800 dark:bg-[#0c0f18]/80 ${item.borderColor} ${item.glowColor} shadow-lg shadow-black/5 hover:-translate-y-1 dark:shadow-black/30`}
              >
                <div className="mb-4 flex items-center justify-between">
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br ${item.color} p-0.5 shadow-md`}
                  >
                    <div className="flex h-full w-full items-center justify-center rounded-[10px] bg-white dark:bg-[#0c0f18]">
                      <Icon className="h-6 w-6 text-slate-900 dark:text-white" />
                    </div>
                  </div>
                  <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300">
                    {t(item.badge)}
                  </span>
                </div>

                <h3 className="mb-2 text-xl font-bold text-slate-900 transition-colors group-hover:text-amber-700 dark:text-white dark:group-hover:text-amber-300">
                  {t(item.title)}
                </h3>
                <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  {t(item.description)}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
