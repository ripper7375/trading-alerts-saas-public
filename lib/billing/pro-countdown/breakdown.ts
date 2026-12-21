/**
 * Splits the time left on a plan into months, days, hours, minutes and
 * seconds (design doc §4.6). UTC arithmetic only, so the answer does not
 * depend on the viewer's time zone; calendar months come from the same
 * `addCalendarMonths` the billing code uses (it clamps to the month end).
 *
 * @module lib/billing/pro-countdown/breakdown
 */
import { addCalendarMonths } from '@/lib/billing/plan-cadence';
import type { CountdownBreakdown } from './types';

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function breakdown(nowMs: number, endMs: number): CountdownBreakdown {
  if (!(endMs > nowMs)) {
    return { months: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };
  }
  const now = new Date(nowMs);
  const end = new Date(endMs);

  let months =
    (end.getUTCFullYear() - now.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - now.getUTCMonth());
  if (months > 0 && addCalendarMonths(now, months).getTime() > endMs) {
    months -= 1;
  }

  let rest = endMs - addCalendarMonths(now, months).getTime();
  const days = Math.floor(rest / DAY_MS);
  rest -= days * DAY_MS;
  const hours = Math.floor(rest / HOUR_MS);
  rest -= hours * HOUR_MS;
  const minutes = Math.floor(rest / MINUTE_MS);
  rest -= minutes * MINUTE_MS;
  const seconds = Math.floor(rest / SECOND_MS);

  return { months, days, hours, minutes, seconds };
}
