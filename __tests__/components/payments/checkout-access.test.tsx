/**
 * Who `CheckoutAccess` lets through to the pay buttons. A PRO account is
 * stopped, except one whose PRO is only a running trial: it may subscribe
 * before the trial ends. The server decides again when money is asked for.
 * (The dLocal renewal exception is covered by dlocal-renewal.test.tsx.)
 */
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const mockUseSession = jest.fn();
const mockFetch = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: () => '/checkout',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: jest.fn() }),
}));
jest.mock('next-auth/react', () => ({ useSession: () => mockUseSession() }));
jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
  }),
}));

import { CheckoutAccess } from '@/components/payments/checkout-access';

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number) =>
  new Date(Date.now() + days * DAY).toISOString();

const read = (body: unknown, ok = true) =>
  mockFetch.mockResolvedValue({ ok, json: async () => body });

const show = () =>
  render(
    <CheckoutAccess>
      <p>pay buttons</p>
    </CheckoutAccess>
  );

const alreadyPro = () => screen.findByText("You're Already a PRO Member");

describe('CheckoutAccess', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = mockFetch as unknown as typeof fetch;
    mockUseSession.mockReturnValue({
      data: { user: { tier: 'PRO' } },
      status: 'authenticated',
    });
  });
  afterEach(cleanup);

  it('lets a FREE account through without reading the subscription', () => {
    mockUseSession.mockReturnValue({
      data: { user: { tier: 'FREE' } },
      status: 'authenticated',
    });

    show();

    expect(screen.getByText('pay buttons')).toBeInTheDocument();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('lets a PRO account that is only in a running trial through', async () => {
    read({
      subscription: null,
      trial: { status: 'ACTIVE', endsAt: inDays(5) },
    });

    show();

    expect(await screen.findByText('pay buttons')).toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledWith('/api/subscription');
  });

  it.each([
    ['has no trial', { subscription: null, trial: { status: 'NOT_STARTED' } }],
    [
      'has a trial that ended',
      { subscription: null, trial: { status: 'ACTIVE', endsAt: inDays(-1) } },
    ],
    [
      'has a trial with no end date',
      { subscription: null, trial: { status: 'ACTIVE', endsAt: null } },
    ],
    [
      'has already converted its trial',
      { subscription: null, trial: { status: 'CONVERTED', endsAt: inDays(5) } },
    ],
    [
      'holds a plan although the trial still says ACTIVE',
      {
        subscription: { provider: 'STRIPE' },
        trial: { status: 'ACTIVE', endsAt: inDays(5) },
      },
    ],
  ])('stops a PRO account that %s', async (_label, body) => {
    read(body);

    show();

    expect(await alreadyPro()).toBeInTheDocument();
    expect(screen.queryByText('pay buttons')).not.toBeInTheDocument();
  });

  it('stops a PRO account when the subscription cannot be read', async () => {
    read({}, false);

    show();

    expect(await alreadyPro()).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText('pay buttons')).not.toBeInTheDocument()
    );
  });
});
