import React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { TerminalAdsLoginBanner } from '@/components/ads/terminal-ads-login-banner';
import { FloatingChatTrigger } from '@/components/chat-widget/floating-chat-trigger';

/**
 * TA-P3: the `/login` banner for `from=terminal-ads`, and the Support Centre button that is hidden on
 * the ad route (decision F-2) but stays everywhere else.
 */

let mockPathname = '/login';

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

jest.mock('@/lib/context/locale-context', () => {
  const dictionary = require('@/lib/i18n/dictionaries/en-US.json') as Record<
    string,
    string
  >;
  return {
    useLocale: () => ({
      language: 'en-US',
      t: (key: string, fallback?: string) => dictionary[key] ?? fallback ?? key,
    }),
  };
});

jest.mock('@/components/chat-widget/chat-context', () => ({
  useSupportChat: () => ({ isOpen: false, toggleChat: jest.fn() }),
}));

describe('TerminalAdsLoginBanner', () => {
  afterEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('shows the banner and a register link that keeps the callbackUrl when from=terminal-ads', () => {
    window.history.pushState(
      {},
      '',
      '/login?from=terminal-ads&callbackUrl=%2Fterminal'
    );
    mockPathname = '/login';

    render(<TerminalAdsLoginBanner />);

    expect(screen.getByTestId('terminal-ads-login-banner')).toHaveTextContent(
      'Your preview has ended. Create a free account — the Free plan has no time limit.'
    );
    expect(
      screen.getByRole('link', { name: 'Create free account' })
    ).toHaveAttribute('href', '/register?callbackUrl=%2Fterminal');
  });

  it('keeps the country prefix on the register link', () => {
    window.history.pushState(
      {},
      '',
      '/th/login?from=terminal-ads&callbackUrl=%2Fterminal'
    );
    mockPathname = '/th/login';

    render(<TerminalAdsLoginBanner />);

    expect(
      screen.getByRole('link', { name: 'Create free account' })
    ).toHaveAttribute('href', '/th/register?callbackUrl=%2Fterminal');
  });

  it('falls back to /terminal and refuses an unsafe callbackUrl', () => {
    window.history.pushState(
      {},
      '',
      '/login?from=terminal-ads&callbackUrl=https%3A%2F%2Fevil.example'
    );
    mockPathname = '/login';

    render(<TerminalAdsLoginBanner />);

    expect(
      screen.getByRole('link', { name: 'Create free account' })
    ).toHaveAttribute('href', '/register?callbackUrl=%2Fterminal');
  });

  it('shows nothing on a normal /login or another from value', () => {
    window.history.pushState({}, '', '/login?from=somewhere');
    mockPathname = '/login';

    const { container } = render(<TerminalAdsLoginBanner />);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('FloatingChatTrigger on the ad route (decision F-2)', () => {
  beforeEach(() => {
    mockPathname = '/';
  });

  it.each(['/terminal-ads', '/th/terminal-ads', '/terminal-ads/preview-used'])(
    'is not rendered on %s',
    (path) => {
      mockPathname = path;

      const { container } = render(<FloatingChatTrigger />);

      expect(container).toBeEmptyDOMElement();
    }
  );

  it.each(['/', '/terminal', '/free', '/pricing', '/th/pricing'])(
    'is still rendered on %s',
    (path) => {
      mockPathname = path;

      render(<FloatingChatTrigger />);

      expect(
        screen.getByRole('button', { name: /Open Support Cent(er|re) Chat/ })
      ).toBeInTheDocument();
    }
  );
});
