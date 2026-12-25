import React from 'react';
import {
  render as rtlRender,
  screen,
  cleanup,
  fireEvent,
} from '@testing-library/react';

const mockUseSession = jest.fn();
jest.mock('next-auth/react', () => ({
  useSession: () => mockUseSession(),
  signOut: jest.fn(),
}));

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('@/components/auth/login-form', () => {
  return function MockLoginForm() {
    return <div data-testid="mock-login-form">Login Form</div>;
  };
});

// LandingHero now renders CurrencyIndexHeroWidget, which fetches via SWR.
// jest.setup.js polyfills global.fetch with undici's real implementation
// (not a stub), so an unmocked call here would attempt a genuine request to
// a relative URL and reject -- the exact "leaked fetch past jsdom teardown"
// failure class LESSONS-LEARNED.md already documents for LocaleProvider's
// geo-IP call (that leak surfaced its error inside an unrelated suite).
// Mocking the hook directly, rather than 'swr' itself, keeps this scoped to
// what this file actually renders.
jest.mock('@/components/market/useCurrencyGoldIndices', () => ({
  useCurrencyGoldIndices: () => ({
    indices: [],
    isLoading: false,
    error: undefined,
  }),
}));

import { LandingHero } from '@/components/landing/landing-hero';
import { MarketingNavbar } from '@/components/marketing/marketing-navbar';
import LoginPage from '@/app/(auth)/login/page';
import { LocaleProvider } from '@/lib/context/locale-context';
import { AppearanceProvider } from '@/components/providers/appearance-provider';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

// MarketingNavbar now also calls useAppearance() (its new ThemeToggleButton)
// -- needs an AppearanceProvider ancestor alongside LocaleProvider, same
// shadow-render pattern as trading-chart.test.tsx (LESSONS-LEARNED.md L40).
function renderWithLocale(ui: React.ReactElement) {
  return rtlRender(
    <LocaleProvider>
      <AppearanceProvider>{ui}</AppearanceProvider>
    </LocaleProvider>
  );
}

