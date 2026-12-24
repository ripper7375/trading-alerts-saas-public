/**
 * A figure that decides what a customer pays is the SystemConfig one or
 * nothing: a database that does not answer, or a row that is missing or
 * unreadable, stops the charge instead of using a code default.
 *
 * @jest-environment node
 */

const mockFindMany = jest.fn();

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    systemConfig: { findMany: (...args: unknown[]) => mockFindMany(...args) },
  },
}));

import {
  getAnnualPriceUsd,
  getBasePriceUsd,
  getDiscountPercent,
  getFourMonthPriceUsd,
  getThreeDayPriceUsd,
} from '@/lib/affiliate/db';
import { PriceUnavailableError } from '@/lib/billing/price-unavailable';

const GETTERS = [
  ['affiliate_base_price', getBasePriceUsd],
  ['affiliate_three_day_price', getThreeDayPriceUsd],
  ['affiliate_annual_price', getAnnualPriceUsd],
  ['affiliate_four_month_price', getFourMonthPriceUsd],
  ['affiliate_discount_percent', getDiscountPercent],
] as const;

beforeEach(() => {
  mockFindMany.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each(GETTERS)('%s', (key, getter) => {
  it('is the SystemConfig value', async () => {
    mockFindMany.mockResolvedValue([{ key, value: '42' }]);

    await expect(getter()).resolves.toBe(42);
  });

  it('is refused when the database does not answer', async () => {
    mockFindMany.mockRejectedValue(new Error('down'));

    await expect(getter()).rejects.toBeInstanceOf(PriceUnavailableError);
  });

  it.each([
    ['the row is missing', []],
    ['the row is empty', [{ key, value: '' }]],
    ['the row is not a number', [{ key, value: 'free' }]],
    ['the row is negative', [{ key, value: '-1' }]],
  ])('is refused when %s', async (_case, rows) => {
    mockFindMany.mockResolvedValue(rows);

    await expect(getter()).rejects.toBeInstanceOf(PriceUnavailableError);
  });
});

it('accepts a discount of 0 but not a price of 0', async () => {
  mockFindMany.mockResolvedValue([
    { key: 'affiliate_discount_percent', value: '0' },
    { key: 'affiliate_base_price', value: '0' },
  ]);

  await expect(getDiscountPercent()).resolves.toBe(0);
  await expect(getBasePriceUsd()).rejects.toBeInstanceOf(PriceUnavailableError);
});
