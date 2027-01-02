/**
 * BI Dashboard 2 -- Customer Base, Conversion Funnel & 6-Month Historical
 * Trajectory. Metrics #1-#6 (user/tier counts + MoM growth), #7 (Overall
 * Conversion Rate + 6M history), #12 (True Churn Rate + 6M history).
 *
 * True-churn definition note: a `Subscription.status = 'CANCELED'` (one L, per
 * the live enum) with an in-month `updatedAt` counts as churn ONLY when the
 * subscriber had paid money before. A card trial that was cancelled, or lapsed,
 * without a payment has a Subscription row too (the checkout writes it at the
 * start of the trial), so the paid-before test is what keeps trial drop-off out
 * of the rate, and out of its base. "Paid" is a card invoice above zero or a
 * completed transfer or dLocal payment.
 *
 * Funnel definitions: a trial start is a real `TrialGrant` (card or no-card, not
 * a duplicate-card trial that ended at once) in the month; free sample trials
 * (`path = 'sample_code'`) are their own series and are not in the trial starts
 * or the funnel total; a conversion is the
 * month of a user's FIRST payment, a trial or not, so a card trial counts when
 * its first invoice is paid and not when the checkout is completed. Staff (any
 * role but USER) and accounts marked staff or tester on their trial record are
 * left out of the funnel, the churn and the retention.
 *
 * The PRO share (`conversionRate`) is the share of accounts on the PRO TIER, which
 * includes people on a free trial; `payingProUsers` and `trialingProUsers` split
 * the current PRO count into those who pay and those who do not yet.
 *
 * The trailing window is fixed at 6 months (not timeframe-selectable) --
 * the "+6M History" is baked into Metrics #7/#12's own definitions, and
 * the prototype's DB2 tab has no timeframe selector, unlike DB1.
 *
 * @module lib/admin/analytics/users
 */

import 'server-only';

import { unstable_cache } from 'next/cache';

import { prisma } from '@/lib/db/prisma';
import { computePayingMrr, type PayingMrrDb } from './paying-mrr';
import { monthLabel, growthPct, round2 } from './date-windows';

const TRAILING_MONTHS = 6;

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface UsersAnalyticsResponse {
  summary: {
    totalUsers: number;
    freeUsers: number;
    /** Accounts on the PRO tier: paying subscribers AND people still on a free trial. */
    proUsers: number;
    /** PRO accounts that pay (see paying-mrr.ts). */
    payingProUsers: number;
    /** PRO accounts on a free trial: no revenue yet. */
    trialingProUsers: number;
    freePercentage: number;
    proPercentage: number;
    conversionRate: number;
    trueChurnRate: number;
    momGrowth: {
      totalUsersPct: number | null;
      freeUsersPct: number | null;
      proUsersPct: number | null;
    };
  };
  historicalTrajectory: Array<{
    month: string;
    monthLabel: string;
    totalUsersAtEnd: number;
    freeUsers: number;
    proUsers: number;
    trialStarts: number;
    /** Trials started with a free sample code; not part of `trialStarts`. */
    sampleTrialStarts: number;
    newConversions: number;
    conversionRatePct: number;
    activeStartSubs: number;
    churnedSubs: number;
    trueChurnRatePct: number;
  }>;
  funnelCohorts: {
    registeredSignups: number;
    trialsActivated: number;
    paidConversions: number;
    retainedAfter60Days: number;
  };
}

