import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

import { TradingWorkspace } from '@/components/workspace/trading-workspace';
import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

/**
 * TA-P5: below 768 px the sidebar lives in the `Menu` sheet. Choosing a signed-in page there closes
 * the menu and opens the preview sheet, so two modal dialogs are never stacked, and the preview sheet
 * outlives the sidebar that asked for it. The real `ChatSidebar` is used.
 */

jest.mock('next/navigation', () => ({
  usePathname: () => '/terminal-ads',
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

jest.mock('next/dynamic', () => () => {
  const MockChart = (): React.JSX.Element => <div data-testid="chart" />;
  return MockChart;
});

jest.mock('@/components/ads/guided-chat-panel', () => ({
  __esModule: true,
  GuidedChatPanel: () => <div data-testid="guided-chat-panel" />,
}));

jest.mock('@/components/market-comments-panel', () => ({
  __esModule: true,
  default: () => <div data-testid="market-panel" />,
}));

jest.mock('@/components/chat/demo-source', () => ({
  useDemo: () => null,
}));

const proto = HTMLDialogElement.prototype as unknown as {
  showModal?: () => void;
  close?: () => void;
};
const originalShowModal = proto.showModal;
const originalClose = proto.close;
const originalMatchMedia = window.matchMedia;

/** The order in which the two modal dialogs were opened and closed. */
let calls: string[] = [];

describe('TradingWorkspace mobile Menu -> preview sheet', () => {
  beforeEach(() => {
    calls = [];
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    proto.showModal = function (this: HTMLDialogElement): void {
      calls.push(`open:${this.dataset['testid']}`);
      this.setAttribute('open', '');
    };
    proto.close = function (this: HTMLDialogElement): void {
      calls.push(`close:${this.dataset['testid']}`);
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string) => ({
        matches: query.includes('max-width: 767.98px'),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        onchange: null,
        dispatchEvent: () => false,
      }),
    });
  });

  afterEach(() => {
    proto.showModal = originalShowModal;
    proto.close = originalClose;
    window.matchMedia = originalMatchMedia;
  });

  it('closes the menu first, then opens the sheet, and returns to the workspace', () => {
    render(
      <LocaleProvider initialPreferences={defaultPreferences}>
        <TradingWorkspace
          tier="PRO"
          presentationMode
          mobilePresentationLayout
        />
      </LocaleProvider>
    );
    const menu = screen.getByTestId('mobile-menu-sheet');
    const sheet = screen.getByTestId('explore-sheet');
    expect(sheet).not.toHaveAttribute('open');

    fireEvent.click(screen.getByTestId('mobile-tab-menu'));
    fireEvent.click(screen.getByRole('button', { name: /^Notifications/ }));

    expect(menu).not.toHaveAttribute('open');
    expect(sheet).toHaveAttribute('open');
    expect(sheet).toHaveAccessibleName('Notifications');
    expect(calls).toEqual([
      'open:mobile-menu-sheet',
      'close:mobile-menu-sheet',
      'open:explore-sheet',
    ]);
    expect(screen.getByTestId('mobile-tab-menu')).toHaveAttribute(
      'aria-expanded',
      'false'
    );

    fireEvent.click(screen.getByRole('button', { name: 'Back to workspace' }));
    expect(sheet).not.toHaveAttribute('open');
    expect(menu).not.toHaveAttribute('open');
  });

  it('has no preview sheet outside presentation mode', () => {
    render(
      <LocaleProvider initialPreferences={defaultPreferences}>
        <TradingWorkspace tier="PRO" mobilePresentationLayout />
      </LocaleProvider>
    );
    expect(screen.queryByTestId('explore-sheet')).not.toBeInTheDocument();
  });
});
