import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { ExploreSheet } from '@/components/ads/explore-sheet';
import { GuidedChatPanel } from '@/components/ads/guided-chat-panel';
import { PreviewCountdown } from '@/components/ads/preview-countdown';
import { PreviewEndModal } from '@/components/ads/preview-end-modal';
import { PreviewLifecycle } from '@/components/ads/preview-lifecycle';
import { PreviewQuotaView } from '@/components/ads/preview-quota-view';
import { AdsPreviewSignalContext } from '@/components/ads/preview-signal';
import { TerminalAdsLoginBanner } from '@/components/ads/terminal-ads-login-banner';
import { ChatSidebar } from '@/components/chat-sidebar';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';

/**
 * TA-T4: which actions of the preview are reported. The gate and the wire format are covered by
 * `__tests__/lib/tracking/preview-tracking.test.ts`.
 */

jest.mock('@/lib/tracking/preview-tracking', () => ({
  trackPreviewEvent: jest.fn(),
}));

jest.mock('next/navigation', () => ({
  usePathname: () => '/terminal-ads',
  useRouter: () => ({ replace: jest.fn() }),
}));

jest.mock('next-auth/react', () => ({
  useSession: () => ({ status: 'unauthenticated', data: null }),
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

// the click must not navigate jsdom
jest.mock('next/link', () => ({
  __esModule: true,
  default: React.forwardRef<
    HTMLAnchorElement,
    React.AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }
  >(function MockLink({ prefetch: _prefetch, onClick, ...props }, ref) {
    return (
      <a
        ref={ref}
        {...props}
        onClick={(event) => {
          event.preventDefault();
          onClick?.(event);
        }}
      />
    );
  }),
}));

jest.mock('@/lib/context/locale-context', () => {
  const dictionary = require('@/lib/i18n/dictionaries/en-US.json') as Record<
    string,
    string
  >;
  const t = (key: string, fallback?: string): string =>
    dictionary[key] ?? fallback ?? key;
  return { useLocale: () => ({ language: 'en-US', t }) };
});

jest.mock('@/components/chat/thread-list', () => ({
  ThreadList: () => <div />,
}));
jest.mock('@/components/chat/demo-source', () => ({ useDemo: () => null }));

const dictionary = require('@/lib/i18n/dictionaries/en-US.json') as Record<
  string,
  string
>;
const track = trackPreviewEvent as jest.Mock;
const link = (key: string): HTMLElement =>
  screen.getByRole('link', { name: dictionary[key] as string });

function expectIntent(source: string): void {
  expect(track.mock.calls).toEqual([
    ['SignupIntent', { customData: { source } }],
  ]);
  track.mockClear();
}

const proto = HTMLDialogElement.prototype as unknown as {
  showModal?: () => void;
  close?: () => void;
};
const originalShowModal = proto.showModal;
const originalClose = proto.close;

beforeEach(() => {
  jest.useFakeTimers();
  track.mockClear();
  window.localStorage.clear();
  global.fetch = jest.fn().mockResolvedValue({ ok: true }) as never;
  proto.showModal = function (this: HTMLDialogElement): void {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement): void {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  jest.useRealTimers();
  proto.showModal = originalShowModal;
  proto.close = originalClose;
  window.history.pushState({}, '', '/');
});

describe('guided chat', () => {
  function renderChat(): void {
    render(
      <AdsPreviewSignalContext.Provider
        value={{ running: true, resumed: true, liveAi: false }}
      >
        <GuidedChatPanel />
      </AdsPreviewSignalContext.Provider>
    );
  }

  function type(question: string): void {
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: question } });
    fireEvent.keyDown(input, { key: 'Enter' });
  }

  it('reports nothing for the welcome', () => {
    renderChat();
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(track).not.toHaveBeenCalled();
  });

  it('reports every chip and typed question as chat engagement', () => {
    renderChat();

    type('zzz qqq');
    fireEvent.click(
      screen.getAllByRole('button').find((b) => b.closest('[role="group"]'))!
    );

    expect(track.mock.calls).toEqual([
      ['PreviewEngaged', { engagement: 'chat' }],
      ['PreviewEngaged', { engagement: 'chat' }],
    ]);
  });

  it('reports the register link of the fallback answer', () => {
    renderChat();
    type('zzz qqq');
    // the link appears once the answer has streamed in (TA-P7)
    act(() => {
      jest.advanceTimersByTime(20_000);
    });
    track.mockClear();

    fireEvent.click(screen.getByRole('link'));

    expectIntent('chat');
  });
});

