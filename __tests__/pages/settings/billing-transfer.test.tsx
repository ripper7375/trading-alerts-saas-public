/**
 * /settings/billing for a plan paid by bank transfer (WP-B6). It is prepaid
 * like a dLocal plan: it ends on a date and is renewed by paying again, and
 * "Renew now" must open the transfer page, not the card or dLocal checkout.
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

const subscription = {
  tier: 'PRO',
  status: 'ACTIVE',
  allowedActions: ['renew_now'],
  displayState: 'EXPIRING',
  subscription: {
    id: 'sub_bt',
    status: 'ACTIVE',
    provider: 'BANK_TRANSFER',
    planType: 'FOUR_MONTH',
    amountUsd: 80,
    currentPeriodEnd: null,
    expiresAt: '2026-12-05T12:00:00.000Z',
    renewsAutomatically: false,
    cancelAtPeriodEnd: false,
    trialEnd: null,
    paymentMethod: null,
    dLocalPaymentMethod: null,
    dLocalCountry: null,
    openInvoiceUrl: null,
    pendingPlanChange: null,
  },
  trial: { status: 'CONVERTED', hasUsedFreeTrial: true },
};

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
          ? subscription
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

describe('billing page, bank-transfer plan', () => {
  it('sends "Renew now" to the transfer page', async () => {
    renderPage();
    const links = await screen.findAllByRole('link', { name: 'Renew now' });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute('href', '/checkout/transfer');
    }
  });

  it('says how it was paid, not that no payment method is on file', async () => {
    renderPage();
    expect(
      await screen.findByText('Paid by bank transfer or PromptPay')
    ).toBeInTheDocument();
    expect(screen.queryByText('No payment method on file.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Update card' })).toBeNull();
  });
});
