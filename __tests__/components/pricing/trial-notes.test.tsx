/**
 * The 7-day free trial wording on /pricing (owner's order, 2026-12-12):
 * - the line under each paid button only for a visitor the card checkout gives
 *   the trial to (signed out, or an account that never used one);
 * - how to cancel without a charge, and the expiry in the reader's own timezone:
 *   running (now + 7 days) before subscribing, fixed at the real end during the
 *   trial, absent for everyone else;
 * - what the card is charged, in USD, stressed in red.
 */
import fs from 'fs';
import path from 'path';

import { act, render, screen, waitFor } from '@testing-library/react';

const dictionary = JSON.parse(
  fs
    .readFileSync(
      path.join(process.cwd(), 'lib/i18n/dictionaries/en-US.json'),
      'utf8'
    )
    .replace(/^﻿/, '')
) as Record<string, string>;

let mockStatus: 'loading' | 'unauthenticated' | 'authenticated' =
  'unauthenticated';
let mockCurrency = 'USD';
const mockFetch = jest.fn();

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: mockStatus }),
}));
jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) =>
      jest
        .requireActual('@/lib/billing/plan-terms-text')
        .fillPlanTerms(dictionary[key] ?? fallback ?? key),
    formatCurrency: (usd: number) => `$${usd.toFixed(2)}`,
    formatDateTime: (value: Date) => `AT(${new Date(value).toISOString()})`,
    timezone: 'Asia/Bangkok',
    currency: mockCurrency,
    language: 'en-US',
  }),
}));
jest.mock('@/components/payments/fx-rate-attribution', () => ({
  FxRateAttribution: () => null,
}));
jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({
    regularPrice: 20,
    fourMonthPrice: 80,
    annualPrice: 120,
    annualSavingsPercent: 50,
    pricingV2: true,
  }),
}));

import { TierComparison } from '@/components/pricing/tier-comparison';
import { TrialFootnote } from '@/components/pricing/trial-footnote';

const NOW = new Date('2026-12-12T00:00:00.000Z');
const SEVEN_DAYS_LATER = '2026-12-19T00:00:00.000Z';

