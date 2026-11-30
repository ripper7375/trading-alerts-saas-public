'use client';

/**
 * ChartPaneLabel — the `XAUUSD H1 (View-Only)` caption of a view-only chart
 * pane, in the place the Market Context badge takes on `M15 - M5`. It is not a
 * control: a view-only pane has nothing to press. The words say so on the pane
 * itself, so a trader does not look for the tools there.
 *
 * @module components/charts/mtf/ChartPaneLabel
 */

import { useLocale } from '@/lib/context/locale-context';

interface ChartPaneLabelProps {
  symbol: string;
  timeframe: string;
}

export function ChartPaneLabel({
  symbol,
  timeframe,
}: ChartPaneLabelProps): React.JSX.Element {
  const { t } = useLocale();

  return (
    <div
      dir="ltr"
      data-testid={`chart-pane-label-${timeframe.toLowerCase()}`}
      className="shadow-xs backdrop-blur-xs pointer-events-none rounded-md border border-border/80 bg-background/90 px-2 py-1 font-mono text-xs font-semibold text-foreground"
    >
      {symbol} {timeframe}{' '}
      <span className="font-sans text-amber-600 dark:text-amber-400">
        (<bdi>{t('charts.zoom.pane_view_only', 'View-Only')}</bdi>)
      </span>
    </div>
  );
}
