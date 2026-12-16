/**
 * /settings/billing for a reseller plan (Reseller M2, H-13, Clause 8.2). A
 * redeemed pass (RESELLER_CODE) and a partner's complimentary plan
 * (RESELLER_COMP) show NO price (the public list price must never stand in for
 * it), say how they were activated, and a pass is renewed on /redeem.
 */

import { render, screen } from '@testing-library/react';

import BillingSettingsPage from '@/app/settings/billing/page';
import { LocaleProvider } from '@/lib/context/locale-context';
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

const DEFAULT_ROW = {
  id: 'sub_rs',
  status: 'ACTIVE',
  planType: 'MONTHLY',
  amountUsd: null,
  currentPeriodEnd: null,
  expiresAt: '2027-02-05T12:00:00.000Z',
  renewsAutomatically: false,
  cancelAtPeriodEnd: false,
  trialEnd: null,
  paymentMethod: null,
  dLocalPaymentMethod: null,
  dLocalCountry: null,
  openInvoiceUrl: null,
  pendingPlanChange: null,
};

let response: Record<string, unknown>;

function setPlan(
  provider: 'RESELLER_CODE' | 'RESELLER_COMP',
  allowedActions: string[]
): void {
  response = {
    tier: 'PRO',
    status: 'ACTIVE',
    allowedActions,
    displayState: 'ACTIVE',
    subscription: { ...DEFAULT_ROW, provider },
    trial: { status: 'CONVERTED', hasUsedFreeTrial: true },
  };
}

beforeEach(() => {
  window.localStorage.setItem(
    LOCALE_STORAGE_KEY,
    JSON.stringify({
      countryCode: 'US',
      language: 'en-US',
      timezone: 'America/New_York',
      dateFormat: 'MDY',
      timeFormat: '12h',
      currency: 'USD',
    })
  );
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

describe('billing page, redeemed pass (RESELLER_CODE)', () => {
  beforeEach(() => setPlan('RESELLER_CODE', ['renew_now']));

  it('shows no price and never falls back to the public list price', async () => {
    renderPage();
    expect(await screen.findByText('PRO pass')).toBeInTheDocument();
    expect(screen.queryByText(/\$\s?29/)).toBeNull();
    expect(screen.queryByText(/\$\s?290/)).toBeNull();
    expect(screen.queryByText('/ month')).toBeNull();
  });

  it('says how it was activated, not that no payment method is on file', async () => {
    renderPage();
    expect(
      await screen.findByText('Activated with a PRO pass code')
    ).toBeInTheDocument();
    expect(screen.queryByText('No payment method on file.')).toBeNull();
  });

  it('sends the renewal to /redeem with a "Redeem another code" button', async () => {
    renderPage();
    const links = await screen.findAllByRole('link', {
      name: 'Redeem another code',
    });
    for (const link of links) {
      expect(link).toHaveAttribute('href', '/redeem');
    }
    expect(screen.queryByRole('link', { name: 'Renew now' })).toBeNull();
  });
});

describe("billing page, partner's complimentary plan (RESELLER_COMP)", () => {
  beforeEach(() => setPlan('RESELLER_COMP', []));

  it('shows no price and no renewal button', async () => {
    renderPage();
    expect(
      (await screen.findAllByText('Complimentary PRO for DavinTrade partners'))
        .length
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/\$\s?29/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Renew now' })).toBeNull();
    expect(
      screen.queryByRole('link', { name: 'Redeem another code' })
    ).toBeNull();
  });
});
