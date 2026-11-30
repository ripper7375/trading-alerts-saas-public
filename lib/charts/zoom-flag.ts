/**
 * The switch of the chart's ZOOM menu, on only when the variable is exactly the
 * text `true`. Off is the default.
 *
 * `/api/market-data/ohlcv` serves M5 and M15 only, so until it serves H1 and H4
 * the two zoomed-out profiles have no bars to draw. Remove this switch, or set
 * `CHART_ZOOM_ENABLED=true`, once it does.
 *
 * @module lib/charts/zoom-flag
 */

import 'server-only';

export function isChartZoomEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  return env['CHART_ZOOM_ENABLED'] === 'true';
}
