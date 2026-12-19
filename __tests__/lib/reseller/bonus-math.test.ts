/**
 * @jest-environment node
 */

/**
 * The View Bonus arithmetic and the business-day clock (Reseller Milestone 4). The same cases run
 * in money-service (`reseller-bonus.service.spec.ts`), which is the code that actually decides a
 * payable amount; this copy only feeds the console's preview.
 */

import { readFileSync } from 'fs';

import {
  centsToUsdString,
  computeBonusCents,
  previewBonusUsd,
  usdStringToCents,
} from '@/lib/reseller/bonus-math';
import { addBusinessDaysUtc } from '@/lib/reseller/business-days';

describe('usdStringToCents / centsToUsdString', () => {
  it.each([
    ['5.00', 500, '5.00'],
    ['5', 500, '5.00'],
    ['0.07', 7, '0.07'],
    ['0.7', 70, '0.70'],
    ['1234.56', 123_456, '1234.56'],
  ])('reads %s as %i cents without a float', (text, cents, back) => {
    expect(usdStringToCents(text)).toBe(cents);
    expect(centsToUsdString(cents)).toBe(back);
  });

  it.each(['', 'abc', '-1.00', '1.234', '1,000.00', '1e3', '5.00x'])(
    'refuses %p',
    (text) => {
      expect(usdStringToCents(text)).toBeNull();
    }
  );

  it('formats whole cents', () => {
    expect(centsToUsdString(0)).toBe('0.00');
    expect(centsToUsdString(5)).toBe('0.05');
    expect(centsToUsdString(5000)).toBe('50.00');
  });
});

describe('computeBonusCents', () => {
  const base = { rateCents: 500, capCents: 5000 };

  it('pays one rate per FULL 1,000 views', () => {
    expect(computeBonusCents({ ...base, verifiedOrganicViews: 999 })).toBe(0);
    expect(computeBonusCents({ ...base, verifiedOrganicViews: 1000 })).toBe(
      500
    );
    expect(computeBonusCents({ ...base, verifiedOrganicViews: 1999 })).toBe(
      500
    );
    expect(computeBonusCents({ ...base, verifiedOrganicViews: 7400 })).toBe(
      3500
    );
  });

  it('caps at the stamped cap', () => {
    expect(computeBonusCents({ ...base, verifiedOrganicViews: 10_000 })).toBe(
      5000
    );
    expect(
      computeBonusCents({ ...base, verifiedOrganicViews: 9_000_000 })
    ).toBe(5000);
  });

  it('is exact where float USD multiplication is not (3 x 0.07, 3 x 1.10)', () => {
    expect(
      computeBonusCents({
        verifiedOrganicViews: 3000,
        rateCents: 7,
        capCents: 999,
      })
    ).toBe(21);
    expect(
      computeBonusCents({
        verifiedOrganicViews: 3000,
        rateCents: 110,
        capCents: 9999,
      })
    ).toBe(330);
    expect(3 * 1.1).not.toBe(3.3); // the float product the cents arithmetic avoids
  });

  it('refuses negative or fractional views', () => {
    expect(() =>
      computeBonusCents({ ...base, verifiedOrganicViews: -1 })
    ).toThrow(RangeError);
    expect(() =>
      computeBonusCents({ ...base, verifiedOrganicViews: 1.5 })
    ).toThrow(RangeError);
  });
});

describe('previewBonusUsd', () => {
  const claim = { ratePer1kUsd: '1.50', capUsd: '30.00' };

  it('reads the claim stamped rate and cap, never a constant', () => {
    expect(previewBonusUsd({ ...claim, verifiedOrganicViews: '12345' })).toBe(
      '18.00'
    );
    expect(
      previewBonusUsd({ ...claim, verifiedOrganicViews: '99999999' })
    ).toBe('30.00');
    expect(
      previewBonusUsd({
        ratePer1kUsd: '2.25',
        capUsd: '100.00',
        verifiedOrganicViews: '4000',
      })
    ).toBe('9.00');
  });

  it('is null for anything that is not a whole number of views or a USD amount', () => {
    expect(previewBonusUsd({ ...claim, verifiedOrganicViews: '' })).toBeNull();
    expect(
      previewBonusUsd({ ...claim, verifiedOrganicViews: '12.5' })
    ).toBeNull();
    expect(
      previewBonusUsd({ ...claim, verifiedOrganicViews: '-3' })
    ).toBeNull();
    expect(
      previewBonusUsd({
        ratePer1kUsd: 'x',
        capUsd: '5.00',
        verifiedOrganicViews: '1000',
      })
    ).toBeNull();
  });
});

describe('addBusinessDaysUtc (the same cases as money-service)', () => {
  it('skips Saturday and Sunday and keeps the time of day', () => {
    expect(
      addBusinessDaysUtc(new Date('2026-12-16T09:30:00.000Z'), 7).toISOString()
    ).toBe('2026-12-25T09:30:00.000Z');
    expect(
      addBusinessDaysUtc(new Date('2026-12-18T12:00:00.000Z'), 1).toISOString()
    ).toBe('2026-12-21T12:00:00.000Z');
    expect(
      addBusinessDaysUtc(new Date('2026-12-19T08:00:00.000Z'), 1).toISOString()
    ).toBe('2026-12-21T08:00:00.000Z');
    expect(
      addBusinessDaysUtc(new Date('2026-12-18T00:00:00.000Z'), 7).toISOString()
    ).toBe('2026-12-29T00:00:00.000Z');
  });

  it('is the same instant for 0 days; refuses a negative or fractional count', () => {
    const from = new Date('2026-12-19T08:00:00.000Z');
    expect(addBusinessDaysUtc(from, 0).getTime()).toBe(from.getTime());
    expect(() => addBusinessDaysUtc(from, -1)).toThrow(RangeError);
    expect(() => addBusinessDaysUtc(from, 2.5)).toThrow(RangeError);
  });

  it('never lands on a weekend for any start and any count up to 20', () => {
    for (let day = 0; day < 14; day += 1) {
      const from = new Date(Date.UTC(2026, 11, 1 + day, 10, 0, 0));
      for (let n = 1; n <= 20; n += 1) {
        const due = addBusinessDaysUtc(from, n);
        expect([0, 6]).not.toContain(due.getUTCDay());
      }
    }
  });
});

describe('the two business-day files agree', () => {
  it('money-service and the monolith carry the same function body', () => {
    const body = (file: string): string => {
      const source = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
      return source.slice(source.indexOf('const DAY_MS'));
    };
    expect(body('lib/reseller/business-days.ts')).toBe(
      body('money-service/src/reseller/business-days.ts')
    );
  });
});
