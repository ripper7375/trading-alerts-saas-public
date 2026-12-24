/**
 * /settings/billing plan card during a trial. A no-card trial (LINE or a free
 * sample) has no Subscription row and nothing is charged for it, so the card
 * shows the trial and its end date, never a price or an "Active" plan. A card
 * trial and a paid plan have a row and keep the card as it was.
 */

import { render, screen } from '@testing-library/react';

import BillingSettingsPage from '@/app/settings/billing/page';
import { LocaleProvider } from '@/lib/context/locale-context';
import de from '@/lib/i18n/dictionaries/de.json';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

jest.mock('next/navigation', () => ({
  usePathname: () => '/settings/billing',
}));
jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({ regularPrice: 29, annualPrice: 290 }),
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({
    data: { user: { id: 'u1', tier: 'PRO' } },
    status: 'authenticated',
    update: jest.fn(),
  }),
}));

const ENDS_AT = '2027-01-05T12:00:00.000Z';

const PAID_ROW = {
  id: 'sub_1',
  status: 'ACTIVE',
  provider: 'STRIPE',
  planType: 'MONTHLY',
  amountUsd: 29,
  currentPeriodEnd: ENDS_AT,
  expiresAt: null,
  renewsAutomatically: true,
  cancelAtPeriodEnd: false,
  trialEnd: null,
  paymentMethod: {
    brand: 'visa',
    last4: '4242',
    expiryMonth: 12,
    expiryYear: 2030,
  },
  dLocalPaymentMethod: null,
  dLocalCountry: null,
  openInvoiceUrl: null,
  pendingPlanChange: null,
};

let response: Record<string, unknown>;

function setResponse(
  subscription: Record<string, unknown> | null,
  trial: Record<string, unknown>
): void {
  response = {
    tier: 'PRO',
    status: subscription ? 'ACTIVE' : 'none',
    allowedActions: subscription ? ['update_card', 'cancel'] : [],
    displayState: subscription ? 'ACTIVE' : 'FREE',
    subscription,
    trial: { hasUsedFreeTrial: true, ...trial },
  };
}

function seedLocale(language: string, currency: string): void {
  window.localStorage.setItem(
    LOCALE_STORAGE_KEY,
    JSON.stringify({
      countryCode: 'US',
      language,
      timezone: 'America/New_York',
      dateFormat: 'MDY',
      timeFormat: '12h',
      currency,
    })
  );
}

beforeEach(() => {
  seedLocale('en-US', 'USD');
  global.fetch = jest.fn((url: string) =>
    Promise.resolve({
      ok: true,
      json: async () =>
        String(url).startsWith('/api/subscription')
          ? response
          : String(url).startsWith('/api/invoices')
            ? { invoices: [] }
            : {},
    })
  ) as unknown as typeof fetch;
});

const renderPage = (): void => {
  render(
    <LocaleProvider>
      <BillingSettingsPage />
    </LocaleProvider>
  );
};

describe.each([
  ['a LINE no-card trial', 'no_card'],
  ['a free sample trial', 'sample_code'],
])('billing plan card during %s', (_name, path) => {
  beforeEach(() =>
    setResponse(null, { status: 'ACTIVE', endsAt: ENDS_AT, path })
  );

  it('describes the free trial and its end date', async () => {
    renderPage();
    expect(await screen.findByText(/^Free until .*2027/)).toBeInTheDocument();
    expect(screen.getByText('Free trial')).toBeInTheDocument();
    expect(
      screen.getByText('Nothing is charged for this trial.')
    ).toBeInTheDocument();
  });

  it('shows no price and no "Active" plan', async () => {
    renderPage();
    await screen.findByText(/^Free until/);
    expect(screen.queryByText(/\$\s?29/)).toBeNull();
    expect(screen.queryByText(/\/\s*month/)).toBeNull();
    expect(screen.queryByText('Active')).toBeNull();
    expect(screen.queryByText(/Approximate price/)).toBeNull();
  });

  it('shows no approximate price in another currency either', async () => {
    seedLocale('en-US', 'GBP');
    renderPage();
    await screen.findByText(/^Free until/);
    expect(screen.queryByText(/Approximate price/)).toBeNull();
    expect(screen.queryByText(/£/)).toBeNull();
  });

  it('is translated', async () => {
    seedLocale('de', 'USD');
    renderPage();
    expect(
      await screen.findByText(de['billing.trial_card_no_charge'])
    ).toBeInTheDocument();
    expect(
      screen.getByText(de['billing.status.free_trial'])
    ).toBeInTheDocument();
  });
});

describe('billing plan card for a subscription', () => {
  it('keeps the price and the card-trial notice during a card trial', async () => {
    setResponse(
      { ...PAID_ROW, status: 'TRIALING', trialEnd: ENDS_AT },
      { status: 'ACTIVE', endsAt: ENDS_AT, path: 'card' }
    );
    renderPage();
    expect(await screen.findByText('$29.00')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Free Trial Active:')).toBeInTheDocument();
    expect(screen.queryByText(/^Free until/)).toBeNull();
    expect(screen.queryByText('Free trial')).toBeNull();
  });

  it('keeps the price and "Active" for a paying subscriber', async () => {
    setResponse(PAID_ROW, { status: 'CONVERTED', path: 'no_card' });
    renderPage();
    expect(await screen.findByText('$29.00')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.queryByText(/^Free until/)).toBeNull();
    expect(screen.queryByText('Free trial')).toBeNull();
  });
});
