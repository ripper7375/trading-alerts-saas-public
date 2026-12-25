/**
 * TA-P10: the landing page and the chrome of every public page claim only what the product does. No
 * confluence figure, multi-model or pattern-recognition feature, calculator, order execution, 24/7
 * response or conversational AI; the footer says that DavinTrade places no orders.
 */
import { render } from '@testing-library/react';

import { SupportChatWidget } from '@/components/chat-widget/support-chat-widget';
import { LandingFeatures } from '@/components/landing/landing-features';
import { LandingHero } from '@/components/landing/landing-hero';
import { MarketingFooter } from '@/components/marketing/marketing-footer';
import { MarketingNavbar } from '@/components/marketing/marketing-navbar';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
    formatTimestamp: (value: string) => value,
    language: 'en-US',
  }),
  Translated: ({ fallback }: { fallback: string }) => fallback,
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: null, status: 'unauthenticated' }),
}));
jest.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn() }),
}));
jest.mock('@/components/providers/appearance-provider', () => ({
  useChartAppearance: () => ({ resolvedTheme: 'light' }),
}));
jest.mock('@/components/market/currency-index-hero-widget', () => ({
  CurrencyIndexHeroWidget: () => null,
}));
jest.mock('@/components/marketing/theme-toggle-button', () => ({
  ThemeToggleButton: () => null,
}));
jest.mock('@/components/marketing/language-selector-modal', () => ({
  LanguageSelectorModal: () => null,
}));
jest.mock('@/components/consent/cookie-settings-trigger', () => ({
  CookieSettingsTrigger: () => null,
}));
jest.mock('@/components/chat-widget/chat-context', () => ({
  useSupportChat: () => ({
    isOpen: true,
    isMinimized: false,
    messages: [],
    isTyping: false,
    chatError: null,
    sendMessage: jest.fn(),
    closeChat: jest.fn(),
    minimizeChat: jest.fn(),
    dismissChatError: jest.fn(),
    openChat: jest.fn(),
  }),
}));

const UNSUPPORTED = [
  /94\.8/,
  /confluence/i,
  /multi-model/i,
  /dual AI/i,
  /pattern recognition/i,
  /calculator/i,
  /execution/i,
  /24\/7/,
  /conversational/i,
  /sub-2min/i,
  /AI SaaS/i,
  /AI workbench/i,
  /AI and Maths/i,
  /conversational AI models/i,
];

/**
 * The owner's hero line (2026-12-25): the one sentence that may say "conversational". It is
 * pre-launch marketing, kept on purpose while the chat is still switched off.
 */
const HERO_LINE =
  'Adaptive mathematical models and real-time chart analysis, delivered through conversational AI';

const page = (): string => document.body.textContent ?? '';
const expectNoUnsupportedClaim = (text: string = page()): void => {
  for (const claim of UNSUPPORTED) expect(text).not.toMatch(claim);
};

beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
});

describe('landing page (TA-P10)', () => {
  it('shows no figure or AI claim in the hero beyond the approved line', () => {
    render(<LandingHero />);

    expect(page()).toContain(HERO_LINE);
    expectNoUnsupportedClaim(page().replace(HERO_LINE, ''));
  });

  it('shows three feature cards the product supports', () => {
    const { container } = render(<LandingFeatures />);

    expectNoUnsupportedClaim();
    expect(
      Array.from(container.querySelectorAll('h3')).map((h) => h.textContent)
    ).toEqual(['Live Charts', 'Price Alerts', 'Multi-Timeframe Overlay']);
    // the index chart has no data in production, so no card advertises it
    expect(page()).not.toMatch(/XAUX|currency indices/i);
    expect(page()).toContain('It places no orders.');
  });
});

describe('public page chrome (TA-P10)', () => {
  it('footer says that DavinTrade places no orders', () => {
    render(<MarketingFooter />);

    expectNoUnsupportedClaim();
    expect(page()).toContain('DavinTrade places no orders.');
    expect(page()).toContain('PRO Terminal');
  });

  it('header carries the plain tagline', () => {
    render(<MarketingNavbar />);

    expectNoUnsupportedClaim();
    expect(page()).toContain('XAUUSD Charts & Alerts');
  });

  it('support window promises no hours or response time', () => {
    render(<SupportChatWidget />);

    expectNoUnsupportedClaim();
    expect(page()).toContain('Support Centre');
  });
});
