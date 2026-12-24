/**
 * The first HTML of a page carries the SystemConfig prices, not the code
 * defaults: the server reads them and seeds the browser's cache.
 *
 * @jest-environment node
 */

import { renderToString } from 'react-dom/server';
import { SWRConfig } from 'swr';

const mockFindMany = jest.fn();

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    systemConfig: { findMany: (...args: unknown[]) => mockFindMany(...args) },
  },
}));
jest.mock('@/lib/disbursement/settings', () => ({
  getDisbursementSettings: async () => ({ minimumPayoutUsd: 50 }),
}));

/** Stands for Redis: what one instance stored, the next can read. */
const mockShared = new Map<string, unknown>();
jest.mock('@/lib/cache/cache-manager', () => ({
  getCache: async (key: string) => mockShared.get(key) ?? null,
  setCache: async (key: string, value: unknown) => {
    mockShared.set(key, value);
  },
}));

const ROWS = [
  ['affiliate_base_price', '20'],
  ['affiliate_four_month_price', '80'],
  ['affiliate_annual_price', '120'],
].map(([key, value]) => ({ key, value, updatedAt: new Date(0) }));

/** A fresh copy of the reader, so one test's cache never serves the next. */
async function load(): Promise<typeof import('@/lib/billing/public-config')> {
  let loaded!: typeof import('@/lib/billing/public-config');
  await jest.isolateModulesAsync(async () => {
    loaded = await import('@/lib/billing/public-config');
  });
  return loaded;
}

beforeEach(() => {
  mockFindMany.mockReset();
  mockShared.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('seedPublicConfig', () => {
  it('returns what SystemConfig holds, and reuses it for a minute', async () => {
    mockFindMany.mockResolvedValue(ROWS);
    const { seedPublicConfig } = await load();

    const first = await seedPublicConfig();
    await seedPublicConfig();

    expect(first).toMatchObject({
      source: 'live',
      fourMonthPrice: 80,
      annualPrice: 120,
    });
    expect(mockFindMany).toHaveBeenCalledTimes(1);
  });

  it('gives no figure at all, only the plans, when the database fails', async () => {
    mockFindMany.mockRejectedValue(new Error('down'));
    const { seedPublicConfig } = await load();

    const seeded = await seedPublicConfig();

    expect(seeded).toEqual({
      schemaVersion: 1,
      source: 'fallback',
      publicPlans: expect.any(Array),
    });
  });

  it('keeps serving the last real prices when the database then fails', async () => {
    jest.useFakeTimers();
    mockFindMany.mockResolvedValueOnce(ROWS);
    mockFindMany.mockRejectedValue(new Error('down'));
    const { seedPublicConfig } = await load();
    await seedPublicConfig();

    await jest.advanceTimersByTimeAsync(61_000);

    await expect(seedPublicConfig()).resolves.toMatchObject({
      fourMonthPrice: 80,
      annualPrice: 120,
    });
  });

  it('gives a new instance the last real prices another one read', async () => {
    mockFindMany.mockResolvedValueOnce(ROWS);
    mockFindMany.mockRejectedValue(new Error('down'));
    await (await load()).seedPublicConfig();

    const afterRestart = await load();

    await expect(afterRestart.seedPublicConfig()).resolves.toMatchObject({
      source: 'fallback',
      fourMonthPrice: 80,
      annualPrice: 120,
    });
  });

  it('drops a last real value older than a day', async () => {
    jest.useFakeTimers();
    mockFindMany.mockResolvedValueOnce(ROWS);
    mockFindMany.mockRejectedValue(new Error('down'));
    const { seedPublicConfig } = await load();
    await seedPublicConfig();

    await jest.advanceTimersByTimeAsync(24 * 60 * 60 * 1000 + 1_000);

    await expect(seedPublicConfig()).resolves.not.toHaveProperty('annualPrice');
  });

  it('does not hold a page back for a slow database', async () => {
    jest.useFakeTimers();
    mockFindMany.mockReturnValue(new Promise(() => {}));
    const { seedPublicConfig } = await load();

    const pending = seedPublicConfig();
    await jest.advanceTimersByTimeAsync(1_500);

    await expect(pending).resolves.not.toHaveProperty('annualPrice');
  });

  it('puts the SystemConfig prices into the server-rendered HTML', async () => {
    mockFindMany.mockResolvedValue(ROWS);
    const { seedPublicConfig } = await load();
    const { useAffiliateConfig } = await import(
      '@/lib/hooks/useAffiliateConfig'
    );
    function Prices(): React.ReactElement {
      const { annualPrice, fourMonthPrice } = useAffiliateConfig();
      return (
        <p>
          {fourMonthPrice}/{annualPrice}
        </p>
      );
    }

    const html = renderToString(
      <SWRConfig
        value={{
          fallback: { '/api/config/affiliate': await seedPublicConfig() },
        }}
      >
        <Prices />
      </SWRConfig>
    );

    expect(html.replace(/<!-- -->/g, '')).toBe('<p>80/120</p>');
  });
});
