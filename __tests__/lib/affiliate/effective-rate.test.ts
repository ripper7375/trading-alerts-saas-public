/**
 * Effective affiliate rate: the current SystemConfig percentage is a ceiling.
 *
 * Every affiliate code stores the discount and commission percentages it was
 * issued with. Setting the SystemConfig percentages to 0 must switch the whole
 * program to "no effect on any price" at once, including codes issued earlier,
 * so a code's own percentage counts only up to the current SystemConfig one.
 * `lib/affiliate/effective-rate.ts` is a byte copy of
 * `money-service/src/affiliate/effective-rate.ts`; the last test fails on any
 * difference.
 *
 * @module __tests__/lib/affiliate/effective-rate.test
 */

import fs from 'fs';
import path from 'path';

import { effectiveRate } from '@/lib/affiliate/effective-rate';

describe('effectiveRate (the SystemConfig percentage is a ceiling)', () => {
  it('a code issued at 20% with SystemConfig at 20% keeps 20%', () => {
    expect(effectiveRate(20, 20)).toBe(20);
  });

  it('SystemConfig at 0 switches a code issued at 20% to 0%', () => {
    expect(effectiveRate(20, 0)).toBe(0);
  });

  it('a lower SystemConfig percentage lowers an older, higher code: 20% under 10% is 10%', () => {
    expect(effectiveRate(20, 10)).toBe(10);
  });

  it('a higher SystemConfig percentage never raises a code: 10% under 25% is 10%', () => {
    expect(effectiveRate(10, 25)).toBe(10);
  });

  it('a code issued at 0% stays 0% whatever SystemConfig says', () => {
    expect(effectiveRate(0, 20)).toBe(0);
  });

  it.each([
    ['a negative code rate', -5, 20],
    ['a negative SystemConfig rate', 20, -5],
    ['a NaN code rate', Number.NaN, 20],
    ['a NaN SystemConfig rate', 20, Number.NaN],
    ['an infinite SystemConfig rate with a NaN code', Number.NaN, Infinity],
  ])('%s gives 0 (fail neutral, never a discount)', (_label, code, config) => {
    expect(effectiveRate(code, config)).toBe(0);
  });

  it('keeps a fractional ceiling: 20% under 12.5% is 12.5%', () => {
    expect(effectiveRate(20, 12.5)).toBe(12.5);
  });

  it('the monolith and money-service copies are byte-identical', () => {
    const monolith = fs.readFileSync(
      path.join(process.cwd(), 'lib/affiliate/effective-rate.ts'),
      'utf8'
    );
    const service = fs.readFileSync(
      path.join(process.cwd(), 'money-service/src/affiliate/effective-rate.ts'),
      'utf8'
    );
    expect(service.replace(/\r\n/g, '\n')).toBe(
      monolith.replace(/\r\n/g, '\n')
    );
  });
});
