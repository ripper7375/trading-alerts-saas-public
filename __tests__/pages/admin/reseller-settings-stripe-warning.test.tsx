/**
 * /admin/settings/reseller: the Stripe Checkout switch carries the owner's warning.
 *
 * The reseller agreement states no card payment (the Stripe Payment Link was removed), so the
 * admin who can turn card checkout on has to see that next to the switch, whether it is on or off.
 */

import { render as rtlRender, screen } from '@testing-library/react';
import React from 'react';

import ResellerSettingsPage from '@/app/admin/settings/reseller/page';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

const WARNING =
  'Do not switch on due to no agreement stated in reseller contract';

function render(ui: React.ReactElement) {
  return rtlRender(ui, { wrapper: LocaleProvider });
}

function settingsResponse(stripeCheckoutEnabled: boolean) {
  const meta = (value: unknown) => ({
    key: 'k',
    value,
    default: value,
    source: 'default',
    description: '',
    updatedBy: null,
    updatedAt: null,
    lastChange: null,
  });
  const numbers = Object.fromEntries(
    [
      'wholesalePriceUsd',
      'retailPriceUsd',
      'viewBonusRatePer1kUsd',
      'viewBonusCapUsd',
      'codeDurationDays',
      'defaultBatchSize',
      'maxUnpaidCodes',
      'pendingCodeTtlDays',
      'remittanceSlaHours',
      'viewBonusWindowDays',
      'viewBonusGraceDays',
      'minGeoSharePct',
      'maxBonusVideosPerContract',
      'bonusMinPayoutUsd',
      'buyerMaxWaitingClaims',
      'raisedUnpaidCapMax',
      'trustedMinOnTimePct',
      'trustedMinRating',
      'trustedMinReviews',
    ].map((name) => [name, meta(1)])
  );
  return {
    settings: {
      ...numbers,
      enabled: meta(false),
      claimEnabled: meta(false),
      reviewsEnabled: meta(false),
      stripeCheckoutEnabled: meta(stripeCheckoutEnabled),
      eligibleCountries: meta([]),
      bonusGeoMode: meta('VIEWS_ONLY'),
      bonusGeoPlatforms: meta([]),
      allowedPlatforms: meta([]),
    },
    effective: { enabled: false, envKillSwitch: false },
    moneyUnset: [],
    recentChanges: [],
    version: null,
  };
}

beforeEach(() => {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, 'en-US');
});

afterEach(() => {
  window.localStorage.clear();
  jest.restoreAllMocks();
});

describe.each([false, true])(
  'Stripe Checkout switch (switched on: %s)',
  (stripeCheckoutEnabled) => {
    it('shows the warning next to the switch', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => settingsResponse(stripeCheckoutEnabled),
      }) as unknown as typeof fetch;

      render(<ResellerSettingsPage />);

      const toggle = await screen.findByTestId('switch-stripeCheckoutEnabled');
      const warning = screen.getByTestId('warning-stripeCheckoutEnabled');
      expect(warning).toHaveTextContent(WARNING);
      // the switch is described by the warning, so a screen reader reads it with the control
      expect(toggle).toHaveAccessibleDescription(WARNING);
      // a note, not a lock: the owner still decides
      expect(toggle).toBeEnabled();
    });
  }
);

describe('claim on redeem settings', () => {
  it('shows the claim switch and the three claim numbers', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => settingsResponse(false),
    }) as unknown as typeof fetch;

    render(<ResellerSettingsPage />);

    const toggle = await screen.findByTestId('switch-claimEnabled');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    for (const label of [
      'Waiting codes per buyer account',
      'Highest raised unpaid-code ceiling',
      'Trusted reseller: paid on time (%)',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });
});

describe('ratings and reviews settings', () => {
  it('shows the reviews switch and the two rating criteria', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => settingsResponse(false),
    }) as unknown as typeof fetch;

    render(<ResellerSettingsPage />);

    const toggle = await screen.findByTestId('switch-reviewsEnabled');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    for (const label of [
      'Trusted reseller: rating average',
      'Trusted reseller: number of reviews',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });
});
