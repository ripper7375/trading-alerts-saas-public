import {
  formatAddedAmount,
  formatDuration,
  formatSegments,
} from '@/components/usage/pro-countdown-format';
import { formatCount } from '@/lib/ads/preview-format';

const B = { months: 3, days: 18, hours: 12, minutes: 15, seconds: 42 };
const zeros = { months: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };

describe('formatSegments', () => {
  it('en-US segments', () => {
    const segments = formatSegments('en-US', B);
    expect(segments.map((s) => s.unit)).toEqual([
      'month',
      'day',
      'hour',
      'minute',
      'second',
    ]);
    expect(segments.map((s) => s.digits)).toEqual([
      '3',
      '18',
      '12',
      '15',
      '42',
    ]);
    expect(segments.map((s) => s.label)).toEqual([
      'months',
      'days',
      'hours',
      'minutes',
      'seconds',
    ]);
    expect(segments.every((s) => !s.dim)).toBe(true);
  });

  it('uses the singular label for 1', () => {
    expect(formatSegments('en-US', { ...B, months: 1 })[0].label).toBe('month');
  });

  it('dims leading zero segments only', () => {
    const dims = (b: typeof B) => formatSegments('en-US', b).map((s) => s.dim);
    expect(
      dims({ months: 0, days: 27, hours: 23, minutes: 59, seconds: 59 })
    ).toEqual([true, false, false, false, false]);
    expect(
      dims({ months: 0, days: 0, hours: 0, minutes: 5, seconds: 3 })
    ).toEqual([true, true, true, false, false]);
    expect(dims(zeros)).toEqual([true, true, true, true, true]);
  });

  it('th and ar take their labels from Intl', () => {
    const th = formatSegments('th', B);
    expect(th[0].label).toMatch(/[\u0E00-\u0E7F]/);
    const ar = formatSegments('ar', B);
    expect(ar.map((s) => s.label)).not.toContain('months');
    expect(ar[0].digits).toBe(formatCount('ar', 3));
  });
});

describe('formatDuration', () => {
  it('en-US drops leading zero units and the seconds', () => {
    expect(formatDuration('en-US', B)).toBe(
      '3 months, 18 days, 12 hours, and 15 minutes'
    );
    expect(
      formatDuration('en-US', {
        months: 0,
        days: 27,
        hours: 23,
        minutes: 59,
        seconds: 59,
      })
    ).toBe('27 days, 23 hours, and 59 minutes');
  });

  it('keeps the seconds when nothing else is left', () => {
    expect(
      formatDuration('en-US', {
        months: 0,
        days: 0,
        hours: 0,
        minutes: 0,
        seconds: 30,
      })
    ).toBe('30 seconds');
    expect(formatDuration('en-US', zeros)).toBe('0 seconds');
  });
});

describe('formatAddedAmount', () => {
  it('en-US', () => {
    expect(formatAddedAmount('en-US', { unit: 'day', value: 30 })).toBe(
      '30 days'
    );
    expect(formatAddedAmount('en-US', { unit: 'day', value: 1 })).toBe('1 day');
    expect(formatAddedAmount('en-US', { unit: 'hour', value: 5 })).toBe(
      '5 hours'
    );
  });
});
