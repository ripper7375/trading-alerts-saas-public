/**
 * Public Marketing & Legal Pages Tests (Session 6-10, F63/B1-3/B1-4/B2-1..12;
 * content + assertions updated Session 9-2 for the DavinTrade rebrand)
 *
 * Covers the legal pages (/terms, /privacy, /disclaimer), the marketing
 * content pages (/about, /docs, /blog, /careers, /help), the
 * status page (async server component + real DB/realtime checks, mocked),
 * the affiliate landing page, and the /affiliate/join redirect.
 *
 * Session 9-2 ported all ten (marketing) pages to DavinTrade content/branding
 * -- per LESSONS-LEARNED.md L3 ("test:ci must never go backwards"), a test
 * needing its assertion changed for an intentional rebrand is a finding, not
 * a bug: every assertion below was re-derived from the actual ported page
 * content, not just patched to pass.
 *
 * @module __tests__/pages/marketing/public-pages.test
 */

import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LocaleProvider } from '@/lib/context/locale-context';
import { AppearanceProvider } from '@/components/providers/appearance-provider';

// ---- next/navigation: redirect() throws, matching the established
// Session 6-3/6-6 convention for testing server-component redirects.
// usePathname/useRouter are needed as of Session 9-2 -- MarketingNavbar
// (mounted by every ported page via app/(marketing)/layout.tsx, and
// directly by app/affiliate/page.tsx, which imports that layout for shared
// chrome) calls usePathname() to highlight the active nav link, and
// StatusRefreshButton (mounted by the status page below) calls useRouter()
// for its router.refresh() reload. ----
const mockRedirect = jest.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const mockRouterRefresh = jest.fn();
jest.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
  usePathname: () => '/',
  useRouter: () => ({ refresh: mockRouterRefresh }),
}));

// ---- next-auth/react: app/affiliate/page.tsx calls useSession() to gate
// its admin/already-affiliate branches -- unauthenticated by default so
// the public marketing content (the branch under test) renders. Matches
// the established mockUseSession pattern (e.g. settings/billing.test.tsx). ----
const mockUseSession = jest.fn(() => ({
  data: null,
  status: 'unauthenticated',
}));
jest.mock('next-auth/react', () => ({
  useSession: () => mockUseSession(),
}));

// ---- lib/db/prisma: mocked for the status page's real SELECT 1 check ----
const mockQueryRaw = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    $queryRaw: (...args: unknown[]) => mockQueryRaw(...args),
  },
}));

// ---- next/headers: the status page (Server Component) now resolves
// locale preferences via getServerLocalePreferences(), which calls
// cookies()/headers() -- both throw "called outside a request scope"
// when unmocked in a Jest render (LESSONS-LEARNED.md L3 recurrence). ----
const mockCookieStore = { get: jest.fn(() => undefined) };
const mockHeaderStore = { get: jest.fn(() => null) };
jest.mock('next/headers', () => ({
  __esModule: true,
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
  headers: jest.fn(() => Promise.resolve(mockHeaderStore)),
}));

// ---- useAffiliateConfig: mocked, matching register-form.test.tsx's
// established pattern -- avoids a real SWR fetch in tests. ----
jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({
    discountPercent: 20,
    commissionPercent: 20,
    codesPerMonth: 15,
    regularPrice: 29,
    threeDayPrice: 5,
    calculateDiscountedPrice: (price: number) => price * 0.8,
  }),
}));

/**
 * Every ported (marketing) page and MarketingNavbar/MarketingFooter (built
 * Session 9-1) call useLocale() -- needs a LocaleProvider ancestor, same
 * pattern __tests__/pages/phase-6-exit.test.tsx established for NotFound.
 *
 * LocaleProvider no longer looks the visitor up itself: the server guesses a
 * first visit's language and region from the request headers (GeoIP country,
 * Accept-Language), so the provider makes no network call of its own. The
 * global.fetch below is still a REAL one (jest.setup.js wires a genuine
 * undici fetch, not a mock), and a request left in flight when the test
 * file's jsdom window tears down can crash the worker on teardown
 * (LESSONS-LEARNED.md L40). So it is rejected by default, as a guard for
 * anything else a page fetches; the Status page describe block below
 * overrides global.fetch per-test for its own real checks (realtime health)
 * and restores nothing extra since its own beforeEach already fully replaces
 * the reference.
 */
