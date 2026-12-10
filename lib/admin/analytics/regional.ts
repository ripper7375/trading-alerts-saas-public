/**
 * BI Dashboard 3 -- Regional Markets & Multi-Jurisdiction Tax Surveillance
 * Metrics #13-#19: country rankings (users/FREE/PRO/sales), VAT/tax
 * threshold surveillance, and all-user/PRO-user market-share donuts.
 *
 * Country resolution (no `User.country` field exists): two-tier priority
 * per user -- most recent `Invoice.taxCountry` (covers Stripe-billed PRO
 * users) falling back to most recent `user_sessions.country`, the country
 * the platform reports when a device session is started or refreshed
 * (lib/auth/user-active.ts, lib/auth/session-tracker.ts). Sessions from
 * before that was recorded have none, and neither does an account that
 * never signed in: both render under "Other Countries".
 *
 * User counts and shares leave out deleted accounts (`User.deletedAt`; the
 * row stays after a soft delete). Sales figures keep their payments: a sale
 * still counts toward a registration threshold.
 *
 * Metrics #16 (country revenue) and #17 (VAT/tax surveillance) share one
 * source, `getThresholdSalesByIso()`: Stripe invoices plus bank-transfer
 * and dLocal payments. A registration threshold counts a country's sales
 * however they were paid, so no payment channel may be left out.
 *
 * @module lib/admin/analytics/regional
 */

import 'server-only';

import { unstable_cache } from 'next/cache';

import { prisma } from '@/lib/db/prisma';
import {
  JURISDICTIONS,
  OTHERS_ISO,
  OTHERS_NAME,
  jurisdictionCaseSql,
  classifyAlertLevel,
  type AlertLevel,
} from './jurisdictions';
import { round2 } from './date-windows';
import { getThresholdSalesByIso } from './threshold-sales';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface RegionalAnalyticsResponse {
  countryRankings: Array<{
    rank: number;
    countryName: string;
    isoCode: string;
    totalUsers: number;
    allUsersSharePct: number;
    freeUsers: number;
    proUsers: number;
    proUsersSharePct: number;
    trailing12mSalesUsd: number;
    salesSharePct: number;
  }>;
  taxSurveillance: Array<{
    countryName: string;
    isoCode: string;
    trailing12mSalesUsd: number;
    fxRate: number;
    approxLocalSales: number | null;
    statutoryThreshold: number | null;
    statutoryThresholdCurrency: string;
    utilizationPct: number | null;
    alertLevel: AlertLevel;
  }>;
  donutMarketShare: {
    allUsers: Array<{
      country: string;
      iso: string;
      count: number;
      percentage: number;
    }>;
    proUsers: Array<{
      country: string;
      iso: string;
      count: number;
      percentage: number;
    }>;
  };
}

