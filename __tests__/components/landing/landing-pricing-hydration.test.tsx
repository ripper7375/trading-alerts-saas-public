/**
 * The prices on `/` are inside the pricing section's own <Suspense> boundary,
 * which can hydrate after the rates have been refreshed or the visitor's
 * stored currency applied. They must hydrate as the server wrote them, then
 * move to the current values.
 */
import React, { Suspense } from 'react';
import { SWRConfig } from 'swr';

import { LandingPricing } from '@/components/landing/landing-pricing';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  CURRENCY_USD_RATES,
  formatCurrencyAmount,
  type DisplayUsdRates,
} from '@/lib/country-config';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';
import {
  serverThenLateHydrate,
  type LateHydration,
} from '../../helpers/late-hydration';

// `?ref=` shows all the prices at once: struck-through, discounted and annual.
jest.mock('next/navigation', () => ({
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams('ref=CODE'),
}));
jest.mock('@/app/actions/locale', () => ({
  syncLocaleCookiesAction: jest.fn(async () => undefined),
}));

const NOW = new Date('2026-12-07T13:00:00.000Z');

const serverPreferences = {
  ...defaultPreferences,
  language: 'en-GB',
  currency: 'GBP',
};

function snapshot(updatedAt: string, gbp: number): DisplayUsdRates {
  return {
    rates: { ...CURRENCY_USD_RATES, GBP: gbp, THB: 33 },
    source: 'live',
    provider: 'currencybeacon',
    rateUpdatedAt: updatedAt,
    fetchedAt: updatedAt,
  };
}

const serverRates = snapshot('2026-12-07T12:00:00.000Z', 0.75);
const refreshedRates = snapshot('2026-12-07T12:50:00.000Z', 0.8);

/** Regular, discounted (20% off) and annual price. */
function prices(currency: string, rates: DisplayUsdRates): string[] {
  return [29, 23.2, 290].map((usd) =>
    formatCurrencyAmount(usd, {
      currency,
      language: 'en-GB',
      rates: rates.rates,
    })
  );
}

describe('landing pricing hydration', () => {
  const originalFetch = global.fetch;
  let result: LateHydration | undefined;

  // what the server reads from SystemConfig and writes into the first HTML
  const seeded = { discountPercent: 20, regularPrice: 29, annualPrice: 290 };

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    global.fetch = jest.fn(async (url: string) => ({
      ok: true,
      json: async () => (url === '/api/fx/rates' ? refreshedRates : seeded),
    })) as unknown as typeof fetch;
  });

  afterEach(() => {
    result?.unmount();
    global.fetch = originalFetch;
    localStorage.clear();
    jest.useRealTimers();
  });

  async function hydrate(storedCurrency: string) {
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify({ ...serverPreferences, currency: storedCurrency })
    );
    result = await serverThenLateHydrate((gate) => (
      <SWRConfig
        value={{
          provider: () => new Map(),
          fallback: { '/api/config/affiliate': seeded },
        }}
      >
        <LocaleProvider
          initialPreferences={serverPreferences}
          detectedTimezone={serverPreferences.timezone}
          initialUsdRates={serverRates}
        >
          <Suspense fallback={null}>
            {gate}
            <LandingPricing />
          </Suspense>
        </LocaleProvider>
      </SWRConfig>
    ));
    return result;
  }

  it.each([
    ['the rates were refreshed', 'GBP'],
    ['the stored currency was applied', 'THB'],
  ])('hydrates without a mismatch after %s', async (_, currency) => {
    const { container, serverHtml, errors } = await hydrate(currency);

    for (const price of prices('GBP', serverRates)) {
      expect(serverHtml).toContain(price);
    }
    expect(errors).toEqual([]);
    for (const price of prices(currency, refreshedRates)) {
      // Not toHaveTextContent: Intl's no-break space after `THB` would differ.
      expect(container.textContent).toContain(price);
    }
  });
});
