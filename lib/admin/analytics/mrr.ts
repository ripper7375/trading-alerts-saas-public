/**
 * Monthly recurring revenue for the admin dashboards: what the subscribers who pay are paying
 * (see paying-mrr.ts for the rules). Mirrored in money-service/src/admin/admin-mrr.ts.
 *
 *   MRR = sum of each paying subscriber's period price / months in the period
 *   ARR = MRR x 12
 *
 * `monthlyPriceUsd` is the public monthly price from SystemConfig. It is shown as the legacy
 * "price per user" and no longer a factor of MRR.
 *
 * @module lib/admin/analytics/mrr
 */

import 'server-only';

import { getBasePriceUsd } from '@/lib/affiliate/db';
import { prisma } from '@/lib/db/prisma';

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
export async function getProMrr(now: Date = new Date()): Promise<MrrResult> {
  const [paying, monthlyPriceUsd] = await Promise.all([
    computePayingMrr(prisma as unknown as PayingMrrDb, now),
    getBasePriceUsd(),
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
