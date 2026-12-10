import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { PreviewLifecycle } from '@/components/ads/preview-lifecycle';
import { useAdsPreviewSignal } from '@/components/ads/preview-signal';
import { PREVIEW_STORAGE_KEY } from '@/lib/ads/preview-clock';

/**
 * TA-P4: what `PreviewLifecycle` tells the guided chat. `running` is false behind the entry modal and
 * true once the clock runs, so the welcome is typed where the visitor can see it; `resumed` is true
 * after a reload with time left; `liveAi` is the server's flag, passed through.
 */

jest.mock('next/navigation', () => ({
  usePathname: () => '/terminal-ads',
  useRouter: () => ({ replace: jest.fn() }),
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

const proto = HTMLDialogElement.prototype as unknown as {
  showModal?: () => void;
  close?: () => void;
};
const originalShowModal = proto.showModal;
const originalClose = proto.close;

function Probe(): React.JSX.Element {
  const signal = useAdsPreviewSignal();
  return (
    <div
      data-testid="probe"
      data-running={String(signal.running)}
      data-resumed={String(signal.resumed)}
      data-live-ai={String(signal.liveAi)}
    />
  );
}

const probe = (): HTMLElement => screen.getByTestId('probe');

describe('PreviewLifecycle -> guided chat signal', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    localStorage.clear();
    window.history.pushState({}, '', '/terminal-ads');
    (globalThis as { fetch: unknown }).fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, status: 204 });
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

  it('is not running while the entry modal is open, and running after Start', () => {
    render(
      <PreviewLifecycle>
        <Probe />
      </PreviewLifecycle>
    );
    expect(probe()).toHaveAttribute('data-running', 'false');
    expect(probe()).toHaveAttribute('data-resumed', 'false');

    fireEvent.click(
      screen.getByRole('button', { name: 'Start my 5-minute preview' })
    );
    expect(probe()).toHaveAttribute('data-running', 'true');
    expect(probe()).toHaveAttribute('data-resumed', 'false');
  });

  it('is running and resumed after a reload with time left (no entry modal)', () => {
    localStorage.setItem(
      PREVIEW_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        startedAt: Date.now() - 60_000,
        visibleMs: 60_000,
      })
    );
    render(
      <PreviewLifecycle>
        <Probe />
      </PreviewLifecycle>
    );
    expect(probe()).toHaveAttribute('data-running', 'true');
    expect(probe()).toHaveAttribute('data-resumed', 'true');
  });

  it('stops running when the preview ends', () => {
    window.history.pushState({}, '', '/terminal-ads?previewSeconds=8');
    render(
      <PreviewLifecycle>
        <Probe />
      </PreviewLifecycle>
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Start my 5-minute preview' })
    );
    act(() => {
      jest.advanceTimersByTime(9000);
    });
    expect(probe()).toHaveAttribute('data-running', 'false');
  });

  it('passes the server flag through, false by default', () => {
    const { unmount } = render(
      <PreviewLifecycle>
        <Probe />
      </PreviewLifecycle>
    );
    expect(probe()).toHaveAttribute('data-live-ai', 'false');
    unmount();

    render(
      <PreviewLifecycle liveAi>
        <Probe />
      </PreviewLifecycle>
    );
    expect(probe()).toHaveAttribute('data-live-ai', 'true');
  });
});
