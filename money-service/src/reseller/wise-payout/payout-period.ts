/**
 * The calendar of the monthly payout (decision D15): claims approved before 00:00 UTC on the 1st
 * form the previous month's batch, drafted on the 5th and paid by the 10th. Pure: no clock.
 */

import { MONTHLY_PAYOUT_DEADLINE_DAY } from '../payout-due';

export interface PayoutPeriod {
  /** Claims reviewed before this instant belong to this run. */
  cutoff: Date;
  /** `YYYY-MM` of the cut-off month (the month that just ended). */
  periodKey: string;
}

export function payoutPeriodFor(now: Date): PayoutPeriod {
  const cutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const lastInstant = new Date(cutoff.getTime() - 1);
  const month = String(lastInstant.getUTCMonth() + 1).padStart(2, '0');
  return { cutoff, periodKey: `${lastInstant.getUTCFullYear()}-${month}` };
}

/** The 10th of the month after `periodKey`, 23:59:59 UTC: when that batch must be paid. */
export function payoutDeadlineForPeriod(periodKey: string): Date {
  const [year, month] = periodKey.split('-').map(Number);
  // month is 1-based, so Date.UTC(year, month, ...) is the following month
  return new Date(
    Date.UTC(
      year as number,
      month as number,
      MONTHLY_PAYOUT_DEADLINE_DAY,
      23,
      59,
      59
    )
  );
}
