/**
 * Reseller Milestone 4 (decision D5): CONFIRMED wholesale settlements are Company Total Revenue.
 * The BI queries are raw SQL and no database runs here, so the text is what is checked (the same
 * approach as transfer-revenue.test.ts); the aggregation around the SQL is run against mocked rows.
 *
 *  - `revenue.ts` unions CONFIRMED `ResellerSettlement` rows into `unified_sales` in BOTH queries
 *    (monthly and quarterly), using the cash actually received and dating them by `paidAt`;
 *  - REFUNDED, PENDING_VERIFICATION, NEEDS_REVIEW and REJECTED settlements are never counted;
 *  - the VAT-threshold and user analytics do not see them (pending tax counsel);
 *  - ARPPU excludes the wholesale cash (a reseller is not a paying subscriber).
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

const read = (file: string): string =>
  readFileSync(resolve(__dirname, '../../../..', file), 'utf8').replace(
    /\r\n/g,
    '\n'
  );

const revenue = read('lib/admin/analytics/revenue.ts');
const queries =
  revenue.match(/prisma\.\$queryRaw<[\s\S]*?`\s*,?\s*(?=prisma|\]\))/g) ?? [];

describe('lib/admin/analytics/revenue.ts SQL', () => {
  it('has the monthly and the quarterly query', () => {
    expect(queries).toHaveLength(2);
  });

  it.each([0, 1])(
    'query %i unions the CONFIRMED settlements, dated by paidAt',
    (i) => {
      const sql = queries[i]!;
      expect(sql).toContain('FROM "ResellerSettlement"');
      expect(sql).toMatch(
        /WHERE "status" = 'CONFIRMED' AND "paidAt" IS NOT NULL/
      );
      expect(sql).toContain(
        'COALESCE("amountReceivedUsd", "totalAmountUsd")::float8 AS amount_usd'
      );
      expect(sql).toMatch(/SELECT "paidAt" AS txn_date,/);
    }
  );

  it.each([0, 1])(
    'query %i never counts a settlement that was not received or was refunded',
    (i) => {
      const sql = queries[i]!;
      const settlementPart = sql.slice(
        sql.indexOf('FROM "ResellerSettlement"')
      );
      const where = /WHERE[^)]*/.exec(settlementPart)?.[0] ?? '';
      expect(where).toContain("'CONFIRMED'");
      for (const status of [
        'REFUNDED',
        'PENDING_VERIFICATION',
        'NEEDS_REVIEW',
        'REJECTED',
      ]) {
        expect(sql).not.toContain(`'${status}'`);
      }
    }
  );

  it('still counts Stripe invoices, dLocal, bank transfers and remittance payments', () => {
    expect(revenue.match(/FROM "Invoice"/g)).toHaveLength(2);
    expect(
      revenue.match(
        /"provider" IN \('DLOCAL', 'BANK_TRANSFER', 'REMITTANCE_AGENT'\)/g
      )
    ).toHaveLength(2);
  });

  it('keeps the settlements out of the VAT surveillance and user analytics', () => {
    expect(read('lib/admin/analytics/threshold-sales.ts')).not.toMatch(
      /ResellerSettlement/
    );
    expect(read('lib/admin/analytics/users.ts')).not.toMatch(
      /ResellerSettlement/
    );
  });

  it('tracks the wholesale part of the monthly sales, for the ARPPU split', () => {
    expect(queries[0]).toContain('AS reseller_usd');
    expect(queries[0]).toContain('SUM(reseller_usd)::float8 AS reseller_sales');
  });
});

describe('getRevenueAnalytics aggregation', () => {
  const mockQueryRaw = jest.fn();
  jest.mock('server-only', () => ({}));
  jest.mock('next/cache', () => ({
    unstable_cache: (fn: unknown) => fn,
  }));
  jest.mock('@/lib/db/prisma', () => ({
    prisma: { $queryRaw: (...a: unknown[]) => mockQueryRaw(...a) },
  }));
  jest.mock('@/lib/admin/analytics/mrr', () => ({
    getProMrr: jest.fn().mockResolvedValue({ mrr: 0, arr: 0, payingUsers: 10 }),
  }));

  it('reports the wholesale cash inside the month and leaves it out of ARPPU', async () => {
    const month = new Date('2026-12-01T00:00:00.000Z');
    mockQueryRaw
      .mockResolvedValueOnce([
        {
          month_date: month,
          current_revenue: 1_400,
          reseller_revenue: 400,
          transaction_count: 12,
          prev_month_revenue: null,
          prev_year_revenue: null,
        },
      ])
      .mockResolvedValueOnce([]);
    const { getRevenueAnalytics } = await import(
      '@/lib/admin/analytics/revenue'
    );
    const data = await getRevenueAnalytics('6M');

    expect(data.summary.currentMonthSales).toBe(1_400); // company total revenue includes it
    expect(data.summary.currentMonthResellerWholesale).toBe(400);
    expect(data.summary.arppu).toBe(100); // (1400 - 400) / 10 paying subscribers
    expect(data.monthlyTrailing[0]).toMatchObject({
      revenueUsd: 1_400,
      resellerWholesaleUsd: 400,
    });
  });
});
