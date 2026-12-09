'use client';

/**
 * useEventMarkers — draws a vertical line on the chart at each upcoming
 * high-impact economic-event time. Reuses the same
 * `/api/market/economic-events` route and its default currency relevance
 * filter (`XAU_RELEVANT_CURRENCIES`) that the terminal's session banner news
 * row already uses -- one source of truth for "what counts as relevant"
 * rather than a second, possibly-diverging one invented here.
 *
 * The route is already PRO-gated server-side; `enabled` additionally skips
 * the request entirely for a FREE-tier chart rather than firing one that
 * will always come back 403.
 *
 * @module components/charts/drawing/useEventMarkers
 */

import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import { useEffect, useRef } from 'react';

import { usePresentation } from '@/components/workspace/presentation-context';
import type { UpcomingEconomicEvent } from '@/lib/economic-events/queries';
import {
  startVisiblePolling,
  type PollRequest,
} from '@/lib/utils/visible-polling';

import { EventVerticalLine } from './EventVerticalLine';

/** Events shift on the order of minutes; re-asking every second is pointless. */
const REFRESH_MS = 5 * 60 * 1000;

export function useEventMarkers(
  chart: IChartApi | null,
  series: ISeriesApi<'Candlestick'> | null,
  enabled: boolean
): void {
  const linesRef = useRef<EventVerticalLine[]>([]);
  // presentation mode (`/terminal-ads`): the snapshot answers, never the network
  const marketFetch = usePresentation()?.fetchMarket;

  useEffect(() => {
    if (!chart || !series || !enabled) return;

    const clearLines = (): void => {
      linesRef.current.forEach((line) => series.detachPrimitive(line));
      linesRef.current = [];
    };

    // `startVisiblePolling` aborts the request on unmount/dep-change so it
    // cannot resolve into a torn-down chart, skips the tick while the tab is
    // hidden or a request is still open -- the same shape as useUpcomingEvents.
    const load = async ({ signal, isStopped }: PollRequest): Promise<void> => {
      try {
        const res = await (marketFetch ?? fetch)(
          '/api/market/economic-events',
          { signal }
        );
        if (!res.ok) {
          if (!isStopped()) clearLines();
          return;
        }
        const data: { events?: UpcomingEconomicEvent[] } = await res.json();
        // The effect is gone (unmount or a new chart/series): its cleanup has
        // already detached the lines, and these would attach to a dead chart.
        if (isStopped()) return;
        const lines = (data.events ?? []).map((event) => {
          const line = new EventVerticalLine(
            chart,
            series,
            event.eventTime as UTCTimestamp
          );
          series.attachPrimitive(line);
          return line;
        });
        // Detach the previous set only after the new one has attached, so
        // there is never a frame with zero markers while a poll refreshes.
        linesRef.current.forEach((line) => series.detachPrimitive(line));
        linesRef.current = lines;
      } catch {
        // No markers is the correct rendering of "we do not know", matching
        // the banner's own news row. An abort from unmount/dep-change is not
        // that: the cleanup already cleared, and `linesRef` may by now hold
        // the next effect's lines.
        if (!isStopped()) clearLines();
      }
    };

    const stopPolling = startVisiblePolling(load, REFRESH_MS);

    return (): void => {
      stopPolling();
      clearLines();
    };
  }, [chart, series, enabled, marketFetch]);
}
