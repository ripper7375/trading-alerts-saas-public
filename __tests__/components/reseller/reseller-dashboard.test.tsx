/**
 * The /reseller/dashboard view (Milestone 5): contract terms, the anonymized code list, the
 * card-only checkout button (Stripe URL only), and the return banners that never mark a payment as
 * paid from the URL.
 */

import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { ResellerDashboard } from '@/components/reseller/dashboard/reseller-dashboard';
import { LocaleProvider } from '@/lib/context/locale-context';
import { LOCALE_STORAGE_KEY } from '@/lib/i18n/locale-resolver';

let search = '';
jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => '/reseller/dashboard',
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    refresh: jest.fn(),
  }),
}));

const base = {
  reseller: {
    partnerHandle: 'TON',
    status: 'ACTIVE',
    complianceStrikes: 1,
    taxDocStatus: 'PENDING',
    utmUrl: 'https://davintrade.example/?utm=ton',
  },
  contract: {
    contractNumber: 'DT-001',
    status: 'ACTIVE',
    startDate: '2026-12-01T00:00:00.000Z',
    endDate: '2027-01-01T00:00:00.000Z',
    daysRemaining: 12,
    codeDurationDays: 30,
    codePriceUsd: '8.00',
    maxUnpaidCodes: 10,
    remittanceSlaHours: 48,
    bonusRatePer1kUsd: '1.00',
    bonusCapUsd: '50.00',
    bonusWindowDays: 30,
    minGeoSharePct: '60.00',
    eligibleCountries: ['US'],
    terminationEffectiveAt: null,
  },
  inventory: {
    pendingPayment: 2,
    active: 1,
    redeemed: 1,
    revoked: 0,
    expired: 0,
  },
  canPayByCard: true,
  codes: [
    {
      id: 'c1',
      sequenceLabel: 'TON-001',
      status: 'PENDING_PAYMENT',
      code: 'DAVIN-TON-AAAAAAAAAA',
      redeemedAt: null,
      pendingExpiresAt: '2027-01-01T00:00:00.000Z',
      settlementId: null,
      unlockedAt: null,
    },
    {
      id: 'c2',
      sequenceLabel: 'TON-002',
      status: 'PENDING_PAYMENT',
      code: 'DAVIN-TON-BBBBBBBBBB',
      redeemedAt: null,
      pendingExpiresAt: '2027-01-01T00:00:00.000Z',
      settlementId: null,
      unlockedAt: null,
    },
    {
      id: 'c3',
      sequenceLabel: 'TON-003',
      status: 'ACTIVE',
      code: 'DAVIN-TON-CCCCCCCCCC',
      redeemedAt: null,
      pendingExpiresAt: '2027-01-01T00:00:00.000Z',
      settlementId: 's0',
      unlockedAt: '2026-12-02T00:00:00.000Z',
    },
    {
      id: 'c4',
      sequenceLabel: 'TON-004',
      status: 'REDEEMED',
      code: null,
      redeemedAt: '2026-12-10T10:00:00.000Z',
      pendingExpiresAt: '2027-01-01T00:00:00.000Z',
      settlementId: 's0',
      unlockedAt: '2026-12-02T00:00:00.000Z',
    },
  ],
  settlements: [
    {
      id: 'set1',
      reference: 'RS23456789AB',
      paymentMethod: 'STRIPE_CHECKOUT',
      status: 'PENDING_VERIFICATION',
      codeCount: 2,
      totalUsd: '16.00',
      hasSlip: false,
      paidAt: null,
      createdAt: '2026-12-15T00:00:00.000Z',
    },
  ],
  videos: [],
  bonusClaims: [],
};

let fetchMock: jest.Mock;
const assign = jest.fn();

function setPrefs(): void {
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
}

function reply(url: string, init?: RequestInit): Promise<unknown> {
  if (url === '/api/reseller/dashboard') {
    return Promise.resolve({ ok: true, status: 200, json: async () => base });
  }
  if (
    url === '/api/reseller/settlements/stripe-checkout' &&
    init?.method === 'POST'
  ) {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({
        checkoutUrl: checkoutUrl,
        settlementId: 'set2',
        reference: 'RSX',
      }),
    });
  }
  return Promise.reject(new Error(`unexpected ${url}`));
}
let checkoutUrl = 'https://checkout.stripe.com/c/pay/cs_test_1';

function mount() {
  return render(
    <LocaleProvider>
      <ResellerDashboard />
    </LocaleProvider>
  );
}

