/**
 * Shared types for the PRO plan countdown meter (design doc §4.3).
 *
 * The snapshot is display-only: nothing may gate access on it (AD-14). It
 * carries no price, code, reseller data or payment id.
 *
 * @module lib/billing/pro-countdown/types
 */

export type ProCountdownState = 'NONE' | 'ACTIVE';
export type ProCountdownPhase = 'RUNNING' | 'EXPIRING' | 'ENDED' | 'SWITCHING';
export type CountdownUnit = 'month' | 'day' | 'hour' | 'minute' | 'second';
export type ProCountdownAnomaly =
  | 'CODE_PLAN_NOT_ACTIVE'
  | 'CODE_PLAN_NO_END_DATE';

export interface ProCountdownSnapshot {
  version: 1;
  serverNow: string;
  state: ProCountdownState;
  endsAt: string | null;
  expiringAt: string | null;
  accessEndsAt: string | null;
}

export interface ActiveProCountdownSnapshot extends ProCountdownSnapshot {
  state: 'ACTIVE';
  endsAt: string;
  expiringAt: string;
  accessEndsAt: string;
}

export interface CountdownBreakdown {
  months: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export type EndChange =
  | { kind: 'NONE' }
  | { kind: 'ADDED'; amount: { unit: 'day' | 'hour'; value: number } }
  | { kind: 'MOVED_BACK' };

/**
 * One redeemed Reseller code in the top-up history (Phase 2). Nothing else
 * about a code may cross to the page: not the code, the reseller, a price or a
 * row id.
 */
export interface TopUpRow {
  /** ISO-8601 */
  redeemedAt: string;
  dayCount: number;
  codeLast4: string;
}

/** The three allowed keys of a top-up row, in order. */
export const TOP_UP_ROW_KEYS: readonly (keyof TopUpRow)[] = [
  'redeemedAt',
  'dayCount',
  'codeLast4',
];

/** The six contract keys, in contract order. */
export const PRO_COUNTDOWN_SNAPSHOT_KEYS: readonly (keyof ProCountdownSnapshot)[] =
  ['version', 'serverNow', 'state', 'endsAt', 'expiringAt', 'accessEndsAt'];

export function isActiveSnapshot(
  s: ProCountdownSnapshot | null | undefined
): s is ActiveProCountdownSnapshot {
  return s?.state === 'ACTIVE';
}
