/**
 * Public pricing surfaces while the server says four-month and yearly are on
 * sale (WP-A3). Rendered with the real English dictionary, so the copy itself
 * is checked: no surface may offer or price a monthly plan, and every price is
 * the live SystemConfig figure (a deliberately odd 95 and 205, not 80 / 290).
 */
import fs from 'fs';
import path from 'path';

import { fireEvent, render, screen, within } from '@testing-library/react';

const dictionary = JSON.parse(
  fs
    .readFileSync(
      path.join(process.cwd(), 'lib/i18n/dictionaries/en-US.json'),
      'utf8'
    )
    .replace(/^﻿/, '')
) as Record<string, string>;

let mockPathname = '/checkout';
let mockSearchParams = new URLSearchParams();
const mockRedirect = jest.fn();
const mockFetch = jest.fn();
/** Units of the viewer's currency per USD; 1 unless a test changes it. */
let mockRate = 1;

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
  redirect: (...a: unknown[]) => mockRedirect(...a),
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({
    data: { user: { id: 'buyer-1', tier: 'FREE' } },
    status: 'authenticated',
  }),
}));
jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => dictionary[key] ?? fallback ?? key,
    formatCurrency: (usd: number) => `$${(usd * mockRate).toFixed(2)}`,
    formatDate: (v: string) => v,
    currency: 'USD',
    language: 'en-US',
  }),
  Translated: ({ k, fallback }: { k: string; fallback?: string }) =>
    dictionary[k] ?? fallback ?? k,
}));
jest.mock('@/lib/hooks/useHydrationSafeCurrency', () => ({
  useHydrationSafeCurrency: () => (usd: number) =>
    `$${(usd * mockRate).toFixed(2)}`,
}));
jest.mock('@/components/payments/fx-rate-attribution', () => ({
  FxRateAttribution: () => null,
}));
jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({
    regularPrice: 29,
    threeDayPrice: 1.99,
    fourMonthPrice: 95,
    annualPrice: 205,
    annualSavingsPercent: 28,
    publicPlans: ['four_month', 'yearly'],
    pricingV2: true,
    discountPercent: 0,
    commissionPercent: 0,
    programVisible: false,
    calculateDiscountedPrice: (price: number) => price,
  }),
}));
jest.mock('@/components/payments', () => ({
  CountrySelector: () => null,
  PlanSelector: () => null,
  PaymentMethodSelector: () => null,
  PriceDisplay: () => null,
  DiscountCodeInput: () => null,
  PaymentButton: () => null,
}));

import PaymentProviderChoiceHost from '@/app/checkout/page';
import DLocalCheckoutPage from '@/app/checkout/dlocal/page';
import { LandingPricing } from '@/components/landing/landing-pricing';
import { ProviderCheckout } from '@/components/payments/provider-checkout';
import { TierComparison } from '@/components/pricing/tier-comparison';
import { ProUpgradeModal } from '@/components/ui/pro-upgrade-modal';
import { UpgradePrompt } from '@/components/dashboard/upgrade-prompt';
import { PostPreviewComparisonDialog } from '@/components/ads/post-preview-comparison-modal';

/** What a monthly offer looks like in text. */
const MONTHLY_CLAIM = /\bmonthly\b|\/\s*month\b|per month|a month\b/i;

function expectNoMonthlyClaim(container: HTMLElement): void {
  expect(container.textContent ?? '').not.toMatch(MONTHLY_CLAIM);
}

/** The cards' averages are not a monthly offer; check everything else. */
function expectNoMonthlyOffer(container: HTMLElement): void {
  const rest = (container.textContent ?? '').replace(
    /Average \$[\d.]+ per month/g,
    ''
  );
  expect(rest).not.toMatch(MONTHLY_CLAIM);
}

function postedPeriod(): string {
  // Not calls[0]: the no-card trial question (WP-B1b) is asked first.
  const call = mockFetch.mock.calls.find(
    ([url]) => String(url) === '/api/checkout'
  )!;
  const body = JSON.parse(call[1].body as string);
  return body.billingPeriod as string;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRate = 1;
  mockPathname = '/checkout/stripe';
  mockSearchParams = new URLSearchParams();
  global.fetch = mockFetch;
  mockFetch.mockResolvedValue({
    ok: true,
    json: async () => ({ url: 'https://checkout.stripe.com/c/1' }),
  });
});

/** FREE, four months and annual: one card each, nothing to switch. */
function expectThreeCards(): void {
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.getByText('$95.00')).toBeInTheDocument();
  expect(screen.getByText('/ 4 months')).toBeInTheDocument();
  expect(screen.getByText('$205.00')).toBeInTheDocument();
  expect(screen.getByText('/ year')).toBeInTheDocument();
  expect(screen.getByText('Save 28%')).toBeInTheDocument();
  // 95 over four months and 205 over twelve, from the live prices
  expect(screen.getByText('Average $23.75 per month')).toBeInTheDocument();
  expect(screen.getByText('Average $17.08 per month')).toBeInTheDocument();
  // one promotion, on the card that saves money
  expect(screen.getAllByText('Best value')).toHaveLength(1);
  // no false urgency, and each paid card says how it renews
  expect(screen.queryByText('Limited-time offer')).toBeNull();
  expect(screen.getByText(/renew automatically every 4 months/)).toBeVisible();
  expect(screen.getByText(/renew automatically every year/)).toBeVisible();
  expect(
    screen.getByRole('link', { name: /Choose PRO 4-Month/ })
  ).toHaveAttribute('href', '/checkout?billing=four_month');
  expect(
    screen.getByRole('link', { name: /Choose PRO Annual/ })
  ).toHaveAttribute('href', '/checkout?billing=yearly');
}

