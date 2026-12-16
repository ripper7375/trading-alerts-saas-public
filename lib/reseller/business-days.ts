/**
 * Business-day arithmetic for the View Bonus payout SLA (Clause 5.3, Milestone 4).
 *
 * Business days are Monday to Friday in UTC. Public holidays are NOT modelled (the clause says
 * "business days" and the Agreement names no holiday calendar), so the due date is the earliest
 * date by which the company can be held to the promise. The time of day is kept, so a claim
 * approved at 09:30 UTC is due at 09:30 UTC seven business days later.
 *
 * Pure: no clock, no I/O. This file mirrors the money-service one
 * (`money-service/src/reseller/business-days.ts`); a test in each service holds the same cases.
 */

const DAY_MS = 86_400_000;

function isWeekendUtc(date: Date): boolean {
  const day = date.getUTCDay();
  return day === 0 || day === 6;
}

/**
 * `from` plus `days` business days: each step moves one calendar day forward and only counts when
 * it lands on Monday to Friday. `days = 0` returns `from` unchanged (even on a weekend).
 */
export function addBusinessDaysUtc(from: Date, days: number): Date {
  if (!Number.isInteger(days) || days < 0) {
    throw new RangeError('days must be a non-negative integer');
  }
  let cursor = new Date(from.getTime());
  let remaining = days;
  while (remaining > 0) {
    cursor = new Date(cursor.getTime() + DAY_MS);
    if (!isWeekendUtc(cursor)) remaining -= 1;
  }
  return cursor;
}
