/**
 * When an approved View Bonus is due, from the payout terms its contract was signed with
 * (View Bonus v2 M1).
 *
 *  - `PER_CLAIM_7BD` (agreements v3.1 / v3.2, Clause 5.3): seven business days after approval.
 *  - `MONTHLY_5TH_BY_10TH` (v3.3): claims approved in a calendar month (UTC) form that month's
 *    batch and are paid by the 10th of the next one, so the due instant is the 10th, 23:59:59 UTC.
 *
 * Pure: no clock, no I/O.
 */

import { addBusinessDaysUtc } from './business-days';
import { BONUS_PAYOUT_BUSINESS_DAYS } from './reseller.constants';

/** The day of the following month by which a monthly batch is paid. */
export const MONTHLY_PAYOUT_DEADLINE_DAY = 10;

export function nextMonthlyPayoutDeadlineUtc(approvedAt: Date): Date {
  // Date.UTC carries a month of 12 into January of the next year
  return new Date(
    Date.UTC(
      approvedAt.getUTCFullYear(),
      approvedAt.getUTCMonth() + 1,
      MONTHLY_PAYOUT_DEADLINE_DAY,
      23,
      59,
      59
    )
  );
}

/** null for terms this build does not know: the caller must refuse, never guess a date. */
export function payoutDueAtFor(
  bonusPayoutTerms: string,
  approvedAt: Date
): Date | null {
  switch (bonusPayoutTerms) {
    case 'PER_CLAIM_7BD':
      return addBusinessDaysUtc(approvedAt, BONUS_PAYOUT_BUSINESS_DAYS);
    case 'MONTHLY_5TH_BY_10TH':
      return nextMonthlyPayoutDeadlineUtc(approvedAt);
    default:
      return null;
  }
}
