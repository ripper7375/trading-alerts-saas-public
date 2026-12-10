/**
 * The VAT threshold gauges must count every sale, in the threshold's own
 * currency: money received in that currency as it was received, the rest
 * converted at the current rate with a margin, so a warning comes early.
 */

jest.mock('next/cache', () => ({
  unstable_cache: <T>(fn: T): T => fn,
}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: { $queryRawUnsafe: jest.fn() },
}));
jest.mock('@/lib/fx/usd-rates', () => ({ getUsdRateTable: jest.fn() }));

import { getRegionalAnalytics } from '@/lib/admin/analytics/regional';
import {
  getThresholdSalesByIso,
  toThresholdSales,
  type SalesRow,
} from '@/lib/admin/analytics/threshold-sales';
import { prisma } from '@/lib/db/prisma';
import { getUsdRateTable } from '@/lib/fx/usd-rates';

const query = prisma.$queryRawUnsafe as unknown as jest.Mock;
const rateTable = getUsdRateTable as unknown as jest.Mock;

const live = {
  provider: 'currencybeacon' as const,
  rates: { USD: 1, THB: 34, MYR: 4 },
};

const card = (iso: string, usd: number): SalesRow => ({
  jurisdiction_iso: iso,
  currency: 'USD',
  amount_usd: usd,
  amount_local: null,
});
const transfer = (usd: number, thb: number): SalesRow => ({
  jurisdiction_iso: 'TH',
  currency: 'THB',
  amount_usd: usd,
  amount_local: thb,
});

// what the query returns: the country, before it is grouped into a jurisdiction
const byCountry = ({ jurisdiction_iso, ...row }: SalesRow) => ({
  ...row,
  country: jurisdiction_iso,
});

describe('toThresholdSales', () => {
  it('converts a dollar sale at the live rate plus 5 percent', () => {
    const th = toThresholdSales([card('TH', 100)], live).get('TH');

    expect(th).toMatchObject({ usd: 100, rate: 34, rateSource: 'live' });
    expect(th!.local).toBeCloseTo(100 * 34 * 1.05, 6);
  });

  it('counts money received in the local currency as received', () => {
    const th = toThresholdSales([transfer(80, 2700)], live).get('TH');

    expect(th).toMatchObject({ usd: 80, local: 2700 });
  });

  it('adds both kinds of sale together', () => {
    const th = toThresholdSales(
      [card('TH', 100), transfer(80, 2700)],
      live
    ).get('TH');

    expect(th!.usd).toBe(180);
    expect(th!.local).toBeCloseTo(100 * 34 * 1.05 + 2700, 6);
  });

  it('adds no margin where the threshold is in dollars', () => {
    const us = toThresholdSales([card('US', 100)], live).get('US');

    expect(us).toMatchObject({ usd: 100, local: 100, rate: 1 });
  });

  it('falls back to the fixed rate for a currency without a live one', () => {
    const tw = toThresholdSales([card('TW', 100)], live).get('TW');

    expect(tw!.rateSource).toBe('fixed');
    expect(tw!.local).toBeCloseTo(100 * tw!.rate * 1.05, 6);
  });

  it.each([
    ['no rate table', null],
    ['a table of fixed rates', { ...live, provider: 'fixed' as const }],
  ])('uses the fixed rate with %s', (_name, table) => {
    const th = toThresholdSales([card('TH', 100)], table).get('TH');

    expect(th).toMatchObject({ rateSource: 'fixed', rate: 33.11 });
  });

  it('keeps the dollar total of countries without a threshold row', () => {
    const rest = toThresholdSales([card('OTHERS', 100)], live).get('OTHERS');

    expect(rest!.usd).toBe(100);
  });
});

describe('VAT threshold surveillance', () => {
  beforeEach(() => {
    rateTable.mockResolvedValue(live);
    query.mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('unified_sales')
          ? [byCountry(card('TH', 100)), byCountry(transfer(80, 2700))]
          : []
      )
    );
  });

  it('groups the countries of the query into their jurisdictions', async () => {
    const sale = (country: string | null) => ({
      ...byCountry(card('', 100)),
      country,
    });
    query.mockResolvedValue([sale('de'), sale('FR'), sale('BR'), sale(null)]);

    const sales = await getThresholdSalesByIso();

    expect(sales.get('EU')!.usd).toBe(200);
    expect(sales.get('OTHERS')!.usd).toBe(200);
  });

  it('counts bank-transfer sales toward the Thai threshold', async () => {
    const { taxSurveillance } = await getRegionalAnalytics();

    const thailand = taxSurveillance.find((t) => t.isoCode === 'TH');
    expect(thailand).toMatchObject({ trailing12mSalesUsd: 180, fxRate: 34 });
    expect(thailand!.approxLocalSales).toBeCloseTo(100 * 34 * 1.05 + 2700, 2);
  });
});
