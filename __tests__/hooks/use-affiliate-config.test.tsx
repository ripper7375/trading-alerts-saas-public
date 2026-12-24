/**
 * useAffiliateConfig() exposes minimumPayoutUsd (DECISION-LOG F83, §8A.2)
 */

import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { SWRConfig } from 'swr';

import { useAffiliateConfig } from '@/lib/hooks/useAffiliateConfig';

function wrapper({ children }: { children: React.ReactNode }) {
  // fresh cache per test so one test's response never leaks into another
  return (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      {children}
    </SWRConfig>
  );
}

describe('useAffiliateConfig — minimumPayoutUsd', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is unknown while loading or when the endpoint fails: no figure is guessed', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    expect(result.current.minimumPayoutUsd).toBeNaN();
    await waitFor(() => expect(result.current.error).toBeDefined());
    expect(result.current.minimumPayoutUsd).toBeNaN();
    expect(result.current.regularPrice).toBeNaN();
    expect(result.current.annualPrice).toBeNaN();
    expect(result.current.fourMonthPrice).toBeNaN();
  });

  it('returns the value served by /api/config/affiliate', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        discountPercent: 20,
        commissionPercent: 20,
        codesPerMonth: 15,
        regularPrice: 29,
        threeDayPrice: 1.99,
        minimumPayoutUsd: 75,
        lastUpdated: '2026-09-23T00:00:00.000Z',
      }),
    }) as unknown as typeof fetch;

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.minimumPayoutUsd).toBe(75));
    expect(global.fetch).toHaveBeenCalledWith('/api/config/affiliate');
  });
});

describe('useAffiliateConfig: programVisible (the program is advertised only while it pays or discounts)', () => {
  const serve = (body: Record<string, unknown>): void => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ source: 'live', codesPerMonth: 15, ...body }),
    }) as unknown as typeof fetch;
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is false while the config is loading: nothing is advertised until the rates are known', () => {
    global.fetch = jest.fn(
      () => new Promise(() => undefined)
    ) as unknown as typeof fetch;

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    expect(result.current.programVisible).toBe(false);
  });

  it('is false when the endpoint fails', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.error).toBeDefined());
    expect(result.current.programVisible).toBe(false);
  });

  it('is false when both rates are 0', async () => {
    serve({ discountPercent: 0, commissionPercent: 0 });

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.config).toBeDefined());
    expect(result.current.programVisible).toBe(false);
  });

  it('is true when the discount is above 0', async () => {
    serve({ discountPercent: 20, commissionPercent: 0 });

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.programVisible).toBe(true));
  });

  it('is true when the commission is above 0', async () => {
    serve({ discountPercent: 0, commissionPercent: 20 });

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.programVisible).toBe(true));
  });

  it('shows the last real figures the endpoint answers while the database is down', async () => {
    serve({
      source: 'fallback',
      discountPercent: 10,
      commissionPercent: 0,
      regularPrice: 21,
    });

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.regularPrice).toBe(21));
    expect(result.current.programVisible).toBe(true);
  });

  it('a price with no row is unknown, not zero', async () => {
    serve({ discountPercent: null, commissionPercent: 0, annualPrice: null });

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.config).toBeDefined());
    expect(result.current.annualPrice).toBeNaN();
    expect(result.current.discountPercent).toBeNaN();
    expect(result.current.programVisible).toBe(false);
  });
});

describe('useAffiliateConfig: the plans on sale (WP-A3)', () => {
  const serve = (body: Record<string, unknown>): void => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        source: 'live',
        codesPerMonth: 15,
        discountPercent: 0,
        commissionPercent: 0,
        regularPrice: 29,
        annualPrice: 200,
        ...body,
      }),
    }) as unknown as typeof fetch;
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("while loading: today's plans, so nothing four-month is promised before the server answers", () => {
    global.fetch = jest.fn(
      () => new Promise(() => undefined)
    ) as unknown as typeof fetch;

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    expect(result.current.publicPlans).toEqual(['monthly', 'yearly']);
    expect(result.current.pricingV2).toBe(false);
  });

  it('server flag off: monthly and yearly, the yearly saving against twelve months', async () => {
    serve({ publicPlans: ['monthly', 'yearly'], fourMonthPrice: 80 });

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.config).toBeDefined());
    expect(result.current.pricingV2).toBe(false);
    expect(result.current.annualSavingsPercent).toBe(43); // 1 - 200 / 348
  });

  it('server flag on: four-month and yearly, the saving against three four-month periods', async () => {
    serve({ publicPlans: ['four_month', 'yearly'], fourMonthPrice: 80 });

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.pricingV2).toBe(true));
    expect(result.current.publicPlans).toEqual(['four_month', 'yearly']);
    expect(result.current.fourMonthPrice).toBe(80);
    expect(result.current.annualSavingsPercent).toBe(17); // 1 - 200 / 240
  });

  it('an older server without the fields offers monthly and yearly', async () => {
    serve({});

    const { result } = renderHook(() => useAffiliateConfig(), { wrapper });

    await waitFor(() => expect(result.current.config).toBeDefined());
    expect(result.current.pricingV2).toBe(false);
    expect(result.current.fourMonthPrice).toBeNaN();
  });
});