describe('explore sheet', () => {
  it('reports each opening once, not a re-render and not a close', () => {
    const view = render(<ExploreSheet topic={null} onClose={jest.fn()} />);
    expect(track).not.toHaveBeenCalled();

    view.rerender(<ExploreSheet topic="alerts" onClose={jest.fn()} />);
    view.rerender(<ExploreSheet topic="alerts" onClose={jest.fn()} />);
    view.rerender(<ExploreSheet topic={null} onClose={jest.fn()} />);
    view.rerender(<ExploreSheet topic="alerts" onClose={jest.fn()} />);

    expect(track.mock.calls).toEqual([
      [
        'PreviewEngaged',
        { engagement: 'sheet', customData: { topic: 'alerts' } },
      ],
      [
        'PreviewEngaged',
        { engagement: 'sheet', customData: { topic: 'alerts' } },
      ],
    ]);
  });

  it('reports its register link', () => {
    render(<ExploreSheet topic="dashboard" onClose={jest.fn()} />);
    track.mockClear();

    fireEvent.click(link('terminalAds.explore.create_account'));

    expectIntent('sheet');
  });
});

describe('the clock', () => {
  it('reports PreviewCompleted once at 0:00', () => {
    render(
      <PreviewLifecycle>
        <div />
      </PreviewLifecycle>
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Start my 5-minute preview' })
    );
    act(() => {
      jest.advanceTimersByTime(299_000);
    });
    expect(track).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(5_000);
    });

    expect(track.mock.calls).toEqual([['PreviewCompleted']]);
  });
});

describe('sign-up and sign-in links', () => {
  it('countdown menu: both', () => {
    render(<PreviewCountdown remainingSeconds={200} warning={false} />);
    fireEvent.click(screen.getByRole('button'));
    fireEvent.click(link('terminalAds.countdown.create_account'));
    expectIntent('countdown');

    fireEvent.click(link('terminalAds.countdown.sign_in'));
    expectIntent('countdown');
  });

  it('end modal: both', () => {
    render(<PreviewEndModal />);
    fireEvent.click(link('terminalAds.end.continue'));
    expectIntent('end_modal');

    fireEvent.click(link('terminalAds.end.create_account'));
    expectIntent('end_modal');
  });

  it('end modal: the automatic redirect is not an intent', () => {
    render(<PreviewEndModal />);
    act(() => {
      jest.advanceTimersByTime(50_000);
    });
    expect(track).not.toHaveBeenCalled();
  });

  it('quota screen: both', () => {
    render(<PreviewQuotaView />);
    fireEvent.click(link('terminalAds.quota.sign_in'));
    expectIntent('quota');

    fireEvent.click(link('terminalAds.quota.create_account'));
    expectIntent('quota');
  });

  it('sidebar guest footer: Sign in', () => {
    render(<ChatSidebar presentationMode />);
    fireEvent.click(link('terminalAds.sidebar.sign_in'));
    expectIntent('sidebar');
  });

  it('login banner of the preview: register', () => {
    window.history.pushState(
      {},
      '',
      '/login?from=terminal-ads&callbackUrl=%2Fterminal'
    );
    render(<TerminalAdsLoginBanner />);
    fireEvent.click(link('terminalAds.loginBanner.cta'));
    expectIntent('login_banner');
  });
});
