import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

import { ChatSidebar } from '@/components/chat-sidebar';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

/**
 * TA-P5 (plan §5.5): the sidebar of `/terminal-ads`. No protected page or route is reachable from it,
 * the three signed-in pages open a preview sheet instead, and the footer is a guest's.
 */

let mockPathname = '/terminal-ads';

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

jest.mock('next-auth/react', () => ({
  useSession: () => ({
    status: 'authenticated',
    data: { user: { tier: 'PRO', name: null } },
  }),
  signOut: jest.fn(),
  getSession: jest.fn(),
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: ({ src, alt }: { src: string; alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} />
  ),
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: React.forwardRef<
    HTMLAnchorElement,
    React.AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }
  >(function MockLink({ prefetch, children, ...props }, ref) {
    return (
      <a ref={ref} data-prefetch={String(prefetch)} {...props}>
        {children}
      </a>
    );
  }),
}));

jest.mock('@/components/chat/thread-list', () => ({
  ThreadList: () => <div data-testid="thread-list" />,
}));

jest.mock('@/components/chat/demo-source', () => ({
  useDemo: () => null,
}));

// The affiliate portal link is shown while the program is advertised; the hidden state is
// covered in __tests__/components/affiliate/affiliate-hidden-surfaces.test.tsx
jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({ programVisible: true }),
}));

const proto = HTMLDialogElement.prototype as unknown as {
  showModal?: () => void;
  close?: () => void;
};
const originalShowModal = proto.showModal;
const originalClose = proto.close;

const LOGIN = '/login?from=terminal-ads&callbackUrl=%2Fterminal';

function renderSidebar(
  props: React.ComponentProps<typeof ChatSidebar> = {}
): ReturnType<typeof render> {
  return render(
    <LocaleProvider initialPreferences={defaultPreferences}>
      <ChatSidebar tier="PRO" {...props} />
    </LocaleProvider>
  );
}

function hrefs(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('a'))
    .map((a) => a.getAttribute('href') ?? '')
    .sort();
}

describe('ChatSidebar presentationMode', () => {
  beforeEach(() => {
    mockPathname = '/terminal-ads';
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    proto.showModal = function (this: HTMLDialogElement): void {
      this.setAttribute('open', '');
    };
    proto.close = function (this: HTMLDialogElement): void {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

  afterEach(() => {
    proto.showModal = originalShowModal;
    proto.close = originalClose;
  });

  it.each([false, true])(
    'links only to public pages and the login (collapsed: %s), with no prefetch',
    (isCollapsed) => {
      const { container } = renderSidebar({
        presentationMode: true,
        isCollapsed,
      });

      // the brand link is hidden on the collapsed rail
      expect(hrefs(container)).toEqual(
        isCollapsed ? ['/', LOGIN, '/pricing'] : ['/', '/', LOGIN, '/pricing']
      );
      container.querySelectorAll('a').forEach((a) => {
        expect(a).toHaveAttribute('data-prefetch', 'false');
      });
    }
  );

  it('keeps Home Page and offers PRO Upgrade although the visuals are PRO', () => {
    renderSidebar({ presentationMode: true });
    expect(screen.getByRole('link', { name: /Home Page/ })).toHaveAttribute(
      'href',
      '/'
    );
    expect(screen.getByRole('link', { name: /PRO Upgrade/ })).toHaveAttribute(
      'href',
      '/pricing'
    );
  });

  it('hides management, sessions, PRO pages, PNG download and the account menu', () => {
    renderSidebar({ presentationMode: true });
    for (const text of [
      'Usage',
      'MANAGEMENT',
      'Account Settings',
      'Help & Support',
      'Affiliate Portal',
      'SESSIONS',
      '28-Pair Screener',
      'Currency Index Comparison PRO',
      'PNG Download',
      'Pro Plan',
      'Trader',
      'Log out',
    ]) {
      expect(screen.queryByText(text)).not.toBeInTheDocument();
    }
    expect(screen.queryByTestId('thread-list')).not.toBeInTheDocument();
  });

  it('shows a Guest badge and a Sign in link under the country prefix', () => {
    mockPathname = '/th/terminal-ads';
    renderSidebar({ presentationMode: true });
    const footer = screen.getByTestId('sidebar-guest-footer');
    expect(within(footer).getByText('Guest')).toBeInTheDocument();
    expect(
      within(footer).getByRole('link', { name: 'Sign in' })
    ).toHaveAttribute('href', `/th${LOGIN}`);
  });

  it.each([
    ['Real-Time Alerts', false],
    ['Notifications', false],
    ['Real-Time Alerts', true],
    ['Notifications', true],
  ])(
    '%s is a button that opens its preview sheet (collapsed: %s)',
    (label, isCollapsed) => {
      renderSidebar({ presentationMode: true, isCollapsed });
      const button = screen.getByRole('button', {
        name: new RegExp(`^${label}`),
      });
      expect(button).toHaveAttribute('aria-haspopup', 'dialog');

      fireEvent.click(button);
      expect(screen.getByRole('dialog')).toHaveAccessibleName(label);

      fireEvent.click(
        screen.getByRole('button', { name: 'Back to workspace' })
      );
      expect(screen.getByTestId('explore-sheet')).not.toHaveAttribute('open');
    }
  );

  it('hands the choice to the host when it renders the sheet itself', () => {
    const onOpenExplore = jest.fn();
    renderSidebar({ presentationMode: true, onOpenExplore });
    fireEvent.click(screen.getByRole('button', { name: /^Real-Time Alerts/ }));
    expect(onOpenExplore).toHaveBeenCalledWith('alerts');
    expect(screen.queryByTestId('explore-sheet')).not.toBeInTheDocument();
  });

  // A prefetching Link fetches the route's 307 to R2 in the background, which connect-src refuses.
  it.each([false, true])(
    'downloads the PRO chart through a plain anchor, not a Link (collapsed: %s)',
    (isCollapsed) => {
      mockPathname = '/terminal';
      renderSidebar({ isCollapsed });

      const download = screen.getByRole('link', { name: 'PNG Download' });
      expect(download).toHaveAttribute('href', '/api/chart/download');
      // the mocked next/link stamps data-prefetch on everything it renders
      expect(download).not.toHaveAttribute('data-prefetch');
    }
  );

  it('is unchanged without presentationMode', () => {
    mockPathname = '/terminal';
    const { container } = renderSidebar();
    expect(hrefs(container)).toEqual(
      expect.arrayContaining([
        '/alerts',
        '/notifications',
        '/usage',
        '/settings/profile',
        '/affiliate/dashboard',
        '/api/chart/download',
        '/pro/currency-index',
      ])
    );
    expect(hrefs(container)).not.toContain('/pricing');
    expect(screen.getByText('SESSIONS')).toBeInTheDocument();
    expect(screen.getByTestId('thread-list')).toBeInTheDocument();
    expect(
      screen.queryByTestId('sidebar-guest-footer')
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('explore-sheet')).not.toBeInTheDocument();
  });
});
