import React from 'react';
import {
  render as rtlRender,
  screen,
  fireEvent,
  within,
  type RenderOptions,
} from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

import { LocaleProvider } from '@/lib/context/locale-context';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';
import { TradingWorkspace } from '@/components/workspace/trading-workspace';
import { ZOOM_PROFILE_STORAGE_KEY } from '@/hooks/use-zoom-profile-preference';

/**
 * TA-P2: below 768 px the ad route's workspace is the `Chart over Chat` stack with a bottom tab bar
 * (`Chart + AI` · `Market context` · `Menu`); at 768 px and wider, and without the opt-in prop, it is
 * the 4-panel group as before. The panels are stubbed: only the layout wiring is under test.
 */

jest.mock('next/navigation', () => ({
  usePathname: () => '/terminal-ads',
}));

jest.mock('next/dynamic', () => () => {
  const MockChart = (props: {
    layout?: string;
    reserveTopEndInset?: boolean;
    topBarLeading?: React.ReactNode;
    upperTimeframe?: string;
    lowerTimeframe?: string;
    isPro?: boolean;
  }): React.JSX.Element => (
    <div
      data-testid="chart"
      data-layout={props.layout ?? 'stacked'}
      data-inset={String(props.reserveTopEndInset === true)}
      data-timeframes={`${props.upperTimeframe},${props.lowerTimeframe}`}
      data-is-pro={String(props.isPro)}
    >
      {props.topBarLeading}
    </div>
  );
  return MockChart;
});

jest.mock('@/components/chat-sidebar', () => ({
  ChatSidebar: ({
    onToggleCollapse,
    presentationMode,
    isCollapsed,
  }: {
    onToggleCollapse?: () => void;
    presentationMode?: boolean;
    isCollapsed?: boolean;
  }) => (
    <button
      type="button"
      data-testid="sidebar"
      data-presentation={String(presentationMode)}
      data-collapsed={String(isCollapsed)}
      onClick={onToggleCollapse}
    >
      sidebar
    </button>
  ),
}));

jest.mock('@/components/chat-panel', () => ({
  __esModule: true,
  default: () => <div data-testid="chat-panel">chat</div>,
}));

jest.mock('@/components/ads/guided-chat-panel', () => ({
  __esModule: true,
  GuidedChatPanel: ({ onCollapsePanel }: { onCollapsePanel?: () => void }) => (
    <div data-testid="guided-chat-panel">
      guide
      {onCollapsePanel ? (
        <button type="button" onClick={onCollapsePanel}>
          collapse-guide
        </button>
      ) : null}
    </div>
  ),
}));

jest.mock('@/components/market-comments-panel', () => ({
  __esModule: true,
  default: () => <div data-testid="market-panel">market</div>,
}));

function render(ui: React.ReactElement, options?: RenderOptions) {
  return rtlRender(ui, {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <LocaleProvider>{children}</LocaleProvider>
    ),
    ...options,
  });
}

const originalMatchMedia = window.matchMedia;

