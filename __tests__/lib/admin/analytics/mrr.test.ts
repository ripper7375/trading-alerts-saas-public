/**
 * MRR weights each PRO subscriber by billing interval: the monthly price,
 * or the annual price / 12.
 */

import { computeMrr } from '@/lib/admin/analytics/mrr';

describe('computeMrr', () => {
  it('counts monthly subscribers at the monthly price', () => {
    expect(
      computeMrr({
        monthlyProUsers: 10,
        annualProUsers: 0,
        monthlyPriceUsd: 29,
        annualPriceUsd: 290,
      })
    ).toMatchObject({ mrr: 290, arr: 3480 });
  });

  it('counts annual subscribers at the annual price / 12', () => {
    expect(
      computeMrr({
        monthlyProUsers: 0,
        annualProUsers: 12,
        monthlyPriceUsd: 29,
        annualPriceUsd: 290,
      })
    ).toMatchObject({ mrr: 290, arr: 3480 });
  });

  it('adds both groups', () => {
    const result = computeMrr({
      monthlyProUsers: 7,
      annualProUsers: 3,
      monthlyPriceUsd: 29,
      annualPriceUsd: 290,
    });
    expect(result.mrr).toBe(275.5);
    expect(result.arr).toBe(3306);
  });

  it('returns zero when there are no PRO users', () => {
    expect(
      computeMrr({
        monthlyProUsers: 0,
        annualProUsers: 0,
        monthlyPriceUsd: 29,
        annualPriceUsd: 290,
      })
    ).toMatchObject({ mrr: 0, arr: 0 });
  });
  it('counts a four-month subscriber at the four-month price / 4 (WP-A1)', () => {
    expect(
      computeMrr({
        monthlyProUsers: 0,
        annualProUsers: 0,
        fourMonthProUsers: 1,
        monthlyPriceUsd: 29,
        annualPriceUsd: 290,
        fourMonthPriceUsd: 80,
      })
    ).toMatchObject({ mrr: 20, arr: 240, fourMonthProUsers: 1 });
  });

  it('adds the three groups', () => {
    const result = computeMrr({
      monthlyProUsers: 7,
      annualProUsers: 3,
      fourMonthProUsers: 5,
      monthlyPriceUsd: 29,
      annualPriceUsd: 290,
      fourMonthPriceUsd: 80,
    });
    expect(result.mrr).toBe(375.5);
  });

  it('a result without four-month subscribers is what it was before', () => {
    const result = computeMrr({
      monthlyProUsers: 7,
      annualProUsers: 3,
      monthlyPriceUsd: 29,
      annualPriceUsd: 290,
    });
    expect(result).toMatchObject({ mrr: 275.5, fourMonthProUsers: 0 });
  });
});
