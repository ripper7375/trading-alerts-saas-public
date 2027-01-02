/**
 * TA-P12: the public header keeps its spacing in Arabic (RTL), and the sidebar shows no invented
 * unread-alerts count.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';

import { ChatSidebar } from '@/components/chat-sidebar';
import { MarketingNavbar } from '@/components/marketing/marketing-navbar';

let mockTier: 'FREE' | 'PRO' = 'PRO';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) => fallback ?? key,
    language: 'en-US',
  }),
}));
jest.mock('next-auth/react', () => ({
  useSession: () => ({
    status: 'authenticated',
    data: { user: { tier: mockTier, name: null } },
  }),
  signOut: jest.fn(),
  getSession: jest.fn(),
}));
jest.mock('next/navigation', () => ({
  usePathname: () => '/terminal',
}));
jest.mock('@/components/chat/thread-list', () => ({
  ThreadList: () => null,
}));
jest.mock('@/components/chat/demo-source', () => ({
  useDemo: () => null,
}));
jest.mock('@/components/marketing/theme-toggle-button', () => ({
  ThemeToggleButton: () => null,
}));
jest.mock('@/components/marketing/language-selector-modal', () => ({
  LanguageSelectorModal: () => null,
}));

describe('MarketingNavbar spacing (TA-P12)', () => {
  // `space-x-*` sets a physical margin, so in RTL the first two items touch; `gap-*` does not
  // the narrower gap below 2xl lets the menu, Reseller, Redeem and Remitter included, fit at 1280px
  it('spaces the desktop navigation with gap-*', () => {
    render(<MarketingNavbar />);
    const nav = screen.getByRole('navigation');

    expect(nav).toHaveClass('gap-2', '2xl:gap-5');
    expect(nav).not.toHaveClass('space-x-6');
  });

  it('spaces the logo icon and brand name with gap-3', () => {
    render(<MarketingNavbar />);
    const brand = screen.getByRole('link', { name: /DavinTrade/ });

    expect(brand).toHaveClass('gap-3');
    expect(brand).not.toHaveClass('space-x-3');
  });

  it('spaces the theme toggle and sign-in buttons with gap-*', () => {
    render(<MarketingNavbar />);
    // the mobile menu is closed, so the only Log In link is the desktop one
    const group = screen.getByRole('link', { name: 'Log In' }).parentElement;

    expect(group).toHaveClass('gap-2', '2xl:gap-3');
    expect(group).not.toHaveClass('space-x-3');
  });
});

describe('ChatSidebar alerts badge (TA-P12)', () => {
  beforeEach(() => {
    mockTier = 'PRO';
  });

  // the item's whole text, so a "3" or a stray "0" beside the label fails
  const alertsText = (presentationMode: boolean): string | null =>
    screen.getByRole(presentationMode ? 'button' : 'link', {
      name: /Real-Time Alerts/,
    }).textContent;

  it.each([
    [false, undefined],
    [false, 0],
    [true, undefined],
    [true, 0],
  ])(
    'shows no count (presentation: %s, unreadAlertsCount: %s)',
    (presentationMode, unreadAlertsCount) => {
      render(
        <ChatSidebar
          tier="PRO"
          presentationMode={presentationMode}
          unreadAlertsCount={unreadAlertsCount}
        />
      );

      expect(alertsText(presentationMode)).toBe('Real-Time Alerts');
    }
  );

  it('shows a positive count', () => {
    render(<ChatSidebar tier="PRO" unreadAlertsCount={2} />);

    expect(alertsText(false)).toBe('Real-Time Alerts2');
  });

  it('keeps the PRO badge for a Free user', () => {
    mockTier = 'FREE';
    render(<ChatSidebar tier="FREE" />);

    expect(alertsText(false)).toBe('Real-Time AlertsPRO');
  });
});