const originalFetch = global.fetch;
beforeAll(() => {
  global.fetch = jest
    .fn()
    .mockRejectedValue(new Error('network disabled in tests'));
});
afterAll(() => {
  global.fetch = originalFetch;
});

// MarketingNavbar (mounted by every page below) now also calls
// useAppearance() (its new ThemeToggleButton) -- needs an AppearanceProvider
// ancestor alongside LocaleProvider (LESSONS-LEARNED.md L40).
function withLocale(ui: React.ReactElement) {
  return (
    <LocaleProvider>
      <AppearanceProvider>{ui}</AppearanceProvider>
    </LocaleProvider>
  );
}

import TermsPage from '@/app/(marketing)/terms/page';
import PrivacyPage from '@/app/(marketing)/privacy/page';
import DisclaimerPage from '@/app/(marketing)/disclaimer/page';
import AboutPage from '@/app/(marketing)/about/page';
import DocsPage from '@/app/(marketing)/docs/page';
import BlogPage from '@/app/(marketing)/blog/page';
import CareersPage from '@/app/(marketing)/careers/page';
import PublicHelpPage from '@/app/(marketing)/help/page';
import StatusPage from '@/app/(marketing)/status/page';
import AffiliateLandingPage from '@/app/affiliate/page';
import AffiliateJoinPage from '@/app/affiliate/join/page';
import { AccessNotice } from '@/components/legal/access-notice';

describe('Public legal pages (F63)', () => {
  it('renders /terms with the Terms of Service heading', async () => {
    render(withLocale(await TermsPage()));
    expect(
      screen.getByRole('heading', { name: 'Terms of Service', level: 1 })
    ).toBeInTheDocument();
    expect(screen.getByText(/Financial Disclaimer/)).toBeInTheDocument();
  });

  it('renders /privacy with the DavinTrade Privacy Policy heading', async () => {
    render(withLocale(await PrivacyPage()));
    expect(
      screen.getByRole('heading', {
        name: 'DavinTrade AI Privacy Policy',
        level: 1,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your Rights and Data Control/)
    ).toBeInTheDocument();
  });

  it('renders /disclaimer with the risk disclosure heading', async () => {
    render(withLocale(await DisclaimerPage()));
    expect(
      screen.getByRole('heading', {
        name: 'Financial Risk Disclosure & Legal Disclaimer',
        level: 1,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No Financial or Investment Advice/)
    ).toBeInTheDocument();
  });
});

describe('Public marketing content pages', () => {
  it('renders /about', async () => {
    render(withLocale(await AboutPage()));
    expect(
      screen.getByRole('heading', {
        name: /Precision Gold Analytics for/,
        level: 1,
      })
    ).toBeInTheDocument();
  });

  it('renders /docs with all topic sections and expands one on click', async () => {
    const user = userEvent.setup();
    render(withLocale(await DocsPage()));
    expect(
      screen.getByRole('heading', {
        name: 'Documentation & Platform Guides',
        level: 1,
      })
    ).toBeInTheDocument();
    expect(screen.getByText('1. Getting Started & Setup')).toBeInTheDocument();
    expect(screen.getByText('4. Real-Time Alert Engine')).toBeInTheDocument();

    const toggle = screen.getByRole('button', {
      name: /5\. Subscriptions, Invoicing/,
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByText(/Upgrade through \/checkout\./)
    ).toBeInTheDocument();
  });

  it('renders /blog with an honest no-articles state (TA-P10)', async () => {
    render(withLocale(await BlogPage()));
    expect(
      screen.getByRole('heading', {
        name: 'Gold Price Analytics Blog',
        level: 1,
      })
    ).toBeInTheDocument();
    expect(screen.getByText('No articles yet.')).toBeInTheDocument();
    // no dated post, and no newsletter box that would send nothing
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Subscribe' })).toBeNull();
  });

  it('renders /careers with an honest no-open-roles state', async () => {
    render(withLocale(await CareersPage()));
    expect(screen.getByText('No open positions right now')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /careers@davintrade\.app/ })
    ).toHaveAttribute('href', 'mailto:careers@davintrade.app');
  });

  it('renders /help with FAQ content and a real email support channel', async () => {
    render(withLocale(await PublicHelpPage()));
    expect(
      screen.getByRole('heading', {
        name: 'How can we help you today?',
        level: 1,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Email Support Desk/ })
    ).toHaveAttribute('href', 'mailto:support@davintrade.app');
    expect(
      screen.getByText('Can I cancel my subscription anytime?')
    ).toBeInTheDocument();
  });
});

describe('Public status page (B2-12)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  it('shows all systems operational when every real check passes', async () => {
    mockQueryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true });
    process.env['OPERATION_SERVICE_URL'] = 'https://operation-service.test';
    process.env['STRIPE_SECRET_KEY'] = 'sk_test_x';
    process.env['DLOCAL_LOGIN'] = 'login';

    const jsx = await StatusPage();
    render(withLocale(jsx));

    expect(screen.getByText('All Systems Operational')).toBeInTheDocument();
    expect(screen.getAllByText('Operational')).toHaveLength(4);
  });

  it('reports the database as degraded when the SELECT 1 check throws', async () => {
    mockQueryRaw.mockRejectedValueOnce(new Error('connection refused'));
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: true });
    process.env['OPERATION_SERVICE_URL'] = 'https://operation-service.test';
    process.env['STRIPE_SECRET_KEY'] = 'sk_test_x';
    process.env['DLOCAL_LOGIN'] = 'login';

    const jsx = await StatusPage();
    render(withLocale(jsx));

    expect(screen.getByText('Some Systems Are Degraded')).toBeInTheDocument();
    expect(screen.getByText('Connection check failed')).toBeInTheDocument();
  });
});

