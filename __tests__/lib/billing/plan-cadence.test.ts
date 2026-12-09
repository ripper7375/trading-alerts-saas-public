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
} from '@/lib/billing/plan-cadence';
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

describe('the money-service copy', () => {
  const read = (p: string) =>
    readFileSync(join(__dirname, '../../..', p), 'utf8').replace(/\r\n/g, '\n');

  it('is byte-identical to the monolith file', () => {
    expect(read('money-service/src/stripe/plan-cadence.ts')).toBe(
      read('lib/billing/plan-cadence.ts')
    );
  });

  it('answers the same', () => {
    expect(moneyServiceCadence.planTypeForRecurring('month', 4)).toBe(
      'FOUR_MONTH'
    );
    expect(moneyServiceCadence.PLAN_CADENCES).toEqual(PLAN_CADENCES);
  });
});
