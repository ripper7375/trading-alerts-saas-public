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
  stripeCheckoutEnabled: true,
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
      soldReportedAt: null,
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
      soldReportedAt: null,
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
      soldReportedAt: null,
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
      soldReportedAt: null,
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
  if (url === '/api/reseller/codes/report-sold' && init?.method === 'POST') {
    return Promise.resolve({
      ok: reportReply.ok,
      status: reportReply.status,
      json: async () => reportReply.body,
    });
  }
  return Promise.reject(new Error(`unexpected ${url}`));
}
let checkoutUrl = 'https://checkout.stripe.com/c/pay/cs_test_1';
let reportReply: {
  ok: boolean;
  status: number;
  body: Record<string, unknown>;
} = {
  ok: true,
  status: 200,
  body: { reported: 2, soldReportedAt: '2026-12-17T09:00:00.000Z' },
};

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
  reportReply = {
    ok: true,
    status: 200,
    body: { reported: 2, soldReportedAt: '2026-12-17T09:00:00.000Z' },
  };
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

describe('card checkout switched off and USDT (Milestone 6a)', () => {
  const txid = 'AB'.repeat(32);

  async function openCodes(): Promise<void> {
    mount();
    await screen.findByTestId('reseller-contract');
    fireEvent.click(screen.getByRole('tab', { name: 'Codes and payment' }));
    await screen.findByTestId('reseller-codes');
  }

  it('shows no card button while stripeCheckoutEnabled is false, and keeps the USDT card', async () => {
    base.stripeCheckoutEnabled = false;
    try {
      await openCodes();

      expect(
        screen.queryByRole('button', { name: 'Pay now with card (Stripe)' })
      ).toBeNull();
      expect(screen.getByTestId('reseller-pay-box')).not.toHaveTextContent(
        'Card payments only'
      );
      expect(screen.getByTestId('reseller-usdt-box')).toHaveTextContent(
        "Submissions <= 09:00 ICT (UTC+7) enter today's 10:00 ICT activation batch"
      );
    } finally {
      base.stripeCheckoutEnabled = true;
    }
  });

  it('submits the selected codes and the TXID, then shows the activation batch and a wallet warning', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      url === '/api/reseller/settlements/usdt-submit'
        ? Promise.resolve({
            ok: true,
            status: 201,
            json: async () => ({
              cutoffBatchDate: '2026-12-21T03:00:00.000Z',
              warnings: ['SOURCE_WALLET_MISMATCH'],
            }),
          })
        : reply(url, init)
    );
    await openCodes();

    const box = screen.getByTestId('reseller-usdt-box');
    const submit = within(box).getByRole('button', { name: 'Submit transfer' });
    fireEvent.click(screen.getByLabelText('TON-001'));
    expect(box).toHaveTextContent('Amount to send: 8.00 USDT');
    expect(submit).toBeDisabled();
    fireEvent.change(within(box).getByLabelText(/Transaction ID/), {
      target: { value: txid },
    });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    expect(
      await screen.findByText(/Transfer submitted for checking/)
    ).toHaveTextContent('12/21/2026, 10:00 ICT');
    expect(
      screen.getByText(/differs from your registered wallet/)
    ).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(
      ([url]) => url === '/api/reseller/settlements/usdt-submit'
    )!;
    expect(JSON.parse((post[1] as RequestInit).body as string)).toEqual({
      codeIds: ['c1'],
      txid,
    });
  });

  it('says so when the TXID was already used', async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      url === '/api/reseller/settlements/usdt-submit'
        ? Promise.resolve({
            ok: false,
            status: 409,
            json: async () => ({ code: 'DUPLICATE_PAYMENT_PROOF' }),
          })
        : reply(url, init)
    );
    await openCodes();

    const box = screen.getByTestId('reseller-usdt-box');
    fireEvent.click(screen.getByLabelText('TON-001'));
    fireEvent.change(within(box).getByLabelText(/Transaction ID/), {
      target: { value: txid },
    });
    fireEvent.click(
      within(box).getByRole('button', { name: 'Submit transfer' })
    );

    expect(await within(box).findByRole('alert')).toHaveTextContent(
      'That TXID was already submitted.'
    );
  });
});

