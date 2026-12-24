import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { PreviewLifecycle } from '@/components/ads/preview-lifecycle';
import { PREVIEW_STORAGE_KEY } from '@/lib/ads/preview-clock';

/**
 * TA-P3 fake-timer tests of the whole preview loop (plan §9 item 4): the entry modal starts the
 * clock, the countdown counts down once a second and turns amber at 1:00 with a toast, 0:00 opens
 * the non-dismissible end modal (and marks the quota used), the end modal redirects after 45 s, and
 * a hidden tab pauses the clock. The workspace itself is stubbed: only the lifecycle is under test.
 */

const mockReplace = jest.fn();
let mockPathname = '/terminal-ads';

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ replace: mockReplace }),
}));

jest.mock('@/lib/context/locale-context', () => {
  const dictionary = require('@/lib/i18n/dictionaries/en-US.json') as Record<
    string,
    string
  >;
  return {
    useLocale: () => ({
      language: 'en-US',
      t: (key: string, fallback?: string) =>
        jest
          .requireActual('@/lib/billing/plan-terms-text')
          .fillPlanTerms(dictionary[key] ?? fallback ?? key),
    }),
  };
});

// jsdom has no modal <dialog>: a faithful enough stand-in for the two methods the modals call
const proto = HTMLDialogElement.prototype as unknown as {
  showModal?: () => void;
  close?: () => void;
};
const originalShowModal = proto.showModal;
const originalClose = proto.close;

let visibility: DocumentVisibilityState = 'visible';
const fetchMock = jest.fn();

function renderPreview(): ReturnType<typeof render> {
  return render(
    <PreviewLifecycle>
      <div data-testid="workspace">workspace</div>
    </PreviewLifecycle>
  );
}

