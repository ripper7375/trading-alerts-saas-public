/**
 * @jest-environment node
 */

/**
 * WP-B2, decision D3: the baht amount is the USD SystemConfig price times the
 * live USD->THB rate, rounded UP to a whole baht, and an order is refused when
 * there is no live rate (a fallback or fixed table could quote a stale price).
 */

import { quoteThb, thbAmountFor } from '@/lib/transfer/quote';

const LIVE = {
  source: 'live' as const,
  provider: 'currencybeacon' as const,
  fetchedAt: '2026-12-12T10:00:00.000Z',
  rateUpdatedAt: '2026-12-12T09:59:00.000Z',
  rates: { USD: 1, THB: 35.2 },
};

describe('thbAmountFor', () => {
  it('rounds up to a whole baht', () => {
    expect(thbAmountFor(95, 35.2)).toBe(3344); // 3344.0 exactly
    expect(thbAmountFor(95, 35.21)).toBe(3345); // 3345.0 -> but 3344.95 rounds up
    expect(thbAmountFor(10, 35.001)).toBe(351); // 350.01 -> 351
  });

  it('never rounds an exact whole amount up a second time', () => {
    expect(thbAmountFor(100, 35)).toBe(3500);
    // floating point: 0.1 * 3 style noise must not push 3500.0000000000005 to 3501
    expect(thbAmountFor(1.1, 35)).toBe(39); // 38.5 -> 39
    expect(thbAmountFor(10, 35.3)).toBe(353);
  });

  it.each([
    ['a zero price', 0, 35],
    ['a negative price', -1, 35],
    ['a zero rate', 95, 0],
    ['a NaN rate', 95, Number.NaN],
    ['an infinite rate', 95, Number.POSITIVE_INFINITY],
  ])('refuses %s', (_label, usd, rate) => {
    expect(() => thbAmountFor(usd, rate)).toThrow();
  });
});

describe('quoteThb', () => {
  it('quotes from a live table, keeping the rate and when it was fetched', () => {
    expect(quoteThb(95, LIVE)).toEqual({
      ok: true,
      amountThb: 3344,
      fxRate: 35.2,
      fxAsOf: '2026-12-12T09:59:00.000Z',
    });
  });

  it('uses fetchedAt when the provider gave no publication time', () => {
    const quote = quoteThb(95, { ...LIVE, rateUpdatedAt: null });
    expect(quote).toMatchObject({ ok: true, fxAsOf: LIVE.fetchedAt });
  });

  it.each([
    ['a fallback table', { ...LIVE, source: 'fallback' as const }],
    ['a fixed table', { ...LIVE, provider: 'fixed' as const }],
    ['no THB rate', { ...LIVE, rates: { USD: 1 } }],
    ['an unusable THB rate', { ...LIVE, rates: { USD: 1, THB: 0 } }],
  ])('refuses %s', (_label, table) => {
    expect(quoteThb(95, table)).toEqual({ ok: false, reason: 'NO_LIVE_RATE' });
  });
});
