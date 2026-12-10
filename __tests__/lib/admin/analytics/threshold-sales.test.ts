/**
 * The VAT threshold gauges must count every sale: Stripe invoices and the
 * sales that never produce one (bank transfer and dLocal, in `Payment`).
 */

jest.mock('next/cache', () => ({
  unstable_cache: <T>(fn: T): T => fn,
}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: { $queryRawUnsafe: jest.fn() },
}));

import { getRegionalAnalytics } from '@/lib/admin/analytics/regional';
import { prisma } from '@/lib/db/prisma';

const query = prisma.$queryRawUnsafe as unknown as jest.Mock;

describe('VAT threshold surveillance', () => {
  beforeEach(() => {
    query.mockImplementation((sql: string) => {
      // The view holds Stripe invoices only.
      if (sql.includes('v_country_trailing_12m_sales')) {
        return Promise.resolve([
          { jurisdiction_iso: 'TH', trailing_12m_sales: 80 },
        ]);
      }
      // Invoices plus the Payment rows (80 by card, 920 by transfer).
      if (sql.includes('unified_sales')) {
        return Promise.resolve([
          { jurisdiction_iso: 'TH', trailing_12m_sales: 1000 },
        ]);
      }
      return Promise.resolve([]);
    });
  });

  it('counts bank-transfer sales toward the Thai threshold', async () => {
    const { taxSurveillance } = await getRegionalAnalytics();

    const thailand = taxSurveillance.find((t) => t.isoCode === 'TH');
    expect(thailand?.trailing12mSalesUsd).toBe(1000);
  });
});
