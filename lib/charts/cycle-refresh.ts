/**
 * cycle-refresh — when to look again for a new 5-minute cycle.
 *
 * The pipeline writes a new cycle every five minutes, and everything the chart
 * reads from it (the candles, `useOhlcvDbFeed`; the M5 channel,
 * `useMtfOverlay`) asks again at the same moment after each slot boundary.
 *
 * @module lib/charts/cycle-refresh
 */

export const SLOT_MS = 5 * 60 * 1000;

/**
 * How long after a slot boundary the new cycle is normally ready (about a minute
 * in the first measurements, ADR-012's deadline is two): a reader looks again
 * then, not at the boundary itself, when the answer would still be the old cycle's.
 */
export const REFRESH_AFTER_SLOT_MS = 90 * 1000;

/** Milliseconds until the next instant that is REFRESH_AFTER_SLOT_MS past a slot boundary, strictly in the future. */
export function msUntilNextCycleCheck(nowMs: number): number {
  const thisSlot =
    Math.floor(nowMs / SLOT_MS) * SLOT_MS + REFRESH_AFTER_SLOT_MS;
  return thisSlot > nowMs ? thisSlot - nowMs : thisSlot + SLOT_MS - nowMs;
}
