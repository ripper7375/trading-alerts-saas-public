/**
 * Trailing-12-month sales per tax jurisdiction, from every source: Stripe
 * invoices, and the sales that never produce one (bank transfer and dLocal,
 * recorded in `Payment`). Used by the Regional dashboard and by the VAT
 * threshold alert.
 *
 * @module lib/admin/analytics/threshold-sales
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { jurisdictionCaseSql } from './jurisdictions';

interface SalesRow {
  jurisdiction_iso: string;
  trailing_12m_sales: number | null;
}

export async function getTrailing12mSalesByIso(): Promise<Map<string, number>> {
  const rows = await prisma.$queryRawUnsafe<SalesRow[]>(`
    WITH unified_sales AS (
      SELECT "taxCountry" AS country, "amountTotal"::float8 AS amount_usd
      FROM "Invoice"
      WHERE "paidAt" IS NOT NULL AND "paidAt" >= NOW() - INTERVAL '12 months'
      UNION ALL
      SELECT "country", "amountUSD"::float8 AS amount_usd
      FROM "Payment"
      WHERE "provider" IN ('DLOCAL', 'BANK_TRANSFER') AND "status" = 'COMPLETED'
        AND COALESCE("paidAt", "createdAt") >= NOW() - INTERVAL '12 months'
    )
    SELECT
      ${jurisdictionCaseSql('country')} AS jurisdiction_iso,
      SUM(amount_usd)::float8 AS trailing_12m_sales
    FROM unified_sales
    GROUP BY jurisdiction_iso
  `);

  return new Map(
    rows.map((r) => [r.jurisdiction_iso, r.trailing_12m_sales ?? 0])
  );
}
