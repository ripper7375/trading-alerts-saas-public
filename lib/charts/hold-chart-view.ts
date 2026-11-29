/**
 * hold-chart-view — a view scrolled back in history stays put over a refresh.
 *
 * lightweight-charts addresses a view by slot numbers, one per time on the
 * chart, whichever series brought it. A refresh renumbers them: the candle feed
 * drops its oldest bar for each new one, and so does the M5 overlay, which
 * shares the M15 chart's time scale. Both `TradingChart` and `useMtfOverlay`
 * therefore make their `setData` calls through `updateHoldingView`.
 *
 * The view is remembered as a UTC time. A written range is only applied on the
 * next frame, as slot numbers, so an update that lands before that frame (the
 * other feed's answer, or any answer in a hidden tab) must not read the view
 * again: it is not on the chart yet. It writes the remembered one anew, in the
 * new numbers.
 *
 * The right edge is what is held, at the same zoom. Where slots appear or go
 * INSIDE the view (it straddles the start of a channel shorter than the candle
 * history, and that start moves), the bars left of them shift: no zoom and
 * scroll can keep both sides.
 *
 * @module lib/charts/hold-chart-view
 */

import type { IChartApi, ITimeScaleApi, Time } from 'lightweight-charts';

interface HeldView {
  /** The newest time on screen. */
  anchor: Time;
  /** Slots from the anchor to the right edge of the view. */
  offset: number;
  /** Slots across the view, which is its zoom. */
  width: number;
}

/** Views written to a chart that has not painted them yet. */
const unpainted = new WeakMap<IChartApi, HeldView>();

/** The view to keep, or null for one that shows the newest point and follows. */
function scrolledBackView(timeScale: ITimeScaleApi<Time>): HeldView | null {
  // Slots from the newest point to the right edge: negative once it is off.
  if (timeScale.scrollPosition() >= 0) return null;
  const range = timeScale.getVisibleLogicalRange();
  const shown = timeScale.getVisibleRange();
  if (!range || !shown) return null;
  const slot = timeScale.timeToIndex(shown.to, true);
  if (slot === null) return null;
  return {
    anchor: shown.to,
    offset: range.to - slot,
    width: range.to - range.from,
  };
}

/**
 * Runs `update`, which changes the data of series on `chart`, and keeps a view
 * scrolled back in history on the same stretch of time. A view that shows the
 * newest point is left to the chart, which keeps it at the newest.
 */
export function updateHoldingView(chart: IChartApi, update: () => void): void {
  const timeScale = chart.timeScale();
  const waiting = unpainted.get(chart);
  const held = waiting ?? scrolledBackView(timeScale);

  update();
  if (!held) return;

  const slot = timeScale.timeToIndex(held.anchor, true);
  if (slot === null) return; // no data left to hold the view on
  const to = slot + held.offset;
  // Nothing to write when the chart kept the view itself, unless a range is
  // still waiting for its frame: that one is in the old numbers.
  const range = timeScale.getVisibleLogicalRange();
  // half a slot: any real move is at least a whole one
  if (!waiting && range && Math.abs(range.to - to) <= 0.5) return;

  timeScale.setVisibleLogicalRange({ from: to - held.width, to });
  // Asked for after the chart's own frame request, so it runs after the paint.
  // A hidden tab runs neither.
  if (!waiting) requestAnimationFrame(() => unpainted.delete(chart));
  unpainted.set(chart, held);
}
