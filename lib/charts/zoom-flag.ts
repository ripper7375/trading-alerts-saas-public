/**
 * The switch of the chart's ZOOM menu, on only when the variable is exactly the
 * text `true`. Off is the default.
 *
 * `/api/market-data/ohlcv` builds the H1 and H4 bars of the two zoomed-out
 * profiles from the stored M15 bars. The switch decides where the menu is
 * offered: set `CHART_ZOOM_ENABLED=true` there. Production waits for Phase D of
 * docs/handoffs/2026-11-30-zoom-h1-h4-backend.md.
 *
 * @module lib/charts/zoom-flag
 */

import 'server-only';

export function isChartZoomEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  return env['CHART_ZOOM_ENABLED'] === 'true';
}