function setViewport(belowMd: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: belowMd && query.includes('max-width: 767.98px'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
}

// jsdom has no modal <dialog>: a faithful enough stand-in for the two methods the sheet calls
const proto = HTMLDialogElement.prototype as unknown as {
  showModal?: () => void;
  close?: () => void;
};
const originalShowModal = proto.showModal;
const originalClose = proto.close;

describe('TradingWorkspace mobilePresentationLayout', () => {
  beforeEach(() => {
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    localStorage.setItem(ZOOM_PROFILE_STORAGE_KEY, 'M15_M5');
    proto.showModal = function (this: HTMLDialogElement): void {
      this.setAttribute('open', '');
    };
    proto.close = function (this: HTMLDialogElement): void {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    proto.showModal = originalShowModal;
    proto.close = originalClose;
  });

  describe('below 768 px', () => {
    beforeEach(() => setViewport(true));

    it('stacks the chart over the chat, with the three tabs', () => {
      render(<TradingWorkspace tier="PRO" mobilePresentationLayout />);

      expect(screen.getByTestId('mobile-workspace')).toBeInTheDocument();
      expect(document.getElementById('panel-a-sidebar')).toBeNull();
      const section = screen.getByTestId('mobile-section-chart-ai');
      expect(section).toHaveClass('flex');
      const chart = within(section).getByTestId('chart');
      const chat = within(section).getByTestId('chat-panel');
      // the chart comes first in the document, the chat after it
      expect(
        chart.compareDocumentPosition(chat) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(chart).toHaveAttribute('data-timeframes', 'M15,M5');

      const nav = screen.getByRole('navigation', {
        name: 'Workspace sections',
      });
      expect(within(nav).getAllByRole('button')).toHaveLength(3);
      expect(screen.getByTestId('mobile-tab-chart-ai')).toHaveTextContent(
        'Chart + AI'
      );
      expect(screen.getByTestId('mobile-tab-market-context')).toHaveTextContent(
        'Market context'
      );
      expect(screen.getByTestId('mobile-tab-menu')).toHaveTextContent('Menu');
      expect(screen.getByTestId('mobile-tab-chart-ai')).toHaveAttribute(
        'aria-current',
        'true'
      );
    });

    it('shows the M15 chart with the overlay, keeps the chip corner free and toggles the stacked view', () => {
      render(<TradingWorkspace tier="PRO" mobilePresentationLayout />);

      const chart = screen.getByTestId('chart');
      expect(chart).toHaveAttribute('data-layout', 'upper-only');
      expect(chart).toHaveAttribute('data-inset', 'true');

      const toggle = screen.getByTestId('mobile-chart-view-toggle');
      expect(toggle).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(toggle);
      expect(screen.getByTestId('chart')).toHaveAttribute(
        'data-layout',
        'stacked'
      );
      expect(screen.getByTestId('mobile-chart-view-toggle')).toHaveAttribute(
        'aria-pressed',
        'true'
      );
      fireEvent.click(screen.getByTestId('mobile-chart-view-toggle'));
      expect(screen.getByTestId('chart')).toHaveAttribute(
        'data-layout',
        'upper-only'
      );
    });

    it('switches to Market context and back without unmounting the chart or the chat', () => {
      render(<TradingWorkspace tier="PRO" mobilePresentationLayout />);
      const chart = screen.getByTestId('chart');
      const chat = screen.getByTestId('chat-panel');

      fireEvent.click(screen.getByTestId('mobile-tab-market-context'));
      expect(screen.getByTestId('market-panel')).toBeInTheDocument();
      expect(screen.getByTestId('mobile-section-chart-ai')).toHaveClass(
        'hidden'
      );
      expect(screen.getByTestId('mobile-tab-market-context')).toHaveAttribute(
        'aria-current',
        'true'
      );
      expect(screen.getByTestId('mobile-tab-chart-ai')).not.toHaveAttribute(
        'aria-current'
      );
      // the same DOM nodes: nothing was remounted
      expect(screen.getByTestId('chart')).toBe(chart);
      expect(screen.getByTestId('chat-panel')).toBe(chat);

      fireEvent.click(screen.getByTestId('mobile-tab-chart-ai'));
      expect(screen.queryByTestId('market-panel')).not.toBeInTheDocument();
      expect(screen.getByTestId('mobile-section-chart-ai')).toHaveClass('flex');
      expect(screen.getByTestId('chart')).toBe(chart);
    });

    it('opens the sidebar in a modal sheet and closes it with the close button', () => {
      render(
        <TradingWorkspace
          tier="PRO"
          presentationMode
          mobilePresentationLayout
        />
      );
      const sheet = screen.getByTestId('mobile-menu-sheet');
      expect(sheet).not.toHaveAttribute('open');
      expect(screen.queryByTestId('sidebar')).not.toBeInTheDocument();
      expect(screen.getByTestId('mobile-tab-menu')).toHaveAttribute(
        'aria-expanded',
        'false'
      );

      fireEvent.click(screen.getByTestId('mobile-tab-menu'));
      expect(sheet).toHaveAttribute('open');
      expect(sheet).toHaveAccessibleName('Menu');
      expect(screen.getByTestId('sidebar')).toHaveAttribute(
        'data-presentation',
        'true'
      );
      expect(screen.getByTestId('sidebar')).toHaveAttribute(
        'data-collapsed',
        'false'
      );
      expect(screen.getByTestId('mobile-tab-menu')).toHaveAttribute(
        'aria-expanded',
        'true'
      );
      // the close button holds focus
      const close = screen.getByRole('button', {
        name: 'Close menu',
        hidden: true,
      });
      expect(close).toHaveFocus();

      fireEvent.click(close);
      expect(sheet).not.toHaveAttribute('open');
      expect(screen.queryByTestId('sidebar')).not.toBeInTheDocument();
      expect(screen.getByTestId('mobile-tab-menu')).toHaveAttribute(
        'aria-expanded',
        'false'
      );
    });

    it('closes the sheet on a press outside the panel and on the native close event', () => {
      render(<TradingWorkspace tier="PRO" mobilePresentationLayout />);
      const sheet = screen.getByTestId('mobile-menu-sheet');

      fireEvent.click(screen.getByTestId('mobile-tab-menu'));
      expect(sheet).toHaveAttribute('open');
      fireEvent.click(sheet); // the dimmed area is the dialog itself
      expect(sheet).not.toHaveAttribute('open');

      fireEvent.click(screen.getByTestId('mobile-tab-menu'));
      expect(sheet).toHaveAttribute('open');
      // Escape ends in the native `close` event
      fireEvent(sheet, new Event('close'));
      expect(screen.queryByTestId('sidebar')).not.toBeInTheDocument();
    });

    it('closes the sheet from the sidebar header button as well', () => {
      render(<TradingWorkspace tier="PRO" mobilePresentationLayout />);
      fireEvent.click(screen.getByTestId('mobile-tab-menu'));
      fireEvent.click(screen.getByTestId('sidebar'));
      expect(screen.getByTestId('mobile-menu-sheet')).not.toHaveAttribute(
        'open'
      );
    });

    it('mounts the guided chat, not the AI Analyst, under the chart in presentation mode (TA-P4)', () => {
      render(
        <TradingWorkspace
          tier="PRO"
          presentationMode
          mobilePresentationLayout
        />
      );
      const section = screen.getByTestId('mobile-section-chart-ai');
      const chart = within(section).getByTestId('chart');
      const guide = within(section).getByTestId('guided-chat-panel');
      expect(screen.queryByTestId('chat-panel')).not.toBeInTheDocument();
      expect(
        chart.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      // no collapse chevron on a phone
      expect(
        screen.queryByRole('button', { name: 'collapse-guide' })
      ).not.toBeInTheDocument();
    });

    it('keeps the desktop group when the prop is not given', () => {
      render(<TradingWorkspace tier="PRO" />);
      expect(screen.queryByTestId('mobile-workspace')).not.toBeInTheDocument();
      expect(document.getElementById('panel-a-sidebar')).not.toBeNull();
      expect(screen.getByTestId('chart')).toHaveAttribute(
        'data-layout',
        'stacked'
      );
    });
  });

  describe('768 px and wider', () => {
    beforeEach(() => setViewport(false));

    it('mounts the guided chat in Panel B in presentation mode and keeps it mounted when the panel collapses (TA-P4)', () => {
      render(
        <TradingWorkspace
          tier="PRO"
          presentationMode
          mobilePresentationLayout
        />
      );
      const panelB = document.getElementById('panel-b-chat') as HTMLElement;
      expect(
        within(panelB).getByTestId('guided-chat-panel')
      ).toBeInTheDocument();
      expect(screen.queryByTestId('chat-panel')).not.toBeInTheDocument();

      const guide = screen.getByTestId('guided-chat-panel');
      fireEvent.click(screen.getByRole('button', { name: 'collapse-guide' }));
      // same node: the conversation is not discarded behind the rail
      expect(screen.getByTestId('guided-chat-panel')).toBe(guide);
    });

    it('keeps a free strip above the panels for the preview countdown in presentation mode only (TA-P7)', () => {
      const view = render(
        <TradingWorkspace
          tier="PRO"
          presentationMode
          mobilePresentationLayout
        />
      );
      const root = view.container.firstElementChild as HTMLElement;
      expect(root).toHaveClass('h-screen', 'md:pt-16');
      expect(root.firstElementChild).toHaveClass('h-full', 'md:border-t');
      view.unmount();

      const terminal = render(
        <TradingWorkspace tier="PRO" mobilePresentationLayout />
      );
      const plain = terminal.container.firstElementChild as HTMLElement;
      expect(plain).not.toHaveClass('md:pt-16');
      expect(plain.firstElementChild).toHaveClass('h-screen');
    });

    it('renders the 4-panel group, unchanged', () => {
      render(<TradingWorkspace tier="PRO" mobilePresentationLayout />);
      expect(screen.queryByTestId('mobile-workspace')).not.toBeInTheDocument();
      for (const id of [
        'panel-a-sidebar',
        'panel-b-chat',
        'panel-c-chart',
        'panel-d-comments',
      ]) {
        expect(document.getElementById(id)).not.toBeNull();
      }
      expect(screen.getByTestId('chart')).toHaveAttribute(
        'data-layout',
        'stacked'
      );
      expect(screen.getByTestId('chart')).toHaveAttribute(
        'data-inset',
        'false'
      );
      expect(
        screen.queryByTestId('mobile-chart-view-toggle')
      ).not.toBeInTheDocument();
    });
  });

  it('falls back to the desktop group where matchMedia does not exist', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    render(<TradingWorkspace tier="PRO" mobilePresentationLayout />);
    expect(screen.queryByTestId('mobile-workspace')).not.toBeInTheDocument();
    expect(document.getElementById('panel-a-sidebar')).not.toBeNull();
  });
});
