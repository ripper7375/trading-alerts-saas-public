/**
 * Coordinate conversions between chart space (price/time) and screen pixels,
 * built on the Lightweight Charts v5 public API.
 *
 * Lives in `engine/` (not `geometry/`) because it depends on the chart and
 * series instances. The pure math stays in `geometry/`.
 *
 * Where the chart has no bar (right of the newest, left of the oldest, inside a
 * market closure) the library has a slot but no time; `./timeSlots` gives it
 * one, so a point can be placed and drawn there.
 *
 * @module components/charts/drawing/engine/coords
 */

import type {
  IChartApiBase,
  ISeriesApi,
  SeriesType,
  Time,
} from 'lightweight-charts';

import type { Anchor } from '../geometry/types';
import { slotOfTime, timeAtSlot, xOfSlot } from './timeSlots';

export interface Coords {
  priceToY(price: number): number | null;
  yToPrice(y: number): number | null;
  timeToX(time: number): number | null;
  xToTime(x: number): number | null;
  /** Pixel position of an anchor, or null if either axis can't be resolved. */
  anchorToPixel(anchor: Anchor): { x: number; y: number } | null;
  /** Convert a screen pixel to an anchor (price/time), or null. */
  pixelToAnchor(x: number, y: number): Anchor | null;
  paneWidth(): number;
  paneHeight(): number;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function createCoords(
  chart: IChartApiBase<Time>,
  series: ISeriesApi<SeriesType, Time>
): Coords {
  const priceToY = (price: number): number | null => {
    if (!Number.isFinite(price)) return null;
    const y = series.priceToCoordinate(price);
    return y === null ? null : (y as number);
  };

  const yToPrice = (y: number): number | null => {
    const p = series.coordinateToPrice(y);
    return p === null ? null : (p as number);
  };

  const timeToX = (time: number): number | null => {
    const ts = chart.timeScale();
    const direct = ts.timeToCoordinate(time as unknown as Time);
    if (direct !== null) return direct as number;

    // no data point at this time: place it by its slot
    const slot = slotOfTime(chart, series, time);
    return slot === null ? null : xOfSlot(chart, slot);
  };

  const xToTime = (x: number): number | null => {
    const ts = chart.timeScale();
    const t = ts.coordinateToTime(x);
    if (t !== null) return asNumber(t);
    const slot = ts.coordinateToLogical(x);
    return slot === null ? null : timeAtSlot(chart, series, slot);
  };

  const anchorToPixel = (anchor: Anchor): { x: number; y: number } | null => {
    const x = timeToX(anchor.time);
    const y = priceToY(anchor.price);
    if (x === null || y === null) return null;
    return { x, y };
  };

  const pixelToAnchor = (x: number, y: number): Anchor | null => {
    const time = xToTime(x);
    const price = yToPrice(y);
    if (time === null || price === null) return null;
    return { time, price };
  };

  return {
    priceToY,
    yToPrice,
    timeToX,
    xToTime,
    anchorToPixel,
    pixelToAnchor,
    paneWidth: () => chart.timeScale().width(),
    paneHeight: () => chart.paneSize().height,
  };
}
