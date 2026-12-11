'use client';

import dynamic from 'next/dynamic';

import { Translated } from '@/lib/context/locale-context';

/** Panel C before the charts can be drawn. */
export function ChartsLoading(): React.JSX.Element {
  return (
    <div className="flex h-full items-center justify-center rounded-lg bg-card">
      <div className="text-center">
        <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-amber-500 border-t-transparent" />
        <p className="text-sm text-muted-foreground">
          <Translated k="charts.loading_chart" fallback="Loading chart..." />
        </p>
      </div>
    </div>
  );
}

/** The chart pair, loaded on the client only (shared by the desktop and the mobile workspace). */
export const MtfStackedCharts = dynamic(
  () =>
    import('@/components/charts/mtf-stacked-charts').then(
      (m) => m.MtfStackedCharts
    ),
  {
    ssr: false,
    loading: () => <ChartsLoading />,
  }
);
