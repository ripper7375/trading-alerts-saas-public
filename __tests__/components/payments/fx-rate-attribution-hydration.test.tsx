/**
 * The pricing section on `/` sits in its own <Suspense> boundary, so it can
 * hydrate AFTER LocaleProvider's mount effects have moved the timezone to the
 * visitor's and replaced the rate snapshot. These tests drive that order with
 * React's real server render and hydration, and assert there is no mismatch.
 */
import React, { Suspense } from 'react';

import { FxRateAttribution } from '@/components/payments/fx-rate-attribution';
import { LocaleProvider } from '@/lib/context/locale-context';
import { CURRENCY_USD_RATES, type DisplayUsdRates } from '@/lib/country-config';
import { getCountryByCode } from '@/lib/country-config';
import {
  LOCALE_STORAGE_KEY,
  preferencesFromCountry,
} from '@/lib/i18n/locale-resolver';

// These tests assert UK English, sterling and London time, so they seed the UK
// explicitly; the app's own default (no country known) is American English, USD.
const defaultPreferences = preferencesFromCountry(getCountryByCode('gb'));
import {
  serverThenLateHydrate,
  type LateHydration,
} from '../../helpers/late-hydration';

jest.mock('next/navigation', () => ({ usePathname: () => '/' }));
jest.mock('@/app/actions/locale', () => ({
  syncLocaleCookiesAction: jest.fn(async () => undefined),
}));

const NOW = new Date('2026-12-07T13:00:00.000Z');
const SERVER_TIME = '2026-12-07T12:34:00.000Z';
const REFRESHED_TIME = '2026-12-07T12:50:00.000Z';

const serverPreferences = {
  ...defaultPreferences,
  timezone: 'Europe/London',
  dateFormat: 'DMY' as const,
  timeFormat: '24h' as const,
};

function snapshot(updatedAt: string): DisplayUsdRates {
  return {
    rates: { ...CURRENCY_USD_RATES },
    source: 'live',
    provider: 'currencybeacon',
    rateUpdatedAt: updatedAt,
    fetchedAt: updatedAt,
  };
}

const fixedSnapshot: DisplayUsdRates = {
  rates: { ...CURRENCY_USD_RATES },
  source: 'fallback',
  provider: 'fixed',
  rateUpdatedAt: null,
  fetchedAt: SERVER_TIME,
};

describe('FX rate attribution hydration', () => {
  const originalFetch = global.fetch;
  let result: LateHydration | undefined;

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify(serverPreferences));
    global.fetch = jest.fn(async () => ({
      ok: true,
      json: async () => snapshot(REFRESHED_TIME),
    })) as unknown as typeof fetch;
  });

  afterEach(() => {
    result?.unmount();
    global.fetch = originalFetch;
    localStorage.clear();
    jest.useRealTimers();
  });

  async function hydrate(serverRates = snapshot(SERVER_TIME)) {
    result = await serverThenLateHydrate((gate) => (
      <LocaleProvider
        initialPreferences={serverPreferences}
        detectedTimezone="Asia/Bangkok"
        initialUsdRates={serverRates}
      >
        <Suspense fallback={null}>
          {gate}
          <FxRateAttribution />
        </Suspense>
      </LocaleProvider>
    ));
    return result;
  }

  it('hydrates without a mismatch after the timezone and rates have moved on', async () => {
    const { errors } = await hydrate();

    expect(errors).toEqual([]);
  });

  it('then shows the refreshed publication time in the visitor timezone', async () => {
    const { container } = await hydrate();

    const time = container.querySelector('time');
    expect(time).toHaveAttribute('dateTime', REFRESHED_TIME);
    expect(time).toHaveTextContent('07/12/2026 19:50');
  });

  it('hydrates without a mismatch when the rate source changed', async () => {
    const { container, errors } = await hydrate(fixedSnapshot);

    expect(errors).toEqual([]);
    expect(container).toHaveTextContent('CurrencyBeacon');
    expect(container.querySelector('time')).toHaveAttribute(
      'dateTime',
      REFRESHED_TIME
    );
  });

  it('leaves the timezone-dependent time out of the server HTML', async () => {
    const { serverHtml } = await hydrate();

    expect(serverHtml).toContain('CurrencyBeacon');
    expect(serverHtml).not.toContain('<time');
  });
});
