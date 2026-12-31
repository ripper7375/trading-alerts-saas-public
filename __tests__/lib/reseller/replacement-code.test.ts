/**
 * @jest-environment node
 */

/**
 * The code DavinTrade issues itself after an accepted appeal (`DTR-`). It must never read as a
 * paid reseller code or a free sample code.
 */

import {
  REPLACEMENT_CODE_PREFIX,
  generateReplacementCode,
  normalizeReplacementCode,
  normalizeResellerCode,
} from '@/lib/reseller/code-generator';

describe('generateReplacementCode', () => {
  it('is DTR- and 10 characters of the reseller alphabet', () => {
    expect(REPLACEMENT_CODE_PREFIX).toBe('DTR-');
    expect(generateReplacementCode(() => 0)).toBe('DTR-2222222222');
    expect(generateReplacementCode()).toMatch(/^DTR-[2-9A-HJKMNP-Z]{10}$/);
  });
});

describe('normalizeReplacementCode', () => {
  it('undoes what keyboards and chat apps do to a pasted code', () => {
    expect(normalizeReplacementCode(' dtr– ab2cd3ef4g ')).toBe(
      'DTR-AB2CD3EF4G'
    );
  });

  it.each([
    'DAVIN-TON-ABCDEFGHJK',
    'FREE-TON-ABCDEFGHJK',
    'DTR-ABC',
    'DTR-AB2CD3EF4G5',
    'DTR-AB2CD3EF40',
    '',
  ])('is null for %p', (raw) => {
    expect(normalizeReplacementCode(raw)).toBeNull();
  });

  it('is never read as a reseller code', () => {
    expect(normalizeResellerCode('DTR-AB2CD3EF4G')).toBeNull();
  });
});
