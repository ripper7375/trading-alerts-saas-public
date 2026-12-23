/**
 * @jest-environment node
 */

/**
 * Reseller pass codes (Reseller M2): the generator and the input normaliser
 * (C-16). The alphabet, the length and the pattern are pinned to the CHECK the
 * M1 migration puts on `ResellerCode.code`.
 *
 * @module __tests__/lib/reseller/code-generator.test
 */

import fs from 'fs';
import path from 'path';

import {
  PARTNER_HANDLE_PATTERN,
  RESELLER_CODE_ALPHABET,
  RESELLER_CODE_PATTERN,
  RESELLER_CODE_SUFFIX_LENGTH,
  RESERVED_PARTNER_HANDLES,
  generateResellerCode,
  isValidPartnerHandle,
  normalizeResellerCode,
} from '@/lib/reseller/code-generator';

describe('the alphabet', () => {
  it('has 31 distinct symbols, none of them 0, O, 1, I or L', () => {
    expect(RESELLER_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(RESELLER_CODE_ALPHABET).size).toBe(31);
    for (const banned of ['0', 'O', '1', 'I', 'L']) {
      expect(RESELLER_CODE_ALPHABET).not.toContain(banned);
    }
  });

  it('is exactly the class the database CHECK allows after the handle', () => {
    const migration = fs.readFileSync(
      path.join(
        process.cwd(),
        'prisma/migrations/20261216000000_add_reseller_program_tables/migration.sql'
      ),
      'utf8'
    );
    expect(migration).toContain(
      `"code" ~ '^DAVIN-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}$'`
    );
    expect(RESELLER_CODE_PATTERN.source).toBe(
      '^DAVIN-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}$'
    );
    for (const symbol of RESELLER_CODE_ALPHABET) {
      expect(`DAVIN-TON-${symbol.repeat(10)}`).toMatch(RESELLER_CODE_PATTERN);
    }
    for (const outside of ['0', '1', 'I', 'L', 'O', 'a', '-']) {
      expect(`DAVIN-TON-${outside.repeat(10)}`).not.toMatch(
        RESELLER_CODE_PATTERN
      );
    }
  });
});

describe('isValidPartnerHandle', () => {
  it.each(['TON', 'AB', 'A1B2C3D4E5F6', 'X9'])('accepts %s', (handle) => {
    expect(isValidPartnerHandle(handle)).toBe(true);
  });

  it.each([
    'A',
    'ABCDEFGHIJKLM',
    'ton',
    'TO-N',
    'T N',
    '',
    ...RESERVED_PARTNER_HANDLES,
  ])('refuses %p', (handle) => {
    expect(isValidPartnerHandle(handle)).toBe(false);
  });

  it('refuses a value that is not a string', () => {
    expect(isValidPartnerHandle(undefined)).toBe(false);
    expect(isValidPartnerHandle(7)).toBe(false);
    expect(PARTNER_HANDLE_PATTERN.test('TON')).toBe(true);
  });

  it('reserves DAVIN, ADMIN and TEST', () => {
    expect([...RESERVED_PARTNER_HANDLES]).toEqual(['DAVIN', 'ADMIN', 'TEST']);
  });
});

describe('generateResellerCode', () => {
  it('writes DAVIN-<HANDLE>-<10 characters> that the database pattern accepts', () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateResellerCode('TON');
      expect(code).toMatch(RESELLER_CODE_PATTERN);
      expect(code.startsWith('DAVIN-TON-')).toBe(true);
      expect(code.split('-')[2]).toHaveLength(RESELLER_CODE_SUFFIX_LENGTH);
    }
  });

  it('draws every character from the random source, over the whole alphabet', () => {
    const draws: number[] = [];
    const code = generateResellerCode('TON', (max) => {
      draws.push(max);
      return max - 1;
    });
    expect(draws).toEqual(Array(10).fill(31));
    expect(code).toBe('DAVIN-TON-ZZZZZZZZZZ');
    expect(generateResellerCode('TON', () => 0)).toBe('DAVIN-TON-2222222222');
  });

  it('produces different codes (crypto.randomInt, not a constant)', () => {
    const codes = new Set(
      Array.from({ length: 500 }, () => generateResellerCode('TON'))
    );
    expect(codes.size).toBe(500);
  });

  it.each(['DAVIN', 'ADMIN', 'TEST', 'x', 'lower', 'A B'])(
    'refuses the handle %p',
    (handle) => {
      expect(() => generateResellerCode(handle)).toThrow(
        'Invalid partner handle'
      );
    }
  );
});

