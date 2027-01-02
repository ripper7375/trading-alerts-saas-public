/**
 * @jest-environment node
 */
/**
 * Remittance local-currency rounding and the live-rate-only quote, run over both
 * copies (lib/remittance/quote.ts and money-service/src/remittance), whose
 * SHARED block must be byte-identical.
 */
import fs from 'fs';
import path from 'path';

import { FX_SUPPORTED_CURRENCIES } from '@/lib/fx/rate-contract';
import * as web from '@/lib/remittance/quote';
import { thbAmountFor } from '@/lib/transfer/quote';
import * as money from '../../../money-service/src/remittance/remittance-quote';

const ROOT = path.resolve(__dirname, '../../..');

function sharedBlock(file: string): string {
  const text = fs
    .readFileSync(path.join(ROOT, file), 'utf8')
    .replace(/\r\n/g, '\n');
  const start = text.indexOf('// SHARED-BEGIN');
  const end = text.indexOf('// SHARED-END');
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return text.slice(start, end);
}

const live = (rates: Record<string, number>): web.RemittanceRateTable => ({
  source: 'live',
  provider: 'currencybeacon',
  fetchedAt: '2027-01-02T10:00:00.000Z',
  rateUpdatedAt: '2027-01-02T09:00:00.000Z',
  rates,
});

describe('remittance quote parity (web ↔ money-service)', () => {
  it('the shared block is byte-identical', () => {
    expect(
      sharedBlock('money-service/src/remittance/remittance-quote.ts')
    ).toBe(sharedBlock('lib/remittance/quote.ts'));
  });

  it('has a precision for exactly the currencies of the rate table', () => {
    expect(
      [...web.ZERO_DECIMAL_CURRENCIES, ...web.TWO_DECIMAL_CURRENCIES].sort()
    ).toEqual([...FX_SUPPORTED_CURRENCIES].sort());
  });
});

describe.each([
  ['web', web],
  ['money-service', money],
])('%s rounding and quoting', (_name, lib) => {
  it.each([
    // zero-decimal: up to a whole unit
    ['IDR', 20, 18472.35, 369447],
    ['VND', 23.01, 26008, 598445],
    ['CLP', 23, 1022.79, 23525],
    ['JPY', 23, 162.63, 3741],
    ['KRW', 23, 1331.45, 30624],
    // THB: whole baht, as the Thai bank-transfer lane charges (quoteThb)
    ['THB', 23, 34.038, 783],
    // two decimals: up to a cent
    ['PHP', 23, 64.253, 1477.82],
    ['MXN', 23, 20.005, 460.12],
    ['MYR', 20, 4.1747, 83.5],
  ])('%s: $%s at %s is %s', (currency, usd, rate, expected) => {
    expect(lib.localAmountFor(usd, rate, currency)).toBe(expected);
  });

  it.each([
    // 20 * 167.2 = 3344.0000000000005
    ['JPY', 20, 167.2, 3344],
    // 1.1 * 100 = 110.00000000000001
    ['MXN', 1, 1.1, 1.1],
    ['PHP', 3, 0.1, 0.3],
    ['CLP', 23, 1000, 23000],
  ])(
    'floating-point noise does not push %s up (%s at %s)',
    (currency, usd, rate, expected) => {
      expect(lib.localAmountFor(usd, rate, currency)).toBe(expected);
    }
  );

  it.each([0, -1, NaN, Infinity])('refuses a USD price of %s', (usd) => {
    expect(() => lib.localAmountFor(usd, 20, 'MXN')).toThrow('USD price');
  });

  it.each([0, -1, NaN, Infinity])('refuses a rate of %s', (rate) => {
    expect(() => lib.localAmountFor(20, rate, 'MXN')).toThrow('rate');
  });

  it.each(['KWD', 'CNY', 'mxn', 'toString'])(
    'refuses the unlisted currency %s',
    (currency) => {
      expect(() => lib.localAmountFor(20, 5, currency)).toThrow('Unsupported');
      expect(() =>
        lib.quoteLocalAmount(20, currency, live({ [currency]: 5 }))
      ).toThrow('Unsupported');
    }
  );

  it('quotes a live rate with its source time', () => {
    expect(lib.quoteLocalAmount(23, 'CLP', live({ CLP: 1022.79 }))).toEqual({
      ok: true,
      currency: 'CLP',
      localAmount: 23525,
      fxRate: 1022.79,
      fxAsOf: '2027-01-02T09:00:00.000Z',
    });
    expect(
      lib.quoteLocalAmount(23, 'CLP', {
        ...live({ CLP: 1022.79 }),
        rateUpdatedAt: null,
      })
    ).toMatchObject({ fxAsOf: '2027-01-02T10:00:00.000Z' });
  });

  it.each<[string, Partial<web.RemittanceRateTable>]>([
    ['a Frankfurter table', { source: 'fallback', provider: 'frankfurter' }],
    ['Frankfurter marked live', { provider: 'frankfurter' }],
    ['the fixed table', { source: 'fallback', provider: 'fixed' }],
    ['a fixed table marked live', { provider: 'fixed' }],
    ['a table with no provider', { provider: undefined }],
    ['a missing rate', { rates: {} }],
    ['a zero rate', { rates: { PHP: 0 } }],
    ['a NaN rate', { rates: { PHP: NaN } }],
  ])('refuses %s', (_label, override) => {
    expect(
      lib.quoteLocalAmount(23, 'PHP', {
        ...live({ PHP: 64.253 }),
        ...override,
      })
    ).toEqual({ ok: false, reason: 'NO_LIVE_RATE' });
  });
});

describe('THB matches the bank-transfer lane', () => {
  it.each([20, 23, 69, 199.99])('$%s over many rates', (usd) => {
    for (let rate = 30; rate < 40; rate += 0.0137) {
      expect(web.localAmountFor(usd, rate, 'THB')).toBe(
        thbAmountFor(usd, rate)
      );
    }
  });

  it('agrees on a product a hair above a whole baht', () => {
    // 20 * 34.5000002 = 690.000004: both lanes charge 691
    expect(web.localAmountFor(20, 34.5000002, 'THB')).toBe(
      thbAmountFor(20, 34.5000002)
    );
  });
});
