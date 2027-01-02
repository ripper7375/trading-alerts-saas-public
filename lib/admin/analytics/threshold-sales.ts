/**
 * Trailing-12-month sales per tax jurisdiction, from every source: Stripe
 * invoices, and the sales that never produce one (bank transfer and dLocal,
 * recorded in `Payment`). Used by the Regional dashboard and by the VAT
 * threshold alert.
 *
 * Each country is counted twice: in USD, for the revenue figures, and in the
 * threshold's own currency. Money received in that currency counts as it was
 * received. The rest is converted at the current rate plus a margin, so a
 * warning comes early rather than late. This is an early warning only: the
 * figures for a tax return follow the rate rules of each country.
 *
 * @module lib/admin/analytics/threshold-sales
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';
import { getUsdRateTable } from '@/lib/fx/usd-rates';

import { JURISDICTIONS, OTHERS_ISO } from './jurisdictions';

/** Added to every converted amount. */
export const FX_SAFETY_MARGIN = 0.05;

export interface SalesRow {
  jurisdiction_iso: string;
  currency: string | null;
  amount_usd: number | null;
  /** What was received in `currency`, where that is recorded. */
  amount_local: number | null;
}

export interface JurisdictionSales {
  usd: number;
  /** In the threshold's currency, margin included on converted amounts. */
  local: number;
  /** Units of that currency per 1 USD used for converting. */
  rate: number;
  rateSource: 'live' | 'fixed';
}

/** A row as the query returns it: still by country, not yet by jurisdiction. */
type CountrySalesRow = Omit<SalesRow, 'jurisdiction_iso'> & {
  country: string | null;
};

/** The jurisdiction a country's sales count toward; the same grouping as `jurisdictionCaseSql`. */
function jurisdictionIsoFor(country: string | null): string {
  const code = (country ?? '').toUpperCase();
  return (
    JURISDICTIONS.find((j) => j.countryCodesInGroup.includes(code))?.iso ??
    OTHERS_ISO
  );
}

interface RateTable {
  provider?: string;
  rates: Record<string, number>;
}

function rateFor(
  iso: string,
  table: RateTable | null
): { currency: string; rate: number; rateSource: 'live' | 'fixed' } {
  const jurisdiction = JURISDICTIONS.find((j) => j.iso === iso);
  // Countries without a row of their own have no threshold to compare with.
  if (!jurisdiction) return { currency: 'USD', rate: 1, rateSource: 'fixed' };

  const currency = jurisdiction.thresholdCurrency;
  const live =
    table && table.provider !== 'fixed' ? table.rates[currency] : undefined;
  return live && live > 0
    ? { currency, rate: live, rateSource: 'live' }
    : { currency, rate: jurisdiction.approxUsdFxRate, rateSource: 'fixed' };
}

export function toThresholdSales(
  rows: SalesRow[],
  table: RateTable | null
): Map<string, JurisdictionSales> {
  const sales = new Map<string, JurisdictionSales>();

  for (const row of rows) {
    const iso = row.jurisdiction_iso;
    const { currency, rate, rateSource } = rateFor(iso, table);
    const entry = sales.get(iso) ?? { usd: 0, local: 0, rate, rateSource };
    const usd = row.amount_usd ?? 0;

    entry.usd += usd;
    if (row.currency === currency) {
      entry.local += row.amount_local ?? usd;
    } else {
      entry.local +=
        usd * rate * (currency === 'USD' ? 1 : 1 + FX_SAFETY_MARGIN);
    }
    sales.set(iso, entry);
  }

  return sales;
}

export async function getThresholdSalesByIso(): Promise<
  Map<string, JurisdictionSales>
> {
  const [rows, table] = await Promise.all([
    // A constant statement: the jurisdiction grouping happens below, not in SQL.
    prisma.$queryRawUnsafe<CountrySalesRow[]>(`
    WITH unified_sales AS (
      SELECT "taxCountry" AS country, "currency" AS currency,
        "amountTotal"::float8 AS amount_usd, NULL::float8 AS amount_local
      FROM "Invoice"
      WHERE "paidAt" IS NOT NULL AND "paidAt" >= NOW() - INTERVAL '12 months'
      UNION ALL
      SELECT "country", "currency",
        "amountUSD"::float8 AS amount_usd, "amount"::float8 AS amount_local
      FROM "Payment"
      WHERE "provider" IN ('DLOCAL', 'BANK_TRANSFER', 'REMITTANCE_AGENT') AND "status" = 'COMPLETED'
        AND COALESCE("paidAt", "createdAt") >= NOW() - INTERVAL '12 months'
    )
    SELECT
      UPPER(country) AS country,
      UPPER(currency) AS currency,
      SUM(amount_usd)::float8 AS amount_usd,
      SUM(amount_local)::float8 AS amount_local
    FROM unified_sales
    GROUP BY 1, 2
  `),
    // Without a rate table the fixed rates still give a warning.
    Promise.resolve(getUsdRateTable()).catch(() => null),
  ]);

  return toThresholdSales(
    rows.map(({ country, ...row }) => ({
      ...row,
      jurisdiction_iso: jurisdictionIsoFor(country),
    })),
    table ?? null
  );
}
