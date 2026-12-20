/**
 * The daily 09:00 ICT cutoff and the 10:00 ICT activation batch (Milestone 6a), and the TRC-20
 * address / TXID formats. Pure functions.
 */

import { computeIctCutoffBatch, ictDateOf } from '@/lib/reseller/cutoff';
import {
  TRON_ADDRESS_PATTERN,
  normalizeTxid,
  usdtTxidSchema,
} from '@/lib/reseller/usdt';

const batch = (iso: string): string =>
  computeIctCutoffBatch(new Date(iso)).toISOString();

describe('computeIctCutoffBatch (Asia/Bangkok, UTC+7)', () => {
  it.each([
    // [submitted (UTC), ICT wall clock, batch (UTC)]
    ['2026-12-20T00:00:00.000Z', '07:00', '2026-12-20T03:00:00.000Z'],
    ['2026-12-20T01:59:59.999Z', '08:59:59.999', '2026-12-20T03:00:00.000Z'],
    [
      '2026-12-20T02:00:00.000Z',
      '09:00:00 exactly',
      '2026-12-20T03:00:00.000Z',
    ],
    ['2026-12-20T02:00:00.001Z', '09:00:00.001', '2026-12-21T03:00:00.000Z'],
    ['2026-12-20T03:00:00.000Z', '10:00', '2026-12-21T03:00:00.000Z'],
    ['2026-12-20T16:59:59.999Z', '23:59:59.999', '2026-12-21T03:00:00.000Z'],
    // 17:00Z is already the next ICT day, before its cutoff
    [
      '2026-12-20T17:00:00.000Z',
      '00:00 on the 21st',
      '2026-12-21T03:00:00.000Z',
    ],
    ['2026-12-31T18:00:00.000Z', '01:00 on 1 Jan', '2027-01-01T03:00:00.000Z'],
    ['2026-12-31T05:00:00.000Z', '12:00 on 31 Dec', '2027-01-01T03:00:00.000Z'],
    ['2028-02-28T02:00:00.001Z', 'leap year', '2028-02-29T03:00:00.000Z'],
  ])('%s (%s ICT) -> %s', (submitted, _wall, expected) => {
    expect(batch(submitted)).toBe(expected);
  });

  it('refuses an invalid date instead of returning one', () => {
    expect(() => computeIctCutoffBatch(new Date('nope'))).toThrow(RangeError);
  });

  it('ictDateOf is the Bangkok calendar day', () => {
    expect(ictDateOf(new Date('2026-12-20T16:59:59Z'))).toBe('2026-12-20');
    expect(ictDateOf(new Date('2026-12-20T17:00:00Z'))).toBe('2026-12-21');
  });
});

describe('TRC-20 formats', () => {
  const address = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';

  it('accepts a 34-character Base58 address starting with T', () => {
    expect(TRON_ADDRESS_PATTERN.test(address)).toBe(true);
  });

  it.each([
    ['too short', address.slice(0, -1)],
    ['too long', `${address}a`],
    ['wrong prefix', `A${address.slice(1)}`],
    ['a zero (not Base58)', `${address.slice(0, -1)}0`],
    ['a capital O (not Base58)', `${address.slice(0, -1)}O`],
    ['an ethereum address', `0x${'a'.repeat(40)}`],
  ])('refuses %s', (_label, value) => {
    expect(TRON_ADDRESS_PATTERN.test(value)).toBe(false);
  });

  it('lower-cases a 64-hex TXID and refuses anything else', () => {
    const txid = 'AB'.repeat(32);
    expect(usdtTxidSchema.parse(`  ${txid} `)).toBe(txid.toLowerCase());
    expect(normalizeTxid(txid)).toBe(txid.toLowerCase());
    for (const bad of [
      'a'.repeat(63),
      'a'.repeat(65),
      `0x${'a'.repeat(62)}`,
      'g'.repeat(64),
      '',
    ]) {
      expect(usdtTxidSchema.safeParse(bad).success).toBe(false);
      expect(normalizeTxid(bad)).toBeNull();
    }
  });
});
