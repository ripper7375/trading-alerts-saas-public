/**
 * Which part of its life a PRO plan is in, and how to describe a change of
 * its end date (design doc §4.5 and §4.8). Pure and display-only.
 *
 * @module lib/billing/pro-countdown/phase
 */
import type {
  ActiveProCountdownSnapshot,
  EndChange,
  ProCountdownPhase,
} from './types';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Each phase starts on its boundary (inclusive). */
export function derivePhase(
  snapshot: ActiveProCountdownSnapshot,
  nowMs: number
): ProCountdownPhase {
  if (nowMs >= Date.parse(snapshot.accessEndsAt)) return 'SWITCHING';
  if (nowMs >= Date.parse(snapshot.endsAt)) return 'ENDED';
  if (nowMs >= Date.parse(snapshot.expiringAt)) return 'EXPIRING';
  return 'RUNNING';
}

/**
 * A new end date that is at least an hour later is an addition (whole days
 * rounded down, or whole hours when under a day); less than an hour later is
 * noise; earlier is "moved back".
 */
export function classifyEndChange(
  oldEndsAtMs: number,
  newEndsAtMs: number
): EndChange {
  const delta = newEndsAtMs - oldEndsAtMs;
  if (delta < 0) return { kind: 'MOVED_BACK' };
  if (delta < HOUR_MS) return { kind: 'NONE' };
  if (delta >= DAY_MS) {
    return {
      kind: 'ADDED',
      amount: { unit: 'day', value: Math.floor(delta / DAY_MS) },
    };
  }
  return {
    kind: 'ADDED',
    amount: { unit: 'hour', value: Math.floor(delta / HOUR_MS) },
  };
}