beforeEach(() => {
  jest.resetAllMocks();
  search = '';
  setPrefs();
  checkoutUrl = 'https://checkout.stripe.com/c/pay/cs_test_1';
  fetchMock = jest.fn((url: string, init?: RequestInit) => reply(url, init));
  global.fetch = fetchMock as unknown as typeof fetch;
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...window.location, assign },
  });
});

describe('overview', () => {
  it("shows the partner's own contract terms and inventory, and no redeemer data", async () => {
    mount();

    const contract = await screen.findByTestId('reseller-contract');
    expect(within(contract).getByText('DT-001')).toBeInTheDocument();
    expect(within(contract).getByText('$8.00')).toBeInTheDocument();
    expect(within(contract).getByText('12 days left')).toBeInTheDocument();
    expect(screen.getByTestId('reseller-inventory')).toHaveTextContent('2');
    expect(document.body.textContent).not.toMatch(
      /redeemedBy|country|user id/i
    );
  });
});

describe('codes and card checkout', () => {
  async function openCodes(): Promise<void> {
    mount();
    await screen.findByTestId('reseller-contract');
    fireEvent.click(screen.getByRole('tab', { name: 'Codes and payment' }));
  }

  it('shows the code only while it can be used, and nothing for a redeemed one', async () => {
    await openCodes();

    const table = await screen.findByTestId('reseller-codes');
    expect(within(table).getByText('DAVIN-TON-AAAAAAAAAA')).toBeInTheDocument();
    expect(within(table).getByText('DAVIN-TON-CCCCCCCCCC')).toBeInTheDocument();
    expect(table).not.toHaveTextContent('DAVIN-TON-DDDDDDDDDD');
    const redeemedRow = within(table).getByText('TON-004').closest('tr')!;
    expect(within(redeemedRow).queryByText(/DAVIN-/)).toBeNull();
  });

  it('pays for the selected unpaid codes: posts only their ids and goes to the Stripe URL', async () => {
    await openCodes();
    await screen.findByTestId('reseller-codes');

    fireEvent.click(screen.getByLabelText('TON-001'));
    fireEvent.click(screen.getByLabelText('TON-002'));
    expect(screen.getByTestId('reseller-pay-box')).toHaveTextContent(
      'Total: $16.00'
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Pay now with card (Stripe)' })
    );

    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        'https://checkout.stripe.com/c/pay/cs_test_1'
      )
    );
    const post = fetchMock.mock.calls.find(
      ([url]) => url === '/api/reseller/settlements/stripe-checkout'
    )!;
    expect(JSON.parse((post[1] as RequestInit).body as string)).toEqual({
      codeIds: ['c1', 'c2'],
    });
  });

  it('does not navigate anywhere but stripe.com', async () => {
    checkoutUrl = 'https://evil.example/pay';
    await openCodes();
    await screen.findByTestId('reseller-codes');
    fireEvent.click(screen.getByLabelText('TON-001'));

    fireEvent.click(
      screen.getByRole('button', { name: 'Pay now with card (Stripe)' })
    );

    await screen.findByRole('alert');
    expect(assign).not.toHaveBeenCalled();
  });

  it('keeps the pay button off until a code is chosen and lists the payment status from the server', async () => {
    await openCodes();
    await screen.findByTestId('reseller-codes');

    expect(
      screen.getByRole('button', { name: 'Pay now with card (Stripe)' })
    ).toBeDisabled();
    expect(screen.getByTestId('reseller-settlements')).toHaveTextContent(
      'Card (Stripe)'
    );
    expect(screen.getByTestId('reseller-settlements')).toHaveTextContent(
      'Waiting for payment'
    );
  });
});

describe('return from Stripe', () => {
  it('?checkout=success shows the waiting banner and never marks the payment as paid', async () => {
    search = 'checkout=success';
    mount();

    expect(
      await screen.findByTestId('reseller-checkout-success')
    ).toBeInTheDocument();
    const settlements = await screen.findByTestId('reseller-settlements');
    // the server still says PENDING_VERIFICATION: so does the page
    expect(settlements).toHaveTextContent('Waiting for payment');
    expect(settlements).not.toHaveTextContent('Confirmed');
  });

  it('?checkout=cancelled says the codes are still waiting', async () => {
    search = 'checkout=cancelled';
    mount();

    expect(
      await screen.findByTestId('reseller-checkout-cancelled')
    ).toBeInTheDocument();
  });
});

describe('a failed load', () => {
  it('shows an error and a retry, not a blank page', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve({ ok: false, status: 500, json: async () => ({}) })
    );
    mount();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be loaded'
    );
    expect(
      screen.getByRole('button', { name: 'Try again' })
    ).toBeInTheDocument();
  });
});
