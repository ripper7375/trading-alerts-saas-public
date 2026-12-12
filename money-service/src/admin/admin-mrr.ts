/**
 * Monthly recurring revenue for the admin analytics: what the subscribers who pay are paying
 * (see paying-mrr.ts for the rules; a byte-copy test keeps it identical to the web app's).
 * Mirrors lib/admin/analytics/mrr.ts in the Next app.
 *
 *   MRR = sum of each paying subscriber's period price / months in the period
 *   ARR = MRR x 12
 *
 * `monthlyPriceUsd` is the public monthly price from SystemConfig, shown as the legacy
 * "price per user"; it is no longer a factor of MRR.
 */

import type { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import type { PrismaService } from '../prisma/prisma.service';

import { computePayingMrr, type PayingMrrDb } from './paying-mrr';

export interface MrrResult {
  mrr: number;
  arr: number;
  /** Subscribers who pay: the base of ARPPU. */
  payingUsers: number;
  monthlyProUsers: number;
  annualProUsers: number;
  fourMonthProUsers: number;
  /** PRO accounts still inside the free trial. */
  trialingProUsers: number;
  /** The SystemConfig public monthly price. */
  monthlyPriceUsd: number;
}

/** MRR and ARR from the paying subscribers. */
export async function getProMrr(
  prisma: PrismaService,
  affiliateConfig: AffiliateConfigService,
  now: Date = new Date()
): Promise<MrrResult> {
  const [paying, monthlyPriceUsd] = await Promise.all([
    computePayingMrr(prisma as unknown as PayingMrrDb, now),
    affiliateConfig.getBasePriceUsd(),
  ]);
  return {
    mrr: paying.mrr,
    arr: paying.arr,
    payingUsers: paying.payingUsers,
    monthlyProUsers: paying.monthlyUsers,
    annualProUsers: paying.annualUsers,
    fourMonthProUsers: paying.fourMonthUsers,
    trialingProUsers: paying.trialingUsers,
    monthlyPriceUsd,
  };
}