describe('Mark Sold / Report Sale', () => {
  const reportCall = () =>
    fetchMock.mock.calls.find(
      ([url]) => url === '/api/reseller/codes/report-sold'
    );

  async function openCodes(): Promise<void> {
    mount();
    await screen.findByTestId('reseller-contract');
    fireEvent.click(screen.getByRole('tab', { name: 'Codes and payment' }));
    await screen.findByTestId('reseller-codes');
  }

  it('keeps the button off until an unreported unpaid code is chosen, and states the SLA window', async () => {
    await openCodes();

    expect(
      screen.getByRole('button', { name: 'Mark Sold / Report Sale' })
    ).toBeDisabled();
    expect(screen.getByTestId('reseller-report-sold-box')).toHaveTextContent(
      '48-hour window'
    );
  });

  it('reports only the chosen codes (ids only) and shows the confirmation', async () => {
    await openCodes();

    fireEvent.click(screen.getByLabelText('TON-001'));
    fireEvent.click(screen.getByLabelText('TON-002'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Mark Sold / Report Sale' })
    );

    await screen.findByText(/2 code\(s\) reported as sold/);
    expect(
      JSON.parse((reportCall()![1] as RequestInit).body as string)
    ).toEqual({
      codeIds: ['c1', 'c2'],
    });
    // the dashboard is reloaded so the SLA badge appears
    expect(
      fetchMock.mock.calls.filter(([u]) => u === '/api/reseller/dashboard')
        .length
    ).toBeGreaterThanOrEqual(2);
  });

  it('sends the collection date and time the partner typed, as an ISO instant', async () => {
    await openCodes();

    fireEvent.click(screen.getByLabelText('TON-001'));
    fireEvent.change(screen.getByLabelText(/Date and time you collected/), {
      target: { value: '2026-12-16T08:30' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Mark Sold / Report Sale' })
    );

    await screen.findByRole('status');
    const body = JSON.parse((reportCall()![1] as RequestInit).body as string);
    expect(body.codeIds).toEqual(['c1']);
    expect(body.soldAt).toBe(new Date('2026-12-16T08:30').toISOString());
  });

  it.each([
    ['ALREADY_REPORTED', 409, /already reported/],
    ['INVALID_SOLD_AT', 400, /collection date must not be in the future/],
    ['NOT_FOUND', 404, /already reported or are no longer unpaid/],
  ])('shows a plain message for %s', async (code, status, message) => {
    reportReply = { ok: false, status, body: { code } };
    await openCodes();

    fireEvent.click(screen.getByLabelText('TON-001'));
    fireEvent.click(
      screen.getByRole('button', { name: 'Mark Sold / Report Sale' })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('shows a Sold badge, the report time and the pay-by time on a reported code, which cannot be reported twice', async () => {
    const original = base.codes[0]!;
    base.codes[0] = {
      ...original,
      soldReportedAt: '2026-12-16T10:00:00.000Z',
    } as unknown as typeof original;
    try {
      await openCodes();

      const row = screen.getByText('TON-001').closest('tr')!;
      expect(within(row).getByTestId('reseller-code-sold')).toHaveTextContent(
        'Sold'
      );
      expect(within(row).getByTestId('reseller-code-sold')).toHaveTextContent(
        /Pay by/
      );
      // it can still be paid for, but choosing only it leaves "Report" disabled
      fireEvent.click(screen.getByLabelText('TON-001'));
      expect(
        screen.getByRole('button', { name: 'Mark Sold / Report Sale' })
      ).toBeDisabled();
      expect(
        screen.getByRole('button', { name: 'Pay now with card (Stripe)' })
      ).toBeEnabled();
    } finally {
      base.codes[0] = original;
    }
  });
});

describe('a customer waiting on a code (claim on redeem)', () => {
  it('says since when, lets the unfunded code be copied and counts it on the overview', async () => {
    const original = base.codes[0]!;
    base.codes[0] = {
      ...original,
      customerWaitingSince: '2026-12-16T10:00:00.000Z',
    } as unknown as typeof original;
    Object.assign(base.inventory, { waitingCustomers: 1 });
    Object.assign(base, { claimsEnabled: true });
    try {
      mount();
      await screen.findByTestId('reseller-contract');
      expect(screen.getByTestId('reseller-waiting-count')).toHaveTextContent(
        'Customers waiting for your payment: 1'
      );
      fireEvent.click(screen.getByRole('tab', { name: 'Codes and payment' }));
      const row = (await screen.findByText('TON-001')).closest('tr')!;
      expect(
        within(row).getByTestId('reseller-code-waiting')
      ).toHaveTextContent(/Customer waiting since/);
      expect(
        within(row).getByRole('button', { name: 'Copy' })
      ).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/claimedByUserId/);
    } finally {
      base.codes[0] = original;
      delete (base.inventory as Record<string, unknown>)['waitingCustomers'];
      delete (base as Record<string, unknown>)['claimsEnabled'];
    }
  });

  it('offers no copy of an unpaid code while claims are off', async () => {
    mount();
    await screen.findByTestId('reseller-contract');
    fireEvent.click(screen.getByRole('tab', { name: 'Codes and payment' }));
    const unpaid = base.codes.find((c) => c.status === 'PENDING_PAYMENT')!;
    const row = (await screen.findByText(unpaid.sequenceLabel)).closest('tr')!;
    expect(within(row).queryByRole('button', { name: 'Copy' })).toBeNull();
  });

  it('shows no count and no notice when nobody waits', async () => {
    mount();
    await screen.findByTestId('reseller-contract');
    expect(screen.queryByTestId('reseller-waiting-count')).toBeNull();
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

describe('the Reviews tab (ratings and reviews)', () => {
  it('is offered only while reviews are on', async () => {
    mount();
    await screen.findByTestId('reseller-contract');
    expect(screen.queryByRole('tab', { name: 'Reviews' })).toBeNull();
  });

  it('opens the reviews', async () => {
    Object.assign(base, { reviewsEnabled: true });
    const usual = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string, init?: RequestInit) =>
      url.startsWith('/api/reseller/reviews')
        ? Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              reviews: [],
              page: 1,
              totalPages: 1,
              ratingCount: 0,
              ratingAverage: null,
            }),
          })
        : usual(url, init)
    );
    try {
      mount();
      await screen.findByTestId('reseller-contract');
      fireEvent.click(screen.getByRole('tab', { name: 'Reviews' }));
      expect(await screen.findByTestId('reseller-reviews')).toBeInTheDocument();
    } finally {
      delete (base as Record<string, unknown>)['reviewsEnabled'];
    }
  });
});

describe('customers with an open problem (steps 4.5 and 6.5)', () => {
  it('shows how many, and nothing about who', async () => {
    Object.assign(base.inventory, { openProblemCases: 2 });
    try {
      mount();
      await screen.findByTestId('reseller-contract');
      expect(screen.getByTestId('reseller-problem-count')).toHaveTextContent(
        'Customers with an open problem: 2'
      );
    } finally {
      delete (base.inventory as Record<string, unknown>)['openProblemCases'];
    }
  });

  it('says nothing when there is none', async () => {
    mount();
    await screen.findByTestId('reseller-contract');
    expect(screen.queryByTestId('reseller-problem-count')).toBeNull();
  });
});
