/**
 * Monthly recurring revenue, weighted by each PRO subscriber's billing
 * interval: a monthly subscriber contributes the monthly price, an annual
 * subscriber the annual price / 12, a four-month subscriber the four-month
 * price / 4. The prices come from SystemConfig.
 *
 *   MRR = monthly PRO users x monthly price
 *       + four-month PRO users x four-month price / 4
 *       + annual PRO users x annual price / 12
 *   ARR = MRR x 12
 *
 * A PRO user counts as annual when their Subscription row has
 * planType 'YEARLY', as four-month when it has planType 'FOUR_MONTH'; every
 * other PRO user counts as monthly. Mirrors
 * lib/admin/analytics/mrr.ts in the Next app.
 */

import type { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import type { PrismaService } from '../prisma/prisma.service';

export interface MrrInput {
  monthlyProUsers: number;
  annualProUsers: number;
  /** PRO users on the four-month plan; none when absent. */
  fourMonthProUsers?: number;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  /** Price of one four-month period; read only when there are such users. */
  fourMonthPriceUsd?: number;
}

export interface MrrResult {
  mrr: number;
  arr: number;
  monthlyProUsers: number;
  annualProUsers: number;
  fourMonthProUsers: number;
  /** The SystemConfig monthly price the MRR was computed at. */
  monthlyPriceUsd: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeMrr(input: MrrInput): MrrResult {
  const fourMonthProUsers = input.fourMonthProUsers ?? 0;
  const mrr =
    input.monthlyProUsers * input.monthlyPriceUsd +
    (fourMonthProUsers * (input.fourMonthPriceUsd ?? 0)) / 4 +
    (input.annualProUsers * input.annualPriceUsd) / 12;
  return {
    mrr: round2(mrr),
    arr: round2(mrr * 12),
    monthlyProUsers: input.monthlyProUsers,
    annualProUsers: input.annualProUsers,
    fourMonthProUsers,
    monthlyPriceUsd: input.monthlyPriceUsd,
  };
}

/**
 * Number of PRO users whose subscription row has `planType`. Subscription has
 * no relation to User, so those subscribers are read first and then matched
 * against PRO users.
 */
async function countProUsersOnPlan(
  prisma: PrismaService,
  planType: 'YEARLY' | 'FOUR_MONTH'
): Promise<number> {
  const rows = await prisma.subscription.findMany({
    where: { planType },
    select: { userId: true },
  });
  if (rows.length === 0) return 0;
  return prisma.user.count({
    where: { tier: 'PRO', id: { in: rows.map((s) => s.userId) } },
  });
}

/** Number of PRO users whose subscription is billed yearly. */
export async function countAnnualProUsers(
  prisma: PrismaService
): Promise<number> {
  return countProUsersOnPlan(prisma, 'YEARLY');
}

/** Number of PRO users whose subscription is billed every four months. */
export async function countFourMonthProUsers(
  prisma: PrismaService
): Promise<number> {
  return countProUsersOnPlan(prisma, 'FOUR_MONTH');
}

/** MRR and ARR for `proUsers` PRO users, at the SystemConfig prices. */
export async function getProMrr(
  prisma: PrismaService,
  affiliateConfig: AffiliateConfigService,
  proUsers: number
): Promise<MrrResult> {
  const [
    annualProUsers,
    fourMonthProUsers,
    monthlyPriceUsd,
    annualPriceUsd,
    fourMonthPriceUsd,
  ] = await Promise.all([
    countAnnualProUsers(prisma),
    countFourMonthProUsers(prisma),
    affiliateConfig.getBasePriceUsd(),
    affiliateConfig.getAnnualPriceUsd(),
    affiliateConfig.getFourMonthPriceUsd(),
  ]);
  const annual = Math.min(annualProUsers, proUsers);
  const fourMonth = Math.min(fourMonthProUsers, Math.max(0, proUsers - annual));
  return computeMrr({
    monthlyProUsers: Math.max(0, proUsers - annual - fourMonth),
    annualProUsers: annual,
    fourMonthProUsers: fourMonth,
    monthlyPriceUsd,
    annualPriceUsd,
    fourMonthPriceUsd,
  });
}