interface UserCountRow {
  jurisdiction_iso: string;
  total_users: number;
  free_users: number;
  pro_users: number;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// QUERY
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

async function fetchRegionalAnalytics(): Promise<RegionalAnalyticsResponse> {
  const resolvedCountryCase = jurisdictionCaseSql('resolved_country');

  const [userCountRows, salesByIso] = await Promise.all([
    prisma.$queryRawUnsafe<UserCountRow[]>(`
      WITH latest_invoice_country AS (
        SELECT DISTINCT ON ("userId") "userId", "taxCountry" AS country
        FROM "Invoice"
        WHERE "paidAt" IS NOT NULL
        ORDER BY "userId", "paidAt" DESC
      ),
      latest_session_country AS (
        SELECT DISTINCT ON ("userId") "userId", "country"
        FROM "user_sessions"
        WHERE "country" IS NOT NULL
        ORDER BY "userId", "lastActiveAt" DESC
      ),
      user_country AS (
        SELECT
          u.id AS "userId",
          u.tier,
          COALESCE(li.country, ls.country) AS resolved_country
        FROM "User" u
        LEFT JOIN latest_invoice_country li ON li."userId" = u.id
        LEFT JOIN latest_session_country ls ON ls."userId" = u.id
        WHERE u."deletedAt" IS NULL
      )
      SELECT
        ${resolvedCountryCase} AS jurisdiction_iso,
        COUNT(*)::int AS total_users,
        COUNT(*) FILTER (WHERE tier = 'FREE')::int AS free_users,
        COUNT(*) FILTER (WHERE tier = 'PRO')::int AS pro_users
      FROM user_country
      GROUP BY jurisdiction_iso
    `),
    getThresholdSalesByIso(),
  ]);

  const userCountByIso = new Map(
    userCountRows.map((r) => [r.jurisdiction_iso, r])
  );
  const allIsoCodes = [...JURISDICTIONS.map((j) => j.iso), OTHERS_ISO];

  const rankingRowsUnsorted = allIsoCodes.map((iso) => {
    const jurisdiction = JURISDICTIONS.find((j) => j.iso === iso);
    const counts = userCountByIso.get(iso);
    return {
      countryName: jurisdiction?.name ?? OTHERS_NAME,
      isoCode: iso,
      totalUsers: counts?.total_users ?? 0,
      freeUsers: counts?.free_users ?? 0,
      proUsers: counts?.pro_users ?? 0,
      trailing12mSalesUsd: round2(salesByIso.get(iso)?.usd ?? 0),
    };
  });

  const globalTotalUsers = rankingRowsUnsorted.reduce(
    (sum, r) => sum + r.totalUsers,
    0
  );
  const globalProUsers = rankingRowsUnsorted.reduce(
    (sum, r) => sum + r.proUsers,
    0
  );
  const globalSales = rankingRowsUnsorted.reduce(
    (sum, r) => sum + r.trailing12mSalesUsd,
    0
  );

  const countryRankings = rankingRowsUnsorted
    .map((r) => ({
      ...r,
      allUsersSharePct:
        globalTotalUsers > 0
          ? round2((r.totalUsers / globalTotalUsers) * 100)
          : 0,
      proUsersSharePct:
        globalProUsers > 0 ? round2((r.proUsers / globalProUsers) * 100) : 0,
      salesSharePct:
        globalSales > 0
          ? round2((r.trailing12mSalesUsd / globalSales) * 100)
          : 0,
    }))
    .sort((a, b) => b.totalUsers - a.totalUsers)
    .map((r, index) => ({ rank: index + 1, ...r }));

  const taxSurveillance = JURISDICTIONS.map((jurisdiction) => {
    const sales = salesByIso.get(jurisdiction.iso);
    const trailing12mSalesUsd = round2(sales?.usd ?? 0);
    const classification = classifyAlertLevel(
      jurisdiction,
      sales?.usd ?? 0,
      sales?.local ?? 0
    );
    return {
      countryName: jurisdiction.name,
      isoCode: jurisdiction.iso,
      trailing12mSalesUsd,
      fxRate: sales?.rate ?? jurisdiction.approxUsdFxRate,
      approxLocalSales:
        classification.approxLocalSales !== null
          ? round2(classification.approxLocalSales)
          : null,
      statutoryThreshold: jurisdiction.thresholdLocalAmount,
      statutoryThresholdCurrency: jurisdiction.thresholdCurrency,
      utilizationPct:
        classification.utilizationPct !== null
          ? round2(classification.utilizationPct)
          : null,
      alertLevel: classification.level,
    };
  });

  const donutAllUsers = countryRankings
    .filter((r) => r.isoCode !== OTHERS_ISO)
    .sort((a, b) => b.totalUsers - a.totalUsers)
    .map((r) => ({
      country: r.countryName,
      iso: r.isoCode,
      count: r.totalUsers,
      percentage: r.allUsersSharePct,
    }));
  const othersAllUsers = countryRankings.find((r) => r.isoCode === OTHERS_ISO)!;
  donutAllUsers.push({
    country: othersAllUsers.countryName,
    iso: othersAllUsers.isoCode,
    count: othersAllUsers.totalUsers,
    percentage: othersAllUsers.allUsersSharePct,
  });

  const donutProUsers = countryRankings
    .filter((r) => r.isoCode !== OTHERS_ISO)
    .sort((a, b) => b.proUsers - a.proUsers)
    .map((r) => ({
      country: r.countryName,
      iso: r.isoCode,
      count: r.proUsers,
      percentage: r.proUsersSharePct,
    }));
  const othersProUsers = countryRankings.find((r) => r.isoCode === OTHERS_ISO)!;
  donutProUsers.push({
    country: othersProUsers.countryName,
    iso: othersProUsers.isoCode,
    count: othersProUsers.proUsers,
    percentage: othersProUsers.proUsersSharePct,
  });

  return {
    countryRankings,
    taxSurveillance,
    donutMarketShare: {
      allUsers: donutAllUsers,
      proUsers: donutProUsers,
    },
  };
}

/**
 * Cached BI regional analytics getter -- shared by the API route and the
 * Server Component dashboard page.
 */
export const getRegionalAnalytics = unstable_cache(
  fetchRegionalAnalytics,
  ['admin-analytics-regional'],
  { revalidate: 300, tags: ['admin-analytics-regional'] }
);