describe('Public affiliate landing page (B2-10, restyled Session 9-7a)', () => {
  it('renders live commission/discount rates and CTAs to /affiliate/register', async () => {
    render(withLocale(await AffiliateLandingPage()));
    expect(
      screen.getByRole('heading', {
        name: 'Partner with DavinTrade for XAUUSD Price Analytics',
        level: 1,
      })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: /Join Affiliate Program/i })[0]
    ).toHaveAttribute('href', '/affiliate/register');
  });
});

// Session 9-7a (Decision 3, approved): the legacy 1-line redirect to
// /affiliate/register was replaced with a real DavinTrade partner
// onboarding page, per Codebase 2 -- this block replaces the retired
// B2-11 redirect-only assertion (LESSONS-LEARNED.md L3: a test needing
// its assertion changed for an intentional, approved content change is a
// finding, not a bug).
describe('/affiliate/join partner onboarding (B2-11, replaced Session 9-7a)', () => {
  it('renders the partner onboarding highlights page with a CTA to /affiliate/register', async () => {
    render(withLocale(await AffiliateJoinPage()));
    expect(
      screen.getByRole('heading', {
        name: 'Join the DavinTrade Partner Network',
        level: 1,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Proceed to Partner Registration/i })
    ).toHaveAttribute('href', '/affiliate/register');
  });
});

describe('Business contact and refund terms (Stripe website checklist)', () => {
  const ADDRESS = '6 Serivilla Alley 7, Nongbon, Prawet, Bangkok, Thailand';
  const expectContact = () => {
    expect(screen.getAllByText(ADDRESS).length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole('link', { name: '+66 94 792 5996' })[0]
    ).toHaveAttribute('href', 'tel:+66947925996');
  };

  it.each([
    ['/terms', TermsPage],
    ['/privacy', PrivacyPage],
    ['/help', PublicHelpPage],
  ])('shows the business address and phone on %s', async (_path, Page) => {
    render(withLocale(await Page()));
    expectContact();
  });

  it('states the refund and cancellation terms on /terms', async () => {
    render(withLocale(await TermsPage()));
    const heading = screen.getByRole('heading', {
      name: 'Refunds and Cancellation',
    });
    expect(heading).toHaveAttribute('id', 'refunds');
    expect(
      screen.getByText(
        /try PRO free for 7 days before paying\. Cancel before the trial ends and you are not charged\./
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/Payments are not refunded/)).toBeInTheDocument();
  });

  it('gives contact and refund terms where access is bought', () => {
    render(withLocale(<AccessNotice />));
    expectContact();
    expect(
      screen.getByRole('link', { name: 'Refunds and Cancellation' })
    ).toHaveAttribute('href', '/terms#refunds');
  });
});