function subscriptionAnswer(body: unknown): void {
  mockFetch.mockResolvedValue({ ok: true, json: async () => body });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  mockStatus = 'unauthenticated';
  mockCurrency = 'USD';
  global.fetch = mockFetch;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('a visitor who is not signed in (about to subscribe)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
  });

  it('is told about the trial under both paid buttons', () => {
    render(<TierComparison />);
    expect(screen.getAllByTestId('trial-badge')).toHaveLength(2);
    for (const badge of screen.getAllByTestId('trial-badge')) {
      expect(badge).toHaveTextContent(
        '7-Day Free Trial for First Time PRO Subscription'
      );
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('can reach the cancel page, whose link is the red CANCEL PLAN', () => {
    render(<TierComparison />);
    const link = screen.getByTestId('trial-cancel-link');
    expect(link).toHaveAttribute('href', '/settings/billing/cancel');
    expect(link).toHaveTextContent('Cancel Plan');
    expect(link.className).toMatch(/text-red-600/);
    expect(link.className).toMatch(/uppercase/);
    expect(screen.getByTestId('trial-footnote')).toHaveTextContent(
      'without any charge'
    );
  });

  it('sees the expiry seven days from now, in their own timezone, and it runs', () => {
    render(<TierComparison />);
    expect(screen.getByTestId('trial-expiry')).toHaveTextContent(
      `AT(${SEVEN_DAYS_LATER}) (GMT+7)`
    );
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(screen.getByTestId('trial-expiry')).toHaveTextContent(
      'AT(2026-12-19T00:01:00.000Z) (GMT+7)'
    );
  });
});

describe('a signed-in account', () => {
  beforeEach(() => {
    mockStatus = 'authenticated';
  });

  it('that never used a trial is told as a visitor is', async () => {
    subscriptionAnswer({
      displayState: 'FREE',
      subscription: null,
      trial: { status: 'NONE', endsAt: null, eligibleForCardTrial: true },
    });
    render(<TierComparison />);
    await waitFor(() =>
      expect(screen.getAllByTestId('trial-badge')).toHaveLength(2)
    );
    expect(mockFetch).toHaveBeenCalledWith('/api/subscription');
    expect(await screen.findByTestId('trial-expiry')).toHaveTextContent('AT(');
  });

  it('that has used its trial sees none of it', async () => {
    subscriptionAnswer({
      displayState: 'ACTIVE',
      subscription: { trialEnd: null },
      trial: { status: 'CONVERTED', endsAt: null, eligibleForCardTrial: false },
    });
    render(<TierComparison />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('trial-badge')).toBeNull();
    expect(screen.queryByTestId('trial-footnote')).toBeNull();
  });

  it('in its trial sees where to cancel and the real end, which does not run', async () => {
    subscriptionAnswer({
      displayState: 'TRIALING',
      subscription: { trialEnd: '2099-12-15T10:00:00.000Z' },
      trial: { status: 'NONE', endsAt: null, eligibleForCardTrial: false },
    });
    render(<TierComparison />);
    await waitFor(() =>
      expect(screen.getByTestId('trial-expiry')).toHaveTextContent(
        'ends on AT(2099-12-15T10:00:00.000Z) (GMT+7)'
      )
    );
    // the offer line is for those who have not used the trial yet
    expect(screen.queryByTestId('trial-badge')).toBeNull();
    expect(screen.getByTestId('trial-cancel-link')).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
    });
    expect(screen.getByTestId('trial-expiry')).toHaveTextContent(
      'AT(2099-12-15T10:00:00.000Z) (GMT+7)'
    );
  });

  it('in a no-card or free sample trial sees the end date and no cancel line', async () => {
    subscriptionAnswer({
      displayState: 'FREE',
      subscription: null,
      trial: {
        status: 'ACTIVE',
        endsAt: '2099-12-15T10:00:00.000Z',
        eligibleForCardTrial: false,
        path: 'sample_code',
      },
    });
    render(<TierComparison />);
    await waitFor(() =>
      expect(screen.getByTestId('trial-expiry')).toHaveTextContent(
        'ends on AT(2099-12-15T10:00:00.000Z) (GMT+7)'
      )
    );
    expect(screen.queryByTestId('trial-cancel-link')).toBeNull();
    expect(screen.getByTestId('trial-footnote')).not.toHaveTextContent(
      'Cancel Plan'
    );
  });

  it('whose trial has already ended sees nothing about it', async () => {
    subscriptionAnswer({
      displayState: 'TRIALING',
      subscription: { trialEnd: '2020-01-01T00:00:00.000Z' },
      trial: { status: 'NONE', endsAt: null, eligibleForCardTrial: false },
    });
    render(<TierComparison />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('trial-badge')).toBeNull();
    expect(screen.queryByTestId('trial-footnote')).toBeNull();
    expect(screen.queryByTestId('trial-expiry')).toBeNull();
  });

  it('whose subscription cannot be read promises nothing', async () => {
    mockFetch.mockResolvedValue({ ok: false, json: async () => ({}) });
    render(<TierComparison />);
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('trial-badge')).toBeNull();
    expect(screen.queryByTestId('trial-footnote')).toBeNull();
  });
});

describe('a trial that ends while the page is open', () => {
  it('takes the cancel line and the expiry away at the end', () => {
    jest.useFakeTimers({ now: NOW });
    const endsAt = new Date(NOW.getTime() + 5_000);
    render(
      <TrialFootnote
        offer={{ phase: 'in_trial', endsAt, hasCardSubscription: true }}
      />
    );

    expect(screen.getByTestId('trial-expiry')).toHaveTextContent(
      `ends on AT(${endsAt.toISOString()}) (GMT+7)`
    );
    act(() => {
      jest.advanceTimersByTime(6_000);
    });
    expect(screen.queryByTestId('trial-footnote')).toBeNull();
  });
});

describe('what the card is charged', () => {
  it('is red and bold when prices are shown in another currency', () => {
    mockCurrency = 'THB';
    render(<TierComparison />);
    const note = screen.getByTestId('card-charge-note');
    expect(note).toHaveTextContent(
      'Card payments are charged in USD ($80.00 / 4 months, $120.00 / year)'
    );
    expect(note.className).toMatch(/text-red-600/);
    expect(note.className).toMatch(/font-extrabold/);
    // the rest of the sentence is not stressed, and no marker is left on screen
    expect(note.parentElement).toHaveTextContent('and your bank converts them');
    expect(note.parentElement?.textContent).not.toContain('**');
  });
});
