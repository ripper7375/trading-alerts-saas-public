/**
 * The affiliate program is advertised only while it pays or discounts.
 *
 * With the SystemConfig discount and commission both at 0 the program is
 * neutral for the Phase 1 plans, so public pages stop advertising it. It stays
 * fully usable by direct link, and a signed-in affiliate keeps the links to
 * their own portal. `useAffiliateConfig().programVisible` decides; it is false
 * while the config loads, so nothing flashes onto the page.
 *
 * @module __tests__/components/affiliate/affiliate-hidden-surfaces.test
 */

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';

type Config = {
  programVisible: boolean;
  discountPercent: number;
  commissionPercent: number;
};
let mockConfig: Config = {
  programVisible: false,
  discountPercent: 0,
  commissionPercent: 0,
};
jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({
    ...mockConfig,
    regularPrice: 20,
    annualPrice: 120,
    annualSavingsPercent: 50,
    threeDayPrice: 1.99,
    calculateDiscountedPrice: (price: number) =>
      price * (1 - mockConfig.discountPercent / 100),
  }),
}));

let mockUser: { tier: string; name: string | null; isAffiliate?: boolean } = {
  tier: 'FREE',
  name: null,
};
jest.mock('next-auth/react', () => ({
  // 'loading' with the user present: an authenticated status would make AppearanceProvider
  // fetch the saved appearance, and that request outlives the test environment
  useSession: () => ({ status: 'loading', data: { user: mockUser } }),
  signOut: jest.fn(),
  getSession: jest.fn(),
}));

let mockSearch = '';
jest.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}));

jest.mock('@/components/chat/thread-list', () => ({
  ThreadList: () => <div data-testid="thread-list" />,
}));
jest.mock('@/components/chat/demo-source', () => ({
  useDemo: () => null,
}));
jest.mock('@/components/consent/cookie-settings-trigger', () => ({
  CookieSettingsTrigger: () => <button type="button">Cookie settings</button>,
}));

import { AffiliateProgramGate } from '@/components/affiliate/affiliate-program-gate';
import { ChatSidebar } from '@/components/chat-sidebar';
import { LandingPricing } from '@/components/landing/landing-pricing';
import { MarketingFooter } from '@/components/marketing/marketing-footer';
import { MarketingNavbar } from '@/components/marketing/marketing-navbar';
import { DiscountCodeInput } from '@/components/payments/DiscountCodeInput';
import { AppearanceProvider } from '@/components/providers/appearance-provider';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

const HIDDEN: Config = {
  programVisible: false,
  discountPercent: 0,
  commissionPercent: 0,
};
const VISIBLE: Config = {
  programVisible: true,
  discountPercent: 20,
  commissionPercent: 20,
};

function inApp(ui: React.ReactElement): ReturnType<typeof render> {
  return render(
    <LocaleProvider initialPreferences={defaultPreferences}>
      <AppearanceProvider>{ui}</AppearanceProvider>
    </LocaleProvider>
  );
}

function hrefs(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('a')).map(
    (a) => a.getAttribute('href') ?? ''
  );
}

describe('affiliate program visibility', () => {
  beforeEach(() => {
    mockConfig = HIDDEN;
    mockUser = { tier: 'FREE', name: null };
    mockSearch = '';
    // a stored preference keeps LocaleProvider from its first-visit geo lookup, a real
    // request that would outlive the test environment (LESSONS-LEARNED.md L40)
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
  });

  afterEach(() => {
    cleanup();
  });

  describe('AffiliateProgramGate', () => {
    it('renders nothing while the program is hidden', () => {
      const { container } = render(
        <AffiliateProgramGate>
          <a href="/affiliate/register">Join</a>
        </AffiliateProgramGate>
      );

      expect(container).toBeEmptyDOMElement();
    });

    it('renders its children while the program is visible', () => {
      mockConfig = VISIBLE;

      render(
        <AffiliateProgramGate>
          <a href="/affiliate/register">Join</a>
        </AffiliateProgramGate>
      );

      expect(screen.getByText('Join')).toBeInTheDocument();
    });
  });

  describe('MarketingNavbar', () => {
    it('has no Affiliates link while hidden, and keeps the others', () => {
      const { container } = inApp(<MarketingNavbar />);

      expect(hrefs(container)).not.toContain('/affiliate');
      expect(hrefs(container)).toContain('/pricing');
    });

    it('has the Affiliates link while visible', () => {
      mockConfig = VISIBLE;

      const { container } = inApp(<MarketingNavbar />);

      expect(hrefs(container)).toContain('/affiliate');
    });
  });

  describe('MarketingFooter', () => {
    it('has no Affiliate Program link while hidden, and keeps the others', () => {
      const { container } = inApp(<MarketingFooter />);

      expect(hrefs(container)).not.toContain('/affiliate');
      expect(hrefs(container)).toContain('/about');
    });

    it('has the Affiliate Program link while visible', () => {
      mockConfig = VISIBLE;

      const { container } = inApp(<MarketingFooter />);

      expect(hrefs(container)).toContain('/affiliate');
    });
  });

  describe('ChatSidebar (signed in)', () => {
    const PORTAL = '/affiliate/dashboard';

    it('hides the Affiliate Portal link from a customer while hidden', () => {
      const { container } = inApp(<ChatSidebar tier="FREE" />);

      expect(hrefs(container)).not.toContain(PORTAL);
    });

    it('keeps the portal link for a signed-in affiliate even while hidden', () => {
      mockUser = { tier: 'FREE', name: null, isAffiliate: true };

      const { container } = inApp(<ChatSidebar tier="FREE" />);

      expect(hrefs(container)).toContain(PORTAL);
    });

    it('shows the portal link to everyone while visible', () => {
      mockConfig = VISIBLE;

      const { container } = inApp(<ChatSidebar tier="FREE" />);

      expect(hrefs(container)).toContain(PORTAL);
    });
  });

  describe('DiscountCodeInput (checkout)', () => {
    it('is not rendered while hidden', () => {
      const { container } = inApp(
        <DiscountCodeInput value="" onChange={jest.fn()} planType="MONTHLY" />
      );

      expect(container.querySelector('#discount-code')).toBeNull();
    });

    it('is rendered while visible', () => {
      mockConfig = VISIBLE;

      const { container } = inApp(
        <DiscountCodeInput value="" onChange={jest.fn()} planType="MONTHLY" />
      );

      expect(container.querySelector('#discount-code')).not.toBeNull();
    });
  });

  describe('LandingPricing (?ref= link)', () => {
    it('shows no discount banner for a ?ref= link while the discount is 0', () => {
      mockSearch = 'ref=ABC123';

      inApp(<LandingPricing />);

      expect(screen.queryByText('Referral discount.')).toBeNull();
    });

    it('shows the banner for a ?ref= link while the discount is above 0', () => {
      mockConfig = VISIBLE;
      mockSearch = 'ref=ABC123';

      inApp(<LandingPricing />);

      expect(screen.getByText('Referral discount.')).toBeInTheDocument();
    });
  });
});
