/**
 * TA-P8: the polite Free-vs-PRO comparison on `/free` for visitors who ran the `/terminal-ads`
 * preview. It waits 60 seconds of visible time, never stacks on the upgrade modal, shows once per
 * browser, and claims only what the product does today (decision Q3).
 */

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { FreeWorkspace } from '@/app/free/free-workspace';
import { PostPreviewComparisonGate } from '@/components/ads/post-preview-comparison-modal';
import {
  POST_PREVIEW_MODAL_DELAY_MS,
  POST_PREVIEW_SEEN_KEY,
} from '@/lib/ads/post-preview-modal';
import { PREVIEW_STORAGE_KEY } from '@/lib/ads/preview-clock';
import enUS from '@/lib/i18n/dictionaries/en-US.json';
import { fillPlanTerms } from '@/lib/billing/plan-terms-text';
import { PRO_TIER_CONFIG } from '@/lib/tier-config';

jest.mock('@/lib/context/locale-context', () => ({
  useLocale: () => ({
    t: (key: string, fallback?: string) =>
      jest
        .requireActual('@/lib/billing/plan-terms-text')
        .fillPlanTerms(
          (
            jest.requireActual('@/lib/i18n/dictionaries/en-US.json') as Record<
              string,
              string
            >
          )[key] ??
            fallback ??
            key
        ),
    formatCurrency: (usd: number) => `US$${usd.toFixed(2)}`,
  }),
  Translated: ({ fallback }: { fallback: string }) => <>{fallback}</>,
}));

jest.mock('@/lib/hooks/useAffiliateConfig', () => ({
  useAffiliateConfig: () => ({ regularPrice: 37 }),
}));

jest.mock('@/components/workspace/trading-workspace', () => ({
  TradingWorkspace: (props: { onOpenUpgradeModal?: () => void }) => (
    <button type="button" onClick={props.onOpenUpgradeModal}>
      PRO-gated control
    </button>
  ),
}));

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const en = enUS as Record<string, string>;
const TITLE = 'Welcome to your Free Workbench';

let visibility: DocumentVisibilityState = 'visible';

