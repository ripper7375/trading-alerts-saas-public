/**
 * /settings/billing for a pass bought by local transfer (Remittance Agent M4b). It says how it was
 * paid, never "No payment method on file.", renews on /pay/local, and never names the agent who
 * received the money or any fee.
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

const ROW = {
  id: 'sub_rm',
  status: 'ACTIVE',
  provider: 'REMITTANCE_AGENT',
  planType: 'MONTHLY',
  amountUsd: 20,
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
          ? {
              tier: 'PRO',
              status: 'ACTIVE',
              allowedActions: ['renew_now'],
              displayState: 'ACTIVE',
              subscription: ROW,
              trial: { status: 'CONVERTED', hasUsedFreeTrial: true },
            }
          : String(url).startsWith('/api/invoices')
            ? { invoices: [] }
            : {},
    })
  ) as unknown as typeof fetch;
});

describe('billing page, local-payment pass (REMITTANCE_AGENT)', () => {
  it('says how it was paid, not that no payment method is on file', async () => {
    render(
      <LocaleProvider>
        <BillingSettingsPage />
      </LocaleProvider>
    );
    expect(
      await screen.findByText('Paid by local bank or wallet transfer')
    ).toBeInTheDocument();
    expect(screen.queryByText('No payment method on file.')).toBeNull();
  });

  it('names no agent and no fee, and renews on /pay/local', async () => {
    const { container } = render(
      <LocaleProvider>
        <BillingSettingsPage />
      </LocaleProvider>
    );
    await screen.findByText('Paid by local bank or wallet transfer');
    expect(container.textContent).not.toMatch(/agent|fee/i);
    const renew = screen.getAllByRole('link', { name: 'Renew now' });
    expect(renew.length).toBeGreaterThan(0);
    for (const link of renew) {
      expect(link).toHaveAttribute('href', '/pay/local');
    }
  });
});
