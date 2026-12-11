/**
 * What a visitor may buy and what to show for it (WP-A3): follows the server's
 * `publicPlans`; the yearly saving is computed from the live prices.
 */

import { buildPublicPlans, periodFromQuery } from '@/lib/billing/public-plans';

describe('buildPublicPlans: server flag off (today)', () => {
  const plans = buildPublicPlans({
    publicPlans: ['monthly', 'yearly'],
    regularPrice: 30,
    fourMonthPrice: 80,
    annualPrice: 300,
  });

  it('offers monthly and yearly, monthly preselected', () => {
    expect(plans.periods).toEqual(['monthly', 'yearly']);
    expect(plans.pricingV2).toBe(false);
    expect(plans.defaultPeriod).toBe('monthly');
  });

  it('measures the yearly saving against twelve months', () => {
    expect(plans.yearlySavingsPercent).toBe(17); // 1 - 300 / 360
  });

  it('reads an absent list (loading, or an older server) as today', () => {
    for (const publicPlans of [undefined, null, []]) {
      const p = buildPublicPlans({
        publicPlans,
        regularPrice: 30,
        annualPrice: 300,
      });
      expect(p.periods).toEqual(['monthly', 'yearly']);
      expect(p.pricingV2).toBe(false);
    }
  });
});

describe('buildPublicPlans: server flag on', () => {
  const build = (annualPrice: number, fourMonthPrice = 80) =>
    buildPublicPlans({
      publicPlans: ['four_month', 'yearly'],
      regularPrice: 29,
      fourMonthPrice,
      annualPrice,
    });

  it('offers four-month and yearly, four-month preselected', () => {
    const plans = build(200);
    expect(plans.periods).toEqual(['four_month', 'yearly']);
    expect(plans.pricingV2).toBe(true);
    expect(plans.defaultPeriod).toBe('four_month');
  });

  it('prices each period from the live SystemConfig values', () => {
    const plans = build(200, 95);
    expect(plans.priceOf('four_month')).toBe(95);
    expect(plans.priceOf('yearly')).toBe(200);
    expect(plans.priceOf('monthly')).toBe(29);
    expect(plans.perMonthOf('four_month')).toBe(23.75);
    expect(plans.perMonthOf('yearly')).toBeCloseTo(16.6667, 3);
  });

  it('the yearly saving is against three four-month periods: 17% at 200, 50% at 120', () => {
    expect(build(200).yearlySavingsPercent).toBe(17); // 1 - 200 / 240
    expect(build(120).yearlySavingsPercent).toBe(50); // 1 - 120 / 240
  });

  it('shows no saving when yearly costs as much as or more than three four-month periods', () => {
    expect(build(240).yearlySavingsPercent).toBe(0);
    expect(build(290).yearlySavingsPercent).toBe(0);
  });

  it('never divides by zero while the four-month price is unknown', () => {
    const plans = buildPublicPlans({
      publicPlans: ['four_month', 'yearly'],
      regularPrice: 29,
      annualPrice: 200,
    });
    expect(plans.yearlySavingsPercent).toBe(0);
  });
});

describe('periodFromQuery', () => {
  it('accepts the three period words only', () => {
    expect(periodFromQuery('four_month')).toBe('four_month');
    expect(periodFromQuery('yearly')).toBe('yearly');
    expect(periodFromQuery('monthly')).toBe('monthly');
    expect(periodFromQuery('three_day')).toBeNull();
    expect(periodFromQuery('')).toBeNull();
    expect(periodFromQuery(null)).toBeNull();
  });
});