function setVisibility(next: DocumentVisibilityState): void {
  visibility = next;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

function advance(ms: number): void {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

const dialog = (): HTMLElement | null => screen.queryByRole('dialog');
const seen = (): string | null => localStorage.getItem(POST_PREVIEW_SEEN_KEY);

function startPreview(): void {
  localStorage.setItem(
    PREVIEW_STORAGE_KEY,
    JSON.stringify({
      startedAt: 1_700_000_000_000,
      visibleMs: 300_000,
      endedAt: 1_700_000_400_000,
    })
  );
}

function openModal(props: { aiAnalystEnabled?: boolean } = {}) {
  const view = render(<PostPreviewComparisonGate {...props} />);
  advance(POST_PREVIEW_MODAL_DELAY_MS);
  return view;
}

// jsdom cannot navigate: stop the link's default after React has handled the click
const stopNavigation = (event: Event): void => event.preventDefault();

beforeAll(() => {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  document.addEventListener('click', stopNavigation);
});

afterAll(() => {
  document.removeEventListener('click', stopNavigation);
  delete (document as unknown as { visibilityState?: unknown }).visibilityState;
});

beforeEach(() => {
  jest.useFakeTimers();
  visibility = 'visible';
  localStorage.clear();
  startPreview();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('when it opens', () => {
  it('renders nothing at first, and nothing just before 60 seconds', () => {
    const { container } = render(<PostPreviewComparisonGate />);
    expect(dialog()).toBeNull();
    expect(container).toBeEmptyDOMElement();
    advance(POST_PREVIEW_MODAL_DELAY_MS - 1);
    expect(dialog()).toBeNull();
    expect(seen()).toBeNull();
  });

  it('opens at 60 seconds and records it at once', () => {
    openModal();
    expect(screen.getByRole('dialog', { name: TITLE })).toBeInTheDocument();
    expect(seen()).toBe('1');
  });

  it('counts only visible time', () => {
    render(<PostPreviewComparisonGate />);
    advance(40_000);
    setVisibility('hidden');
    advance(10 * POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).toBeNull();
    setVisibility('visible');
    advance(19_999);
    expect(dialog()).toBeNull();
    advance(1);
    expect(dialog()).not.toBeNull();
  });

  it('does not start counting in a tab opened in the background', () => {
    visibility = 'hidden';
    render(<PostPreviewComparisonGate />);
    advance(10 * POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).toBeNull();
    setVisibility('visible');
    advance(POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).not.toBeNull();
  });

  it('pauses while suppressed and opens after it is released', () => {
    const view = render(<PostPreviewComparisonGate suppressed />);
    advance(10 * POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).toBeNull();
    expect(seen()).toBeNull();
    view.rerender(<PostPreviewComparisonGate suppressed={false} />);
    advance(POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).not.toBeNull();
  });

  it('keeps the time already counted across a suppression', () => {
    const view = render(<PostPreviewComparisonGate />);
    advance(45_000);
    view.rerender(<PostPreviewComparisonGate suppressed />);
    advance(POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).toBeNull();
    view.rerender(<PostPreviewComparisonGate suppressed={false} />);
    advance(15_000);
    expect(dialog()).not.toBeNull();
  });

  it('stays closed without a preview', () => {
    localStorage.removeItem(PREVIEW_STORAGE_KEY);
    openModal();
    expect(dialog()).toBeNull();
    expect(seen()).toBeNull();
  });

  it('stays closed for a PRO account', () => {
    render(<PostPreviewComparisonGate isFreeTier={false} />);
    advance(10 * POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).toBeNull();
    expect(seen()).toBeNull();
  });

  it('stays closed when another tab showed it during the wait', () => {
    render(<PostPreviewComparisonGate />);
    advance(30_000);
    localStorage.setItem(POST_PREVIEW_SEEN_KEY, '1');
    advance(30_000);
    expect(dialog()).toBeNull();
  });

  it('leaves no timer behind when the page is left', () => {
    const view = render(<PostPreviewComparisonGate />);
    view.unmount();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('how it closes', () => {
  const closers: [string, () => void][] = [
    [
      'Continue on Free',
      () =>
        fireEvent.click(
          screen.getByRole('button', { name: 'Continue on Free' })
        ),
    ],
    [
      'the close button',
      () => fireEvent.click(screen.getByRole('button', { name: 'Close' })),
    ],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    [
      'the backdrop',
      () => {
        advance(1);
        fireEvent.pointerDown(document.body);
      },
    ],
    [
      'Upgrade to PRO',
      () =>
        fireEvent.click(screen.getByRole('link', { name: 'Upgrade to PRO' })),
    ],
  ];

  it.each(closers)('closes for good with %s', (_name, close) => {
    const view = openModal();
    localStorage.removeItem(POST_PREVIEW_SEEN_KEY);
    close();
    expect(dialog()).toBeNull();
    expect(seen()).toBe('1');
    advance(10 * POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).toBeNull();
    view.unmount();
    openModal();
    expect(dialog()).toBeNull();
  });

  it('does not come back on the same page when storage cannot be written', () => {
    const setItem = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
    openModal();
    fireEvent.click(screen.getByRole('button', { name: 'Continue on Free' }));
    advance(10 * POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).toBeNull();
    setItem.mockRestore();
  });

  it('links the upgrade to /pricing', () => {
    openModal();
    expect(
      screen.getByRole('link', { name: 'Upgrade to PRO' })
    ).toHaveAttribute('href', '/pricing');
  });

  it('puts the keyboard on the safe choice first', () => {
    openModal();
    advance(1);
    expect(
      screen.getByRole('button', { name: 'Continue on Free' })
    ).toHaveFocus();
  });
});

describe('what it says', () => {
  const text = (): string => dialog()?.textContent ?? '';

  it('shows the live price and the trial terms', () => {
    openModal();
    expect(text()).toContain('then US$37.00 / month');
    expect(text()).toContain('US$0.00');
    expect(text()).toContain(
      fillPlanTerms(en['terminalAds.freeModal.description'] as string)
    );
    expect(text()).toContain(
      fillPlanTerms(en['terminalAds.end.small_print'] as string)
    );
  });

  it('names the watermark difference and the real alert limit', () => {
    openModal();
    expect(text()).toContain('DavinTrade background watermark');
    expect(text()).toContain('without any chart watermark');
    expect(text()).toContain(`Up to ${PRO_TIER_CONFIG.maxAlerts} active`);
  });

  it('claims nothing the product does not do', () => {
    openModal({ aiAnalystEnabled: true });
    for (const claim of [
      /e-?mail/i,
      /push/i,
      /\bSMS\b/,
      /market comments/i,
      /priority/i,
      /chat history/i,
      /past PRO/i,
    ]) {
      expect(text()).not.toMatch(claim);
    }
  });

  it('does not mention the AI Analyst while it is not live for everybody', () => {
    openModal();
    // the lead and the card names are not claims about the analyst
    expect(text()).not.toMatch(/AI Analyst/i);
  });

  it('shows the AI Analyst on both sides once it is live', () => {
    openModal({ aiAnalystEnabled: true });
    expect(text()).toContain(en['terminalAds.freeModal.free_ai']);
    expect(text()).toContain(en['terminalAds.freeModal.pro_ai']);
  });
});

describe('on /free', () => {
  it('sends an upgrade press straight to /pricing, with no upgrade modal in between', () => {
    mockPush.mockClear();
    render(<FreeWorkspace />);
    fireEvent.click(screen.getByText('PRO-gated control'));
    expect(mockPush).toHaveBeenCalledWith('/pricing');
    expect(screen.queryByText('close upgrade modal')).toBeNull();
  });

  it('passes the tier and the analyst flag on', () => {
    const pro = render(<FreeWorkspace isFreeTier={false} />);
    advance(POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()).toBeNull();
    pro.unmount();
    render(<FreeWorkspace aiAnalystEnabled />);
    advance(POST_PREVIEW_MODAL_DELAY_MS);
    expect(dialog()?.textContent).toContain(en['terminalAds.freeModal.pro_ai']);
  });
});
