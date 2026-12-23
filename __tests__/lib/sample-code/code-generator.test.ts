/**
 * @jest-environment node
 */

/**
 * Free sample codes (M1): `FREE-<TAG>-<10 chars>`, its database CHECK, and the guarantee that a
 * free code and a paid reseller code (`DAVIN-...`) can never be mistaken for each other.
 */

import fs from 'fs';
import path from 'path';

import {
  RESELLER_CODE_ALPHABET,
  RESELLER_CODE_PATTERN,
  generateResellerCode,
} from '@/lib/reseller/code-generator';
import {
  normalizeSampleCode,
  SAMPLE_CODE_ADMIN_TAG,
  SAMPLE_CODE_PATTERN,
  generateBatchNumber,
  generateSampleCode,
  redactCodes,
  sequenceLabelFor,
} from '@/lib/sample-code/code-generator';

const MIGRATION = path.join(
  process.cwd(),
  'prisma/migrations/20261222010000_free_sample_codes_m1/migration.sql'
);

describe('generateSampleCode', () => {
  it('tags an admin-held code with DAVIN', () => {
    const code = generateSampleCode({ type: 'ADMIN' });
    expect(SAMPLE_CODE_ADMIN_TAG).toBe('DAVIN');
    expect(code).toMatch(/^FREE-DAVIN-[2-9A-HJKMNP-Z]{10}$/);
  });

  it('tags a reseller code with the partner handle', () => {
    const code = generateSampleCode({ type: 'RESELLER', handle: 'TON' });
    expect(code).toMatch(/^FREE-TON-[2-9A-HJKMNP-Z]{10}$/);
    expect(code).toMatch(SAMPLE_CODE_PATTERN);
  });

  it('draws every suffix symbol from the 31-symbol alphabet through the random source', () => {
    expect(RESELLER_CODE_ALPHABET).toHaveLength(31);
    const seen: number[] = [];
    let i = 0;
    const code = generateSampleCode({ type: 'ADMIN' }, (max) => {
      seen.push(max);
      return i++;
    });
    expect(seen).toEqual(Array(10).fill(31));
    expect(code).toBe(`FREE-DAVIN-${RESELLER_CODE_ALPHABET.slice(0, 10)}`);
  });

  it.each(['DAVIN', 'ADMIN', 'TEST', 'ton', 'A', 'ABCDEFGHIJKLM', 'TO-N', ''])(
    'refuses the reseller handle %p',
    (handle) => {
      expect(() => generateSampleCode({ type: 'RESELLER', handle })).toThrow(
        'Invalid partner handle'
      );
    }
  );

  it('can never match the paid reseller code format, and the reverse', () => {
    for (let n = 0; n < 200; n += 1) {
      expect(
        generateSampleCode({ type: 'RESELLER', handle: 'TON' })
      ).not.toMatch(RESELLER_CODE_PATTERN);
      expect(generateSampleCode({ type: 'ADMIN' })).not.toMatch(
        RESELLER_CODE_PATTERN
      );
      expect(generateResellerCode('TON')).not.toMatch(SAMPLE_CODE_PATTERN);
    }
  });

  it('is the same expression as SampleCode_format_chk in the M1 migration', () => {
    const sql = fs.readFileSync(MIGRATION, 'utf8');
    const match = /"SampleCode_format_chk"\s+CHECK \("code" ~ '([^']+)'\)/.exec(
      sql
    );
    expect(match?.[1]).toBe(SAMPLE_CODE_PATTERN.source);
  });
});

describe('batch numbers and sequence labels', () => {
  it('builds FS-<UTC date>-<4 symbols>', () => {
    const number = generateBatchNumber(
      new Date('2026-12-22T23:30:00.000Z'),
      () => 0
    );
    expect(number).toBe('FS-20261222-2222');
  });

  it('numbers codes from 001 within a batch', () => {
    expect(sequenceLabelFor('FS-20261222-7Q4K', 0)).toBe(
      'FS-20261222-7Q4K-001'
    );
    expect(sequenceLabelFor('FS-20261222-7Q4K', 499)).toBe(
      'FS-20261222-7Q4K-500'
    );
  });
});

describe('redactCodes', () => {
  it('removes free and paid codes from free text, in any case', () => {
    const text = `a FREE-TON-ABCDEFGHJK b free-davin-23456789AB c DAVIN-TON-ABCDEFGHJK d`;
    expect(redactCodes(text)).toBe('a [code] b [code] c [code] d');
  });

  it('leaves ordinary text alone', () => {
    expect(redactCodes('leaked in a public chat, batch FS-20261222-7Q4K')).toBe(
      'leaked in a public chat, batch FS-20261222-7Q4K'
    );
  });
});

describe('normalizeSampleCode with bidi marks (P-M2-1)', () => {
  it('reads a code pasted from a right-to-left chat', () => {
    expect(
      normalizeSampleCode('\u2067\u200fFREE-TON-\u200eABCDEFGHJK\u2069')
    ).toBe('FREE-TON-ABCDEFGHJK');
  });
});