function advance(ms: number): void {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

function chipTime(): string {
  return screen.getByTestId('preview-countdown-time').textContent ?? '';
}

function startPreview(): void {
  fireEvent.click(
    screen.getByRole('button', { name: 'Start my 5-minute preview' })
  );
}

function setVisibility(next: DocumentVisibilityState): void {
  visibility = next;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

describe('PreviewLifecycle', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    localStorage.clear();
    window.history.pushState({}, '', '/terminal-ads');
    mockReplace.mockClear();
    mockPathname = '/terminal-ads';
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, status: 204 });
    (global as unknown as { fetch: typeof fetchMock }).fetch = fetchMock;
    proto.showModal = function (this: HTMLDialogElement): void {
      this.setAttribute('open', '');
    };
    proto.close = function (this: HTMLDialogElement): void {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

  afterEach(() => {
    jest.useRealTimers();
    proto.showModal = originalShowModal;
    proto.close = originalClose;
  });

  describe('entry modal', () => {
    it('opens over the workspace and does not start the clock', () => {
      renderPreview();

      expect(screen.getByTestId('workspace')).toBeInTheDocument();
      const modal = screen.getByTestId('preview-entry-modal');
      expect(modal).toHaveAttribute('open');
      expect(
        within(modal).getByText('PRO workspace preview')
      ).toBeInTheDocument();
      expect(screen.queryByTestId('preview-countdown')).toBeNull();
      advance(30_000);
      expect(localStorage.getItem(PREVIEW_STORAGE_KEY)).toBeNull();
    });

    it('starts the 5-minute clock from the primary button', () => {
      renderPreview();
      startPreview();

      expect(screen.queryByTestId('preview-entry-modal')).toBeNull();
      expect(chipTime()).toBe('5:00');
      const stored = JSON.parse(
        localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}'
      );
      expect(stored.startedAt).toEqual(expect.any(Number));
      expect(stored.endedAt).toBeNull();
    });

    it('starts the clock from Esc (the dialog cancel event) as well', () => {
      renderPreview();
      const modal = screen.getByTestId('preview-entry-modal');

      const cancel = new Event('cancel', { cancelable: true });
      act(() => {
        modal.dispatchEvent(cancel);
      });

      expect(cancel.defaultPrevented).toBe(true);
      expect(chipTime()).toBe('5:00');
    });

    it('starts the clock from the × button as well', () => {
      renderPreview();
      fireEvent.click(
        screen.getByRole('button', { name: 'Close and start the preview' })
      );

      expect(chipTime()).toBe('5:00');
    });
  });

  describe('countdown', () => {
    it('counts down once a second from 5:00', () => {
      renderPreview();
      startPreview();

      advance(1_000);
      expect(chipTime()).toBe('4:59');
      advance(27_000);
      expect(chipTime()).toBe('4:32');
      expect(screen.getByTestId('preview-countdown')).toHaveAttribute(
        'data-warning',
        'false'
      );
    });

    it('is a non-live timer, named with the time left and the action', () => {
      renderPreview();
      startPreview();
      advance(28_000);

      const timer = screen.getByRole('timer');
      expect(timer).toHaveAttribute('aria-live', 'off');
      expect(
        screen.getByRole('button', {
          name: /Preview time left: 4 min 32 s\..*create a free account or sign in/,
        })
      ).toBeInTheDocument();
    });

    it('opens a small menu with Create free account and Sign in, keeping the country prefix', () => {
      mockPathname = '/th/terminal-ads';
      renderPreview();
      startPreview();

      fireEvent.click(
        screen.getByTestId('preview-countdown').querySelector('button')!
      );

      expect(
        screen.getByRole('link', { name: 'Create free account' })
      ).toHaveAttribute('href', '/th/register?callbackUrl=%2Fterminal');
      expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
        'href',
        '/th/login?from=terminal-ads&callbackUrl=%2Fterminal'
      );
    });

    it('is a large amber badge at the middle top from 768 px, and keeps the corner below (TA-P7)', () => {
      renderPreview();
      startPreview();

      const root = screen.getByTestId('preview-countdown');
      expect(root).toHaveClass(
        'md:left-1/2',
        'md:-translate-x-1/2',
        'md:end-auto',
        'md:top-[calc(env(safe-area-inset-top,0px)+10px)]',
        // below 768 px: the top-end corner of TA-P3
        'top-[calc(env(safe-area-inset-top,0px)+12px)]',
        'end-[calc(env(safe-area-inset-right,0px)+12px)]'
      );
      const button = root.querySelector('button')!;
      expect(button).toHaveClass(
        'md:h-11',
        'md:px-5',
        'md:text-base',
        'md:bg-amber-500',
        'md:text-slate-950',
        // mobile size unchanged
        'h-8',
        'text-xs'
      );
      expect(screen.getByTestId('preview-countdown-time')).toHaveClass(
        'font-mono',
        'tabular-nums',
        'md:text-lg',
        'md:font-extrabold'
      );
      expect(button).toHaveTextContent('PRO preview');
      expect(screen.getByTestId('preview-countdown-dot')).toHaveAttribute(
        'aria-hidden',
        'true'
      );
      expect(screen.queryByTestId('preview-countdown-urgent')).toBeNull();
    });

    it('centres the menu under the badge from 768 px (TA-P7)', () => {
      renderPreview();
      startPreview();

      fireEvent.click(
        screen.getByTestId('preview-countdown').querySelector('button')!
      );

      expect(screen.getByRole('group', { name: /./ })).toHaveClass(
        'end-0',
        'md:left-1/2',
        'md:-translate-x-1/2',
        'md:end-auto'
      );
    });

    it('adds an urgent pulse in the last minute (TA-P7)', () => {
      renderPreview();
      startPreview();
      advance(240_000);

      expect(screen.getByTestId('preview-countdown-urgent')).toHaveClass(
        'motion-safe:animate-pulse',
        'pointer-events-none'
      );
    });

    it('turns amber with a toast and one polite announcement at 1:00', () => {
      renderPreview();
      startPreview();

      advance(239_000);
      expect(chipTime()).toBe('1:01');
      expect(screen.getByTestId('preview-countdown')).toHaveAttribute(
        'data-warning',
        'false'
      );
      expect(screen.queryByTestId('preview-toast')).toBeNull();

      advance(1_000);
      expect(chipTime()).toBe('1:00');
      expect(screen.getByTestId('preview-countdown')).toHaveAttribute(
        'data-warning',
        'true'
      );
      expect(screen.getByTestId('preview-toast')).toHaveTextContent(
        '1 minute left in your preview. Create a free account to keep going.'
      );
      expect(screen.getByRole('status')).toHaveTextContent(
        '1 minute left in your preview.'
      );
    });

    it('the toast goes away by itself and never takes focus', () => {
      renderPreview();
      startPreview();
      advance(240_000);
      expect(screen.getByTestId('preview-toast')).toBeInTheDocument();

      advance(8_000);

      expect(screen.queryByTestId('preview-toast')).toBeNull();
    });

    it('writes the visible time to localStorage every 5 seconds', () => {
      renderPreview();
      startPreview();

      advance(10_000);

      const stored = JSON.parse(
        localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}'
      );
      expect(stored.visibleMs).toBeGreaterThanOrEqual(9_500);
      expect(stored.visibleMs).toBeLessThanOrEqual(10_500);
    });
  });

  describe('0:00 and the end modal', () => {
    function reachEnd(): void {
      renderPreview();
      startPreview();
      advance(300_000);
    }

    it('opens the end modal with the three next steps and removes the chip', () => {
      reachEnd();

      const modal = screen.getByTestId('preview-end-modal');
      expect(modal).toHaveAttribute('open');
      expect(
        within(modal).getByRole('heading', {
          name: 'Your 5-minute preview has ended',
        })
      ).toBeInTheDocument();
      const steps = within(modal).getAllByRole('listitem');
      expect(steps).toHaveLength(3);
      expect(steps[0]).toHaveTextContent('Google, X or email');
      expect(steps[0].textContent).not.toMatch(/LinkedIn/);
      expect(
        within(modal).getByText(/7-day free trial for new PRO subscribers/)
      ).toBeInTheDocument();
      expect(
        within(modal).getByRole('link', { name: 'Continue to sign in' })
      ).toHaveAttribute(
        'href',
        '/login?from=terminal-ads&callbackUrl=%2Fterminal'
      );
      expect(
        within(modal).getByRole('link', { name: 'Create free account' })
      ).toHaveAttribute('href', '/register?callbackUrl=%2Fterminal');
      expect(screen.queryByTestId('preview-countdown')).toBeNull();
      expect(screen.getByRole('status')).toHaveTextContent(
        'Your preview has ended'
      );
    });

    it('marks the quota used before showing it: POST to the API and endedAt in localStorage', () => {
      reachEnd();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/ads/preview/used',
        expect.objectContaining({ method: 'POST' })
      );
      const stored = JSON.parse(
        localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}'
      );
      expect(stored.endedAt).toEqual(expect.any(Number));
    });

    it('cannot be dismissed: Esc is refused, there is no × button, and a close re-opens it', () => {
      reachEnd();
      const modal = screen.getByTestId('preview-end-modal');

      const cancel = new Event('cancel', { cancelable: true });
      act(() => {
        modal.dispatchEvent(cancel);
      });
      expect(cancel.defaultPrevented).toBe(true);
      expect(within(modal).queryByRole('button')).toBeNull();

      // Chrome closes a modal on a second Esc whatever the first cancel handler said
      act(() => {
        modal.removeAttribute('open');
        modal.dispatchEvent(new Event('close'));
      });
      expect(modal).toHaveAttribute('open');
    });

    it('counts 45 seconds visibly and then replaces the URL with the login page', () => {
      reachEnd();
      const line = screen.getByTestId('preview-end-redirect');
      expect(line).toHaveAttribute('aria-live', 'polite');
      expect(line).toHaveTextContent('Taking you to sign in in 45 s…');

      advance(15_000);
      expect(line).toHaveTextContent('Taking you to sign in in 30 s…');
      expect(mockReplace).not.toHaveBeenCalled();

      advance(30_000);
      expect(mockReplace).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith(
        '/login?from=terminal-ads&callbackUrl=%2Fterminal'
      );
    });

    it('keeps the country prefix on the redirect', () => {
      mockPathname = '/th/terminal-ads';
      reachEnd();

      advance(45_000);

      expect(mockReplace).toHaveBeenCalledWith(
        '/th/login?from=terminal-ads&callbackUrl=%2Fterminal'
      );
    });

    it('a reload after 0:00 shows the quota screen, never a new preview', () => {
      const view = renderPreview();
      startPreview();
      advance(300_000);
      view.unmount();

      renderPreview();

      expect(screen.getByTestId('preview-quota')).toBeInTheDocument();
      expect(screen.queryByTestId('workspace')).toBeNull();
      expect(screen.queryByTestId('preview-entry-modal')).toBeNull();
    });
  });

  describe('visible time', () => {
    it('a hidden tab pauses the clock and shows resume where it stopped', () => {
      renderPreview();
      startPreview();
      advance(10_000);
      expect(chipTime()).toBe('4:50');

      setVisibility('hidden');
      advance(120_000);
      setVisibility('visible');
      expect(chipTime()).toBe('4:50');

      advance(5_000);
      expect(chipTime()).toBe('4:45');
      expect(screen.queryByTestId('preview-end-modal')).toBeNull();
    });

    it('saves the time when the tab hides', () => {
      renderPreview();
      startPreview();
      advance(7_000);

      setVisibility('hidden');

      const stored = JSON.parse(
        localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}'
      );
      expect(stored.visibleMs).toBeGreaterThanOrEqual(6_750);
      expect(stored.visibleMs).toBeLessThanOrEqual(7_250);
    });

    it('saves the time on pagehide', () => {
      renderPreview();
      startPreview();
      advance(3_000);

      act(() => {
        window.dispatchEvent(new Event('pagehide'));
      });

      const stored = JSON.parse(
        localStorage.getItem(PREVIEW_STORAGE_KEY) ?? '{}'
      );
      expect(stored.visibleMs).toBeGreaterThanOrEqual(2_750);
    });
  });

  describe('coming back', () => {
    it('continues the same countdown after a reload with time left, without the entry modal', () => {
      localStorage.setItem(
        PREVIEW_STORAGE_KEY,
        JSON.stringify({ startedAt: 1, visibleMs: 200_000, endedAt: null })
      );

      renderPreview();

      expect(screen.queryByTestId('preview-entry-modal')).toBeNull();
      expect(screen.getByTestId('workspace')).toBeInTheDocument();
      expect(chipTime()).toBe('1:40');
      advance(1_000);
      expect(chipTime()).toBe('1:39');
    });

    it('ends at once when the stored time is already used up', () => {
      localStorage.setItem(
        PREVIEW_STORAGE_KEY,
        JSON.stringify({ startedAt: 1, visibleMs: 300_000, endedAt: null })
      );

      renderPreview();

      expect(screen.getByTestId('preview-end-modal')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('shows the quota screen instead of the workspace when only localStorage remembers the used preview', () => {
      localStorage.setItem(
        PREVIEW_STORAGE_KEY,
        JSON.stringify({ startedAt: 1, visibleMs: 300_000, endedAt: 2 })
      );

      renderPreview();

      expect(screen.queryByTestId('workspace')).toBeNull();
      const quota = screen.getByTestId('preview-quota');
      expect(
        within(quota).getByRole('heading', {
          name: 'Your preview quota has been used up',
        })
      ).toBeInTheDocument();
      expect(
        within(quota).getByRole('link', { name: 'Sign in' })
      ).toHaveAttribute(
        'href',
        '/login?from=terminal-ads&callbackUrl=%2Fterminal'
      );
      expect(
        within(quota).getByRole('link', { name: 'Create free account' })
      ).toHaveAttribute('href', '/register?callbackUrl=%2Fterminal');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('treats corrupt storage as a first visit', () => {
      localStorage.setItem(PREVIEW_STORAGE_KEY, '{oops');

      renderPreview();

      expect(screen.getByTestId('preview-entry-modal')).toBeInTheDocument();
    });

    it('still runs the preview when storage is blocked', () => {
      const getItem = jest
        .spyOn(Storage.prototype, 'getItem')
        .mockImplementation(() => {
          throw new Error('blocked');
        });
      const setItem = jest
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(() => {
          throw new Error('blocked');
        });

      renderPreview();
      startPreview();
      advance(2_000);

      expect(chipTime()).toBe('4:58');
      getItem.mockRestore();
      setItem.mockRestore();
    });
  });

  describe('?previewSeconds test hook (outside production)', () => {
    it('shortens the preview: 8 s budget, warning at half, end at 0', () => {
      window.history.pushState({}, '', '/terminal-ads?previewSeconds=8');
      renderPreview();
      startPreview();
      expect(chipTime()).toBe('0:08');

      advance(4_000);
      expect(screen.getByTestId('preview-countdown')).toHaveAttribute(
        'data-warning',
        'true'
      );
      expect(screen.getByTestId('preview-toast')).toBeInTheDocument();

      advance(4_000);
      expect(screen.getByTestId('preview-end-modal')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
