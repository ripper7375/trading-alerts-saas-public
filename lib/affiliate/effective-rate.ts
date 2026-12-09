/**
 * The percentage an affiliate code really gives: its own, up to the current
 * SystemConfig percentage.
 *
 * Every affiliate code stores the discount and commission percentages it was
 * issued with (`AffiliateCode.discountPercent`, `commissionPercent`). Setting
 * the SystemConfig percentages (`affiliate_discount_percent`,
 * `affiliate_commission_percent`) to 0 must make the whole program neutral at
 * once, so the SystemConfig value is a CEILING: it lowers an older, higher code
 * and never raises a lower one. A rate that is negative or not a finite number
 * gives 0, so a bad value can never become a discount.
 *
 * No imports: byte copy of money-service/src/affiliate/effective-rate.ts; a
 * test fails on any difference.
 *
 * @module lib/affiliate/effective-rate
 */

/**
 * @param codeRate - The percentage stored on the code
 * @param configRate - The current SystemConfig percentage
 * @returns `min(codeRate, configRate)`, or 0 when either is not a usable rate
 */
export function effectiveRate(codeRate: number, configRate: number): number {
  if (!Number.isFinite(codeRate) || !Number.isFinite(configRate)) return 0;
  return Math.max(0, Math.min(codeRate, configRate));
}