interface MonthlySeriesRow {
  month_start: Date;
  total_users_at_end: number;
  free_users: number;
  pro_users: number;
  trial_starts: number;
  sample_trial_starts: number;
  new_conversions: number;
  active_start_subs: number;
  churned_subs: number;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// QUERY
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function fetchUsersAnalytics(): Promise<UsersAnalyticsResponse> {
  const [rows, retainedRows, paying] = await Promise.all([
    prisma.$queryRaw<MonthlySeriesRow[]>`
      WITH monthly_series AS (
        SELECT generate_series(
          DATE_TRUNC('month', NOW()) - (INTERVAL '1 month' * ${TRAILING_MONTHS - 1}),
          DATE_TRUNC('month', NOW()),
          INTERVAL '1 month'
        ) AS month_start
      ),
      -- Ordinary users: staff (any role but USER) and accounts marked staff or
      -- tester on their trial record stay out of the funnel and the churn.
      ordinary AS (
        SELECT u.id FROM "User" u
        LEFT JOIN "TrialGrant" g ON g."userId" = u.id
        WHERE u.role = 'USER'
          AND (g.excluded IS NULL OR g.excluded NOT IN ('staff', 'tester'))
      ),
      -- Real money only: a paid card invoice above zero ($0 trial invoices do not
      -- count) and a completed transfer or dLocal payment, the same sources as revenue.
      paid_events AS (
        SELECT "userId", "paidAt" AS paid_at FROM "Invoice"
        WHERE "paidAt" IS NOT NULL AND "amountTotal" > 0
        UNION ALL
        SELECT "userId", COALESCE("paidAt", "createdAt") AS paid_at FROM "Payment"
        WHERE "provider" IN ('DLOCAL', 'BANK_TRANSFER', 'REMITTANCE_AGENT') AND "status" = 'COMPLETED'
          AND "amountUSD" > 0
      ),
      first_paid AS (
        SELECT pe."userId", MIN(pe.paid_at) AS first_paid_at
        FROM paid_events pe
        JOIN ordinary o ON o.id = pe."userId"
        GROUP BY pe."userId"
      )
      SELECT
        ms.month_start,
        (SELECT COUNT(u.id)::int FROM "User" u
          WHERE u."createdAt" < (ms.month_start + INTERVAL '1 month')) AS total_users_at_end,
        (SELECT COUNT(u.id)::int FROM "User" u
          WHERE u."createdAt" < (ms.month_start + INTERVAL '1 month') AND u.tier = 'FREE') AS free_users,
        (SELECT COUNT(u.id)::int FROM "User" u
          WHERE u."createdAt" < (ms.month_start + INTERVAL '1 month') AND u.tier = 'PRO') AS pro_users,
        (SELECT COUNT(g.id)::int FROM "TrialGrant" g
          JOIN ordinary o ON o.id = g."userId"
          WHERE g.excluded IS NULL AND g.path IN ('card', 'no_card')
            AND g."startedAt" >= ms.month_start
            AND g."startedAt" < (ms.month_start + INTERVAL '1 month')) AS trial_starts,
        (SELECT COUNT(g.id)::int FROM "TrialGrant" g
          JOIN ordinary o ON o.id = g."userId"
          WHERE g.excluded IS NULL AND g.path = 'sample_code'
            AND g."startedAt" >= ms.month_start
            AND g."startedAt" < (ms.month_start + INTERVAL '1 month')) AS sample_trial_starts,
        (SELECT COUNT(fp."userId")::int FROM first_paid fp
          WHERE fp.first_paid_at >= ms.month_start
            AND fp.first_paid_at < (ms.month_start + INTERVAL '1 month')) AS new_conversions,
        (SELECT COUNT(s.id)::int FROM "Subscription" s
          JOIN first_paid fp ON fp."userId" = s."userId"
          WHERE s."createdAt" < ms.month_start
            AND fp.first_paid_at < ms.month_start
            AND (s."status" = 'ACTIVE' OR s."updatedAt" >= ms.month_start)) AS active_start_subs,
        (SELECT COUNT(s.id)::int FROM "Subscription" s
          JOIN first_paid fp ON fp."userId" = s."userId"
          WHERE s."status" = 'CANCELED'
            AND fp.first_paid_at < (ms.month_start + INTERVAL '1 month')
            AND s."updatedAt" >= ms.month_start
            AND s."updatedAt" < (ms.month_start + INTERVAL '1 month')) AS churned_subs
      FROM monthly_series ms
      ORDER BY ms.month_start ASC
    `,
    // Retained-after-60-days cohort: PRO users whose trial converted more
    // than 60 days ago and are still PRO today (a simple point-in-time
    // retention proxy -- no dedicated retention-cohort table exists).
    // Still PRO 60 days or more after the first real payment.
    prisma.$queryRaw<{ retained: number }[]>`
      WITH ordinary AS (
        SELECT u.id FROM "User" u
        LEFT JOIN "TrialGrant" g ON g."userId" = u.id
        WHERE u.role = 'USER' AND u.tier = 'PRO'
          AND (g.excluded IS NULL OR g.excluded NOT IN ('staff', 'tester'))
      ),
      paid_events AS (
        SELECT "userId", "paidAt" AS paid_at FROM "Invoice"
        WHERE "paidAt" IS NOT NULL AND "amountTotal" > 0
        UNION ALL
        SELECT "userId", COALESCE("paidAt", "createdAt") AS paid_at FROM "Payment"
        WHERE "provider" IN ('DLOCAL', 'BANK_TRANSFER', 'REMITTANCE_AGENT') AND "status" = 'COMPLETED'
          AND "amountUSD" > 0
      )
      SELECT COUNT(*)::int AS retained FROM (
        SELECT pe."userId" FROM paid_events pe
        JOIN ordinary o ON o.id = pe."userId"
        GROUP BY pe."userId"
        HAVING MIN(pe.paid_at) <= NOW() - INTERVAL '60 days'
      ) kept
    `,
    computePayingMrr(prisma as unknown as PayingMrrDb),
  ]);

  const retainedAfter60Days = retainedRows[0]?.retained ?? 0;

  const historicalTrajectory = rows.map((row) => {
    const totalUsersAtEnd = row.total_users_at_end ?? 0;
    const freeUsers = row.free_users ?? 0;
    const proUsers = row.pro_users ?? 0;
    const activeStartSubs = row.active_start_subs ?? 0;
    const churnedSubs = row.churned_subs ?? 0;

    return {
      month: row.month_start.toISOString().slice(0, 7),
      monthLabel: monthLabel(row.month_start),
      totalUsersAtEnd,
      freeUsers,
      proUsers,
      trialStarts: row.trial_starts ?? 0,
      sampleTrialStarts: row.sample_trial_starts ?? 0,
      newConversions: row.new_conversions ?? 0,
      conversionRatePct:
        totalUsersAtEnd > 0 ? round2((proUsers / totalUsersAtEnd) * 100) : 0,
      activeStartSubs,
      churnedSubs,
      trueChurnRatePct:
        activeStartSubs > 0 ? round2((churnedSubs / activeStartSubs) * 100) : 0,
    };
  });

  const current = historicalTrajectory[historicalTrajectory.length - 1] ?? null;
  const previous =
    historicalTrajectory.length > 1
      ? historicalTrajectory[historicalTrajectory.length - 2]!
      : null;

  const totalUsers = current?.totalUsersAtEnd ?? 0;
  const freeUsers = current?.freeUsers ?? 0;
  const proUsers = current?.proUsers ?? 0;

  return {
    summary: {
      totalUsers,
      freeUsers,
      proUsers,
      payingProUsers: paying.payingUsers,
      trialingProUsers: paying.trialingUsers,
      freePercentage:
        totalUsers > 0 ? round2((freeUsers / totalUsers) * 100) : 0,
      proPercentage: totalUsers > 0 ? round2((proUsers / totalUsers) * 100) : 0,
      conversionRate: current?.conversionRatePct ?? 0,
      trueChurnRate: current?.trueChurnRatePct ?? 0,
      momGrowth: {
        totalUsersPct: growthPct(totalUsers, previous?.totalUsersAtEnd ?? null),
        freeUsersPct: growthPct(freeUsers, previous?.freeUsers ?? null),
        proUsersPct: growthPct(proUsers, previous?.proUsers ?? null),
      },
    },
    historicalTrajectory,
    funnelCohorts: {
      registeredSignups: totalUsers,
      trialsActivated: historicalTrajectory.reduce(
        (sum, r) => sum + r.trialStarts,
        0
      ),
      paidConversions: historicalTrajectory.reduce(
        (sum, r) => sum + r.newConversions,
        0
      ),
      retainedAfter60Days,
    },
  };
}

/**
 * Cached BI users analytics getter -- shared by the API route and the
 * Server Component dashboard page.
 */
export const getUsersAnalytics = unstable_cache(
  fetchUsersAnalytics,
  ['admin-analytics-users'],
  { revalidate: 300, tags: ['admin-analytics-users'] }
);