describe('/pricing (TierComparison)', () => {
  it('shows free, 4-month and annual side by side, never monthly', () => {
    const { container } = render(<TierComparison />);

    expectThreeCards();
    expect(
      screen.getByRole('link', { name: /Get Started Free/ })
    ).toBeVisible();
    // no card claims a popularity nobody has measured
    expect(screen.queryByText(/MOST POPULAR/)).toBeNull();
    expectNoMonthlyOffer(container);
  });
});

describe('landing pricing', () => {
  it('shows free, 4-month and annual side by side', () => {
    const { container } = render(<LandingPricing />);

    expectThreeCards();
    expect(screen.queryByText(/POPULAR PRO TIER/)).toBeNull();
    expectNoMonthlyOffer(container);
  });
});

describe('average price per month', () => {
  it.each([
    ['/pricing', () => <TierComparison />],
    ['the home page', () => <LandingPricing />],
  ])("is in the viewer's currency on %s", (_name, surface) => {
    mockRate = 2;
    render(surface());

    expect(screen.getByText('Average $47.50 per month')).toBeInTheDocument();
    expect(screen.getByText('Average $34.17 per month')).toBeInTheDocument();
  });
});

describe('upgrade nudges', () => {
  it('the PRO modal prices four months', () => {
    render(
      <ProUpgradeModal isOpen onClose={() => undefined} featureName="Alerts" />
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/\$95\.00/)).toBeInTheDocument();
    expect(within(dialog).getByText(/4 months/)).toBeInTheDocument();
    expectNoMonthlyClaim(dialog);
  });

  it('the dashboard prompt prices four months', () => {
    const { container } = render(<UpgradePrompt />);
    expect(
      screen.getByText(/for just \$95\.00 every 4 months/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Upgrade Now - $95.00 / 4 months' })
    ).toBeInTheDocument();
    expectNoMonthlyClaim(container);
  });

  it('the post-preview comparison prices four months', () => {
    render(<PostPreviewComparisonDialog onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText('then $95.00 / 4 months')
    ).toBeInTheDocument();
    expectNoMonthlyClaim(dialog);
  });
});

describe('card checkout (/checkout/stripe)', () => {
  it('offers 4-month and annual, 4-month preselected, charged as four_month', async () => {
    const { container } = render(<ProviderCheckout provider="stripe" />);

    const group = screen.getByRole('radiogroup', { name: 'Billing period' });
    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(within(group).getByRole('radio', { name: /4-Month/ })).toBeChecked();
    expect(within(group).getByText(/Save 28%/)).toBeInTheDocument();
    expect(screen.getByText('PRO 4-Month')).toBeInTheDocument();
    expect(screen.getByText(/\$95\.00\/4 mo/)).toBeInTheDocument();
    expectNoMonthlyClaim(container);

    fireEvent.click(
      screen.getByRole('button', { name: 'Continue to Payment' })
    );
    await Promise.resolve();
    expect(postedPeriod()).toBe('four_month');
  });

  it('?billing=yearly preselects the annual plan and charges it', async () => {
    mockSearchParams = new URLSearchParams('billing=yearly');
    render(<ProviderCheckout provider="stripe" />);

    expect(screen.getByRole('radio', { name: /Annual/ })).toBeChecked();
    expect(screen.getByText('PRO Annual')).toBeInTheDocument();
    expect(screen.getByText(/\$205\.00\/yr/)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Continue to Payment' })
    );
    await Promise.resolve();
    expect(postedPeriod()).toBe('yearly');
  });

  it('a stale ?billing=monthly link does not preselect a plan that is not sold', async () => {
    mockSearchParams = new URLSearchParams('billing=monthly&plan=MONTHLY');
    render(<ProviderCheckout provider="stripe" />);

    expect(screen.getByRole('radio', { name: /4-Month/ })).toBeChecked();
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue to Payment' })
    );
    await Promise.resolve();
    expect(postedPeriod()).toBe('four_month');
  });
});

describe('dLocal is closed to new purchases', () => {
  it('the payment choice goes straight to card checkout, keeping the query', () => {
    mockPathname = '/th/checkout';
    mockSearchParams = new URLSearchParams('billing=yearly&ref=FRIEND');
    render(<PaymentProviderChoiceHost />);

    expect(mockRedirect).toHaveBeenCalled();
    const target = new URL(
      mockRedirect.mock.calls[0]![0] as string,
      'https://davintrade.app'
    );
    expect(target.pathname).toBe('/th/checkout/stripe');
    expect(target.searchParams.get('billing')).toBe('yearly');
    expect(target.searchParams.get('ref')).toBe('FRIEND');
  });

  it('/checkout/dlocal redirects to card checkout', () => {
    mockPathname = '/checkout/dlocal';
    render(<DLocalCheckoutPage />);

    expect(mockRedirect).toHaveBeenCalled();
    expect(
      new URL(
        mockRedirect.mock.calls[0]![0] as string,
        'https://davintrade.app'
      ).pathname
    ).toBe('/checkout/stripe');
  });
});
