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

/** The six contract keys, in contract order. */
export const PRO_COUNTDOWN_SNAPSHOT_KEYS: readonly (keyof ProCountdownSnapshot)[] =
  ['version', 'serverNow', 'state', 'endsAt', 'expiringAt', 'accessEndsAt'];

export function isActiveSnapshot(
  s: ProCountdownSnapshot | null | undefined
): s is ActiveProCountdownSnapshot {
  return s?.state === 'ACTIVE';
}