describe('normalizeResellerCode (C-16)', () => {
  const CODE = 'DAVIN-TON-ABCDEFGHJK';

  it('returns a canonical code unchanged', () => {
    expect(normalizeResellerCode(CODE)).toBe(CODE);
  });

  it.each([
    ['lower case', 'davin-ton-abcdefghjk'],
    ['spaces around and inside', '  DAVIN - TON - ABCDE FGHJK \n'],
    ['zero-width characters', 'DAVIN\u200B-TON-\u200DABCDE\uFEFFFGHJK'],
    ['soft hyphen and word joiner', 'DA\u00ADVIN-TON-\u2060ABCDEFGHJK'],
    ['en dash', 'DAVIN\u2013TON\u2013ABCDEFGHJK'],
    ['minus sign', 'DAVIN\u2212TON\u2212ABCDEFGHJK'],
    ['non-breaking hyphen', 'DAVIN\u2011TON\u2011ABCDEFGHJK'],
    ['full-width dash', 'DAVIN\uFF0DTON\uFF0DABCDEFGHJK'],
    [
      'full-width letters (NFKC)',
      '\uFF24\uFF21\uFF36\uFF29\uFF2E-\uFF34\uFF2F\uFF2E-ABCDEFGHJK',
    ],
    ['tabs and no-break spaces', 'DAVIN\t-TON\u00A0-ABCDEFGHJK'],
  ])('accepts %s', (_label, raw) => {
    expect(normalizeResellerCode(raw)).toBe(CODE);
  });

  it('keeps digits from the alphabet', () => {
    expect(normalizeResellerCode('davin-ab12-2345678923')).toBe(
      'DAVIN-AB12-2345678923'
    );
  });

  it.each([
    ['an empty string', ''],
    ['spaces only', '   '],
    ['no prefix', 'TON-ABCDEFGHJK'],
    ['a banned character (0)', 'DAVIN-TON-ABCDEFGHJ0'],
    ['a banned character (O)', 'DAVIN-TON-ABCDEFGHJO'],
    ['a banned character (I)', 'DAVIN-TON-ABCDEFGHJI'],
    ['a banned character (L)', 'DAVIN-TON-ABCDEFGHJL'],
    ['a short suffix', 'DAVIN-TON-ABCDEFGHJ'],
    ['a long suffix', 'DAVIN-TON-ABCDEFGHJKM'],
    ['a one-character handle', 'DAVIN-T-ABCDEFGHJK'],
    ['a 13-character handle', 'DAVIN-ABCDEFGHIJKLM-ABCDEFGHJK'],
    ['trailing text', 'DAVIN-TON-ABCDEFGHJK please'],
    ['an SQL-looking value', "DAVIN-TON-' OR 1=1 --"],
    ['an over-long string', 'DAVIN-TON-'.padEnd(500, 'A')],
  ])('refuses %s', (_label, raw) => {
    expect(normalizeResellerCode(raw)).toBeNull();
  });

  it.each([undefined, null, 42, {}, [], true])(
    'refuses a value that is not a string (%p)',
    (raw) => {
      expect(normalizeResellerCode(raw)).toBeNull();
    }
  );

  it('does not log or throw on hostile input', () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(() => normalizeResellerCode('\uD800DAVIN')).not.toThrow();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('bidi marks from a right-to-left chat app (free samples P-M2-1)', () => {
  const MARKS = ['\u200e', '\u200f', '\u2066', '\u2067', '\u2068', '\u2069'];

  it.each(MARKS)('strips %p from a pasted pass code', (mark) => {
    expect(
      normalizeResellerCode(`${mark}DAVIN-${mark}TON-ABCDEFGHJK${mark}`)
    ).toBe('DAVIN-TON-ABCDEFGHJK');
  });
});
