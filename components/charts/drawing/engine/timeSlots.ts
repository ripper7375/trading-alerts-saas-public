/**
 * Time and position where the chart has no bar.
 *
 * The time scale counts slots, and only a slot with a data point has a time.
 * Right of the newest bar, left of the oldest one and inside a market closure
 * there is none, so it is worked out from the bars of the host series: a bar's
 * period, and how many slots one bar takes (more than one when another series
 * adds finer points, as the M5 overlay does).
 *
 * Beyond the loaded bars only trading time is counted (`./marketTime`), as bars
 * only open then: a point keeps its place when its bars arrive, and an old one
 * when its bars are no longer loaded.
 *
 * @module components/charts/drawing/engine/timeSlots
 */

import type {
  IChartApiBase,
  ISeriesApi,
  Logical,
  SeriesType,
  Time,
} from 'lightweight-charts';

import {
  findBar,
  median,
  NEAREST_LEFT,
  NEAREST_RIGHT,
  type Bar,
} from '../eventPlacement';
import { addOpenSeconds, openSecondsBetween } from './marketTime';

type Chart = IChartApiBase<Time>;
type Series = ISeriesApi<SeriesType, Time>;

/** Bars at one end the period is measured on: enough to outvote a few gaps. */
const SAMPLE_BARS = 20;
/** Bar-to-bar steps nearest that end the slot width of a bar is measured on. */
const SLOT_SAMPLE_STEPS = 5;

interface End {
  bar: Bar;
  /** Trading time one slot is worth next to this end. */
  secondsPerSlot: number;
}

/** The oldest or the newest bar, or null when the series has fewer than two. */
function endOf(
  chart: Chart,
  series: Series,
  side: 'oldest' | 'newest'
): End | null {
  const direction = side === 'newest' ? NEAREST_LEFT : NEAREST_RIGHT;
  const inward = side === 'newest' ? -1 : 1;
  const bars: Bar[] = [];
  let bar = findBar(
    chart,
    series,
    side === 'newest' ? Number.MAX_SAFE_INTEGER : Number.MIN_SAFE_INTEGER,
    direction
  );
  while (bar && bars.length <= SAMPLE_BARS) {
    bars.push(bar);
    bar = findBar(chart, series, bar.slot + inward, direction);
  }

  const steps = bars.slice(1).map((next, i) => ({
    seconds: Math.abs(next.time - bars[i]!.time),
    slots: Math.abs(next.slot - bars[i]!.slot),
  }));
  const end = bars[0];
  const period = median(steps.map((step) => step.seconds));
  if (!end || period === undefined) return null;
  const slotsPerBar = median(
    steps
      .filter((step) => step.seconds === period)
      .slice(0, SLOT_SAMPLE_STEPS)
      .map((step) => step.slots)
  )!;
  return { bar: end, secondsPerSlot: period / slotsPerBar };
}

/** The time of a slot that has no data point. */
export function timeAtSlot(
  chart: Chart,
  series: Series,
  slot: number
): number | null {
  const newest = endOf(chart, series, 'newest');
  if (!newest) return null;
  if (slot > newest.bar.slot) {
    return Math.round(
      addOpenSeconds(
        newest.bar.time,
        (slot - newest.bar.slot) * newest.secondsPerSlot
      )
    );
  }
  const oldest = endOf(chart, series, 'oldest');
  if (!oldest || slot >= oldest.bar.slot) return null;
  return Math.round(
    addOpenSeconds(
      oldest.bar.time,
      (slot - oldest.bar.slot) * oldest.secondsPerSlot
    )
  );
}

/** The slot, whole or part of one, of a time the scale has no point for. */
export function slotOfTime(
  chart: Chart,
  series: Series,
  time: number
): number | null {
  const newest = endOf(chart, series, 'newest');
  if (!newest) return null;
  if (time > newest.bar.time) {
    const ahead = openSecondsBetween(newest.bar.time, time);
    return newest.bar.slot + ahead / newest.secondsPerSlot;
  }
  const oldest = endOf(chart, series, 'oldest');
  if (!oldest) return null;
  if (time < oldest.bar.time) {
    const behind = openSecondsBetween(time, oldest.bar.time);
    return oldest.bar.slot - behind / oldest.secondsPerSlot;
  }

  // between two points of the time scale: in proportion to the clock
  const timeScale = chart.timeScale();
  const next = timeScale.timeToIndex(time as unknown as Time, true);
  if (next === null) return null;
  const timeOf = (slot: number): number | null => {
    const x = timeScale.logicalToCoordinate(slot as Logical);
    const found = x === null ? null : timeScale.coordinateToTime(x);
    return typeof found === 'number' ? found : null;
  };
  const after = timeOf(next);
  const before = timeOf(next - 1);
  if (after === null || before === null || after === before) return null;
  return next - 1 + (time - before) / (after - before);
}

/** Pixel of a slot; the library itself answers for whole slots only. */
export function xOfSlot(chart: Chart, slot: number): number | null {
  const timeScale = chart.timeScale();
  const whole = Math.floor(slot);
  const from = timeScale.logicalToCoordinate(whole as Logical);
  const to = timeScale.logicalToCoordinate((whole + 1) as Logical);
  if (from === null || to === null) return null;
  return from + (slot - whole) * (to - from);
}
