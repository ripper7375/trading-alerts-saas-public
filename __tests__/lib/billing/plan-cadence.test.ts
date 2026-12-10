/**
 * plan-cadence: the one table of PRO billing cadences, byte-copied into the
 * money-service. Four-month is a card cadence (WP-A1).
 */

import { readFileSync } from 'fs';
import { join } from 'path';

import {
  addCalendarMonths,
  cadenceForPeriod,
  cadenceForPlanType,
  cadenceForRecurring,
  PLAN_CADENCES,
  planTypeForRecurring,
  resolveCheckoutPeriod,
} from '@/lib/billing/plan-cadence';
import { isPricingV2Enabled } from '@/lib/billing/pricing-flag';
import * as moneyServiceCadence from '../../../money-service/src/stripe/plan-cadence';

describe('planTypeForRecurring', () => {
  it.each([
    ['month', 1, 'MONTHLY'],
    ['month', 4, 'FOUR_MONTH'],
    ['year', 1, 'YEARLY'],
  ])('%s x %i is %s', (interval, count, expected) => {
    expect(planTypeForRecurring(interval, count)).toBe(expected);
  });

  it('treats a missing interval_count as 1', () => {
    expect(planTypeForRecurring('month')).toBe('MONTHLY');
    expect(planTypeForRecurring('year', null)).toBe('YEARLY');
  });

  it.each([
    ['month', 2],
    ['month', 3],
    ['month', 12],
    ['year', 2],
    ['week', 1],
    ['day', 3],
    [null, 1],
    [undefined, 1],
  ])('%s x %s is not a PRO cadence', (interval, count) => {
    expect(planTypeForRecurring(interval, count)).toBeNull();
  });
});

describe('the cadence table', () => {
  it('covers each cadence once, with the months it bills', () => {
    expect(PLAN_CADENCES.map((c) => [c.planType, c.months])).toEqual([
      ['MONTHLY', 1],
      ['FOUR_MONTH', 4],
      ['YEARLY', 12],
    ]);
  });

  it('names a SystemConfig key per cadence and no price', () => {
    expect(PLAN_CADENCES.map((c) => c.configKey)).toEqual([
      'affiliate_base_price',
      'affiliate_four_month_price',
      'affiliate_annual_price',
    ]);
    expect(JSON.stringify(PLAN_CADENCES)).not.toMatch(/\d{2,}\.\d{2}/);
  });

  it('finds a cadence by period word and by stored plan type', () => {
    expect(cadenceForPeriod('four_month')?.planType).toBe('FOUR_MONTH');
    expect(cadenceForPeriod('three_day')).toBeNull();
    expect(cadenceForPeriod(undefined)).toBeNull();
    expect(cadenceForPlanType('YEARLY')?.months).toBe(12);
    expect(cadenceForPlanType('THREE_DAY')).toBeNull();
    expect(cadenceForRecurring('month', 4)?.period).toBe('four_month');
  });
});

describe('addCalendarMonths', () => {
  const at = (iso: string) => new Date(`${iso}T10:00:00.000Z`);
  it('adds whole months', () => {
    expect(addCalendarMonths(at('2026-12-09'), 4).toISOString()).toBe(
      '2027-04-09T10:00:00.000Z'
    );
    expect(addCalendarMonths(at('2026-12-09'), 12).toISOString()).toBe(
      '2027-12-09T10:00:00.000Z'
    );
  });
  it('clamps to the last day of a shorter month', () => {
    expect(addCalendarMonths(at('2026-10-31'), 4).toISOString()).toBe(
      '2027-02-28T10:00:00.000Z'
    );
    expect(addCalendarMonths(at('2027-10-31'), 4).toISOString()).toBe(
      '2028-02-29T10:00:00.000Z'
    );
  });
  it('does not change its argument', () => {
    const d = at('2026-12-09');
    addCalendarMonths(d, 4);
    expect(d.toISOString()).toBe('2026-12-09T10:00:00.000Z');
  });
});

describe('resolveCheckoutPeriod (WP-A2)', () => {
  it("flag off: today's rule, yearly or else monthly (four_month is not honoured)", () => {
    expect(resolveCheckoutPeriod('yearly', false)).toBe('yearly');
    expect(resolveCheckoutPeriod('monthly', false)).toBe('monthly');
    expect(resolveCheckoutPeriod('four_month', false)).toBe('monthly');
    expect(resolveCheckoutPeriod(undefined, false)).toBe('monthly');
    expect(resolveCheckoutPeriod('three_day', false)).toBe('monthly');
  });

  it('flag on: four_month and yearly only', () => {
    expect(resolveCheckoutPeriod('four_month', true)).toBe('four_month');
    expect(resolveCheckoutPeriod('yearly', true)).toBe('yearly');
  });

  it.each([
    ['monthly'],
    ['three_day'],
    [undefined],
    [null],
    [''],
    ['weekly'],
    [4],
  ])('flag on: %p is not available', (requested) => {
    expect(resolveCheckoutPeriod(requested, true)).toBeNull();
  });
});

describe('isPricingV2Enabled (WP-A2)', () => {
  it('is on only for the exact word true', () => {
    expect(isPricingV2Enabled({ PRICING_V2_ENABLED: 'true' })).toBe(true);
    for (const v of [undefined, '', 'false', 'TRUE', '1', 'yes']) {
      expect(isPricingV2Enabled({ PRICING_V2_ENABLED: v })).toBe(false);
    }
    expect(isPricingV2Enabled({})).toBe(false);
  });

  it('reads process.env by default, off when unset', () => {
    const saved = process.env['PRICING_V2_ENABLED'];
    delete process.env['PRICING_V2_ENABLED'];
    expect(isPricingV2Enabled()).toBe(false);
    process.env['PRICING_V2_ENABLED'] = 'true';
    expect(isPricingV2Enabled()).toBe(true);
    if (saved === undefined) delete process.env['PRICING_V2_ENABLED'];
    else process.env['PRICING_V2_ENABLED'] = saved;
  });
});

describe('the money-service copy', () => {
  const read = (p: string) =>
    readFileSync(join(__dirname, '../../..', p), 'utf8').replace(/\r\n/g, '\n');

  it('is byte-identical to the monolith file', () => {
    expect(read('money-service/src/stripe/plan-cadence.ts')).toBe(
      read('lib/billing/plan-cadence.ts')
    );
  });

  it('the pricing flag is byte-identical too', () => {
    expect(read('money-service/src/stripe/pricing-flag.ts')).toBe(
      read('lib/billing/pricing-flag.ts')
    );
  });

  it('answers the same', () => {
    expect(moneyServiceCadence.planTypeForRecurring('month', 4)).toBe(
      'FOUR_MONTH'
    );
    expect(moneyServiceCadence.PLAN_CADENCES).toEqual(PLAN_CADENCES);
  });
});