describe('Landing and Auth Navigation (Items 1 & 2)', () => {
  beforeEach(() => {
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    mockUseSession.mockReset();
    mockPush.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  describe('LandingHero claims (TA-P9)', () => {
    it('shows no alert latency figure', () => {
      mockUseSession.mockReturnValue({
        data: null,
        status: 'unauthenticated',
      });

      const { container } = renderWithLocale(<LandingHero />);

      expect(container.textContent).not.toMatch(/500\s?ms/i);
      expect(container.textContent).not.toContain('Alert Trigger Time');
    });
  });

  describe('LandingHero image (APP-04)', () => {
    // the slideshow itself is covered by hero-slideshow.test.tsx
    it('opens on the research picture in both themes, loaded first', () => {
      mockUseSession.mockReturnValue({
        data: null,
        status: 'unauthenticated',
      });

      renderWithLocale(<LandingHero />);
      const [first] = screen.getAllByAltText(
        'DavinTrade mascot studying mathematical formulas and charts'
      );

      expect(first?.getAttribute('src')).toContain(
        'davintrade-hero-ai-analyst.jpeg'
      );
      // it is the largest thing in the first view
      expect(first).toHaveAttribute('loading', 'eager');
      expect(first).toHaveAttribute('fetchpriority', 'high');
      expect(document.body.innerHTML).not.toContain('mathematic-trading');
    });
  });

  describe('Item 1: LandingHero CTA button navigation', () => {
    it('navigates to sign in page (/login) when not logged in', () => {
      mockUseSession.mockReturnValue({
        data: null,
        status: 'unauthenticated',
      });

      renderWithLocale(<LandingHero />);

      const getStartedBtn = screen.getByRole('button', {
        name: /Get Started Free/i,
      });
      const link = getStartedBtn.closest('a');
      expect(link).toHaveAttribute('href', '/login');
    });

    it('navigates to workbench page (/free) when logged in as FREE tier', () => {
      mockUseSession.mockReturnValue({
        data: {
          user: {
            name: 'FreeUser',
            email: 'free@example.com',
            tier: 'FREE',
          },
        },
        status: 'authenticated',
      });

      renderWithLocale(<LandingHero />);

      const getStartedBtn = screen.getByRole('button', {
        name: /Get Started Free/i,
      });
      const link = getStartedBtn.closest('a');
      expect(link).toHaveAttribute('href', '/free');
    });

    it('navigates to workbench page (/terminal) when logged in as PRO tier', () => {
      mockUseSession.mockReturnValue({
        data: {
          user: {
            name: 'ProUser',
            email: 'pro@example.com',
            tier: 'PRO',
          },
        },
        status: 'authenticated',
      });

      renderWithLocale(<LandingHero />);

      const getStartedBtn = screen.getByRole('button', {
        name: /Get Started Free/i,
      });
      const link = getStartedBtn.closest('a');
      expect(link).toHaveAttribute('href', '/terminal');
    });
  });

  describe('LandingHero View Pricing button', () => {
    it.each([
      ['signed out', null, 'unauthenticated'],
      ['a FREE trader', { user: { tier: 'FREE' } }, 'authenticated'],
    ])(
      'goes to the /pricing page, not an anchor on the home page (%s)',
      (_who, data, status) => {
        mockUseSession.mockReturnValue({ data, status });

        renderWithLocale(<LandingHero />);

        const button = screen.getByRole('button', { name: /View Pricing/i });
        expect(button.closest('a')).toHaveAttribute('href', '/pricing');
      }
    );
  });

  describe('LandingHero 5-minute preview button', () => {
    it('takes a signed-out visitor to the guest preview', () => {
      mockUseSession.mockReturnValue({
        data: null,
        status: 'unauthenticated',
      });

      renderWithLocale(<LandingHero />);

      expect(
        screen.getByRole('link', { name: /Try the 5-minute preview/i })
      ).toHaveAttribute('href', '/terminal-ads');
    });

    // the proxy sends a signed-in visitor of /terminal-ads to their own workspace
    it('is not offered to a signed-in trader', () => {
      mockUseSession.mockReturnValue({
        data: { user: { tier: 'FREE' } },
        status: 'authenticated',
      });

      renderWithLocale(<LandingHero />);

      expect(
        screen.queryByRole('link', { name: /Try the 5-minute preview/i })
      ).not.toBeInTheDocument();
    });
  });

  describe('LandingHero XAUX vs USDX Comparison chart button', () => {
    it('links to the public /xaux-vs-usdx comparison page', () => {
      mockUseSession.mockReturnValue({
        data: null,
        status: 'unauthenticated',
      });

      renderWithLocale(<LandingHero />);

      const comparisonBtn = screen.getByRole('button', {
        name: /XAUX vs USDX Comparison chart/i,
      });
      const link = comparisonBtn.closest('a');
      expect(link).toHaveAttribute('href', '/xaux-vs-usdx');
    });
  });

  describe('MarketingNavbar Auth Navigation (Once clicked, navigate to 2 /login)', () => {
    it('points both Log In and Get Started to /login on desktop and mobile', () => {
      mockUseSession.mockReturnValue({
        data: null,
        status: 'unauthenticated',
      });

      const { container } = renderWithLocale(<MarketingNavbar />);

      const logInLinks = screen.getAllByRole('link', { name: /Log In/i });
      expect(logInLinks.length).toBeGreaterThanOrEqual(1);
      for (const logInLink of logInLinks) {
        expect(logInLink).toHaveAttribute('href', '/login');
      }

      const getStartedLink = screen.getByRole('link', {
        name: /Get Started$/i,
      });
      expect(getStartedLink).toHaveAttribute('href', '/login');

      // Open mobile drawer
      const mobileToggle = container.querySelector('button.md\\:hidden');
      if (mobileToggle) {
        fireEvent.click(mobileToggle);
        const mobileGetStartedLink = screen.getByRole('link', {
          name: /Get Started Free/i,
        });
        expect(mobileGetStartedLink).toHaveAttribute('href', '/login');
      }
    });
  });

  describe('Item 2: LoginPage Already Signed In view', () => {
    it('renders LoginForm when unauthenticated', () => {
      mockUseSession.mockReturnValue({
        data: null,
        status: 'unauthenticated',
      });

      renderWithLocale(<LoginPage />);
      expect(screen.getByTestId('mock-login-form')).toBeInTheDocument();
    });

    it('renders "Go to Workbench" instead of "Go to Dashboard" when authenticated', () => {
      mockUseSession.mockReturnValue({
        data: {
          user: {
            name: 'AkeAke',
            email: 'akeake@example.com',
            tier: 'PRO',
          },
        },
        status: 'authenticated',
      });

      renderWithLocale(<LoginPage />);

      expect(screen.getByText('Already Signed In')).toBeInTheDocument();
      expect(screen.getByText(/AkeAke/i)).toBeInTheDocument();

      expect(screen.queryByText(/Go to Dashboard/i)).not.toBeInTheDocument();

      const workbenchLink = screen.getByRole('link', {
        name: /Go to Workbench/i,
      });
      expect(workbenchLink).toBeInTheDocument();
      expect(workbenchLink).toHaveAttribute('href', '/terminal');
    });

    it('links "Go to Workbench" to /free for FREE tier user', () => {
      mockUseSession.mockReturnValue({
        data: {
          user: {
            name: 'AkeAke',
            email: 'akeake@example.com',
            tier: 'FREE',
          },
        },
        status: 'authenticated',
      });

      renderWithLocale(<LoginPage />);

      const workbenchLink = screen.getByRole('link', {
        name: /Go to Workbench/i,
      });
      expect(workbenchLink).toHaveAttribute('href', '/free');
    });
  });
});
