import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { GuidedChatPanel } from '@/components/ads/guided-chat-panel';
import {
  AdsPreviewSignalContext,
  type AdsPreviewSignal,
} from '@/components/ads/preview-signal';

/**
 * TA-P4 and TA-P7: the guided chat panel, with fake timers. The welcome waits for the preview to run, shows
 * "DavinTrade AI is typing…" for 800 ms, types at about 35 characters per second (at once under
 * `prefers-reduced-motion` or after a reload), and is announced once. Chips and typed questions
 * answer from the curated bank; nothing goes to the network. Each answer shows the typing indicator,
 * streams in at about 72 characters per second, and a separate `WARNING:` balloon follows answers
 * number 1, 4, 7, ... (TA-P7).
 */

let mockPathname = '/terminal-ads';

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
      t: (key: string, fallback?: string) =>
        jest
          .requireActual('@/lib/billing/plan-terms-text')
          .fillPlanTerms(dictionary[key] ?? fallback ?? key),
    }),
  };
});

const { fillPlanTerms } = jest.requireActual<
  typeof import('@/lib/billing/plan-terms-text')
>('@/lib/billing/plan-terms-text');
const dictionary = require('@/lib/i18n/dictionaries/en-US.json') as Record<
  string,
  string
>;
const WELCOME = dictionary['terminalAds.guide.welcome'] as string;
const TYPING = dictionary['terminalAds.guide.typing'] as string;
const DISCLAIMER = dictionary['chat.disclaimer.text'] as string;
const answer = (topic: string): string =>
  fillPlanTerms(dictionary[`terminalAds.guide.answer.${topic}`] as string);
const FALLBACK = dictionary['terminalAds.guide.fallback'] as string;
const CTA = fillPlanTerms(dictionary['terminalAds.guide.cta'] as string);
const WARNING = (
  dictionary['terminalAds.guide.warning'] ?? 'WARNING: {disclaimer}'
).replace('{disclaimer}', DISCLAIMER);

function setReducedMotion(reduce: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: reduce && query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
      onchange: null,
    }),
  });
}

function renderPanel(
  signal: Partial<AdsPreviewSignal> = {},
  props: React.ComponentProps<typeof GuidedChatPanel> = {}
) {
  const value: AdsPreviewSignal = {
    running: true,
    resumed: false,
    liveAi: false,
    ...signal,
  };
  return render(
    <AdsPreviewSignalContext.Provider value={value}>
      <GuidedChatPanel {...props} />
    </AdsPreviewSignalContext.Provider>
  );
}

const advance = (ms: number): void => {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
};

/** Long enough for the indicator and the longest answer to finish. */
const finishReply = (): void => advance(20_000);

const warnings = (): HTMLElement[] => screen.queryAllByTestId('guide-warning');

/** What the thread holds, in order. */
const threadOrder = (): string[] =>
  Array.from(
    screen
      .getByTestId('guide-thread')
      .querySelectorAll<HTMLElement>(
        '[data-testid="guide-question"], [data-testid="guide-reply"], [data-testid="guide-warning"]'
      )
  ).map((node) => node.dataset['testid'] as string);

const chip = (name: string): HTMLElement =>
  within(screen.getByRole('group')).getByRole('button', { name });

/** The one polite live region of the panel. */
const liveRegion = (): HTMLElement => {
  const regions = document.querySelectorAll('[aria-live="polite"]');
  expect(regions).toHaveLength(1);
  return regions[0] as HTMLElement;
};

/** The visible thread (the live region repeats each answer for screen readers). */
const thread = () => within(screen.getByTestId('guide-thread'));

const typeAndSend = (text: string): void => {
  const box = screen.getByRole('textbox');
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: 'Enter' });
};

let fetchSpy: jest.Mock;

beforeEach(() => {
  jest.useFakeTimers();
  setReducedMotion(false);
  mockPathname = '/terminal-ads';
  fetchSpy = jest.fn();
  (globalThis as { fetch: unknown }).fetch = fetchSpy;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('GuidedChatPanel welcome', () => {
  it('shows nothing until the preview runs', () => {
    renderPanel({ running: false });
    advance(10_000);
    expect(screen.queryByText(TYPING)).toBeNull();
    expect(screen.queryByText(WELCOME)).toBeNull();
    expect(liveRegion()).toHaveTextContent('');
  });

  it('shows the typing indicator for 800 ms, then types the welcome at about 35 chars/s', () => {
    renderPanel();
    expect(screen.getByText(TYPING)).toBeInTheDocument();
    advance(799);
    expect(screen.getByText(TYPING)).toBeInTheDocument();
    expect(screen.queryByTestId('guide-welcome')).toBeNull();

    advance(1); // 800 ms: the indicator goes, the typing starts
    expect(screen.queryByText(TYPING)).toBeNull();
    const welcome = screen.getByTestId('guide-welcome');
    expect(welcome.textContent ?? '').toBe('');

    advance(1000); // ~35 characters
    const typed = screen.getByTestId('guide-welcome').textContent ?? '';
    expect(typed.length).toBeGreaterThanOrEqual(33);
    expect(typed.length).toBeLessThanOrEqual(37);
    expect(WELCOME.startsWith(typed)).toBe(true);
  });

  it('finishes the welcome and announces it once, only when it is complete', () => {
    renderPanel();
    advance(800 + 2000);
    expect(liveRegion()).toHaveTextContent('');
    advance(10_000);
    expect(screen.getByTestId('guide-welcome')).toHaveTextContent(WELCOME);
    expect(liveRegion()).toHaveTextContent(WELCOME);
    // the typed text is not itself a live region
    expect(
      screen.getByTestId('guide-welcome').closest('[aria-live]')
    ).toBeNull();
  });

  it('shows the welcome at once, with no indicator, under prefers-reduced-motion', () => {
    setReducedMotion(true);
    renderPanel();
    expect(screen.queryByText(TYPING)).toBeNull();
    expect(screen.getByTestId('guide-welcome')).toHaveTextContent(WELCOME);
    expect(liveRegion()).toHaveTextContent(WELCOME);
  });

  it('shows the welcome at once after a reload while the preview runs', () => {
    renderPanel({ resumed: true });
    expect(screen.queryByText(TYPING)).toBeNull();
    expect(screen.getByTestId('guide-welcome')).toHaveTextContent(WELCOME);
  });

  it('starts when the entry modal closes (running turns true), not before', () => {
    const view = renderPanel({ running: false });
    advance(5000);
    expect(screen.queryByText(TYPING)).toBeNull();
    view.rerender(
      <AdsPreviewSignalContext.Provider
        value={{ running: true, resumed: false, liveAi: false }}
      >
        <GuidedChatPanel />
      </AdsPreviewSignalContext.Provider>
    );
    expect(screen.getByText(TYPING)).toBeInTheDocument();
  });

  it('keeps the guided chat while the live-AI signal is on (P6 owns that branch)', () => {
    renderPanel({ liveAi: true });
    advance(60_000);
    expect(screen.getByTestId('guide-welcome')).toHaveTextContent(WELCOME);
    expect(screen.getByTestId('guided-chat-panel')).toHaveAttribute(
      'data-live-ai',
      'true'
    );
  });
});

describe('GuidedChatPanel chips and questions', () => {
  it('offers the four approved chips once the welcome is complete', () => {
    renderPanel();
    advance(60_000);
    const chips = within(screen.getByRole('group')).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual([
      'What does this workspace show?',
      'What do the M5 channel lines mean?',
      'Free vs PRO plan',
      'How does the 7-day trial work?',
    ]);
  });

  it('answers a chip with the curated answer', () => {
    renderPanel();
    advance(60_000);
    fireEvent.click(chip('Free vs PRO plan'));
    finishReply();
    expect(thread().getByText(answer('plans'))).toBeInTheDocument();
    // the visitor's question is in the thread too
    expect(screen.getByTestId('guide-question')).toHaveTextContent(
      'Free vs PRO plan'
    );
    expect(liveRegion()).toHaveTextContent(answer('plans'));
  });

  it.each([
    ['How do I sign up?', 'signup'],
    ['Which languages do you support?', 'languages'],
    ['what is the EDT overlay', 'channel'],
  ])(
    'answers the typed question "%s" with the %s answer',
    (question, topic) => {
      renderPanel();
      advance(60_000);
      typeAndSend(question);
      finishReply();
      expect(thread().getByText(answer(topic))).toBeInTheDocument();
      expect(screen.getByRole('textbox')).toHaveValue('');
    }
  );

  it('sends on Enter, adds a line on Shift+Enter, and ignores Enter while composing', () => {
    renderPanel();
    advance(60_000);
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'free trial' } });

    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
    expect(screen.queryByTestId('guide-question')).toBeNull();

    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    expect(screen.queryByTestId('guide-question')).toBeNull();

    fireEvent.keyDown(box, { key: 'Enter' });
    finishReply();
    expect(thread().getByText(answer('trial'))).toBeInTheDocument();
  });

  it('does not send an empty question', () => {
    renderPanel();
    advance(60_000);
    const box = screen.getByRole('textbox');
    fireEvent.keyDown(box, { key: 'Enter' });
    fireEvent.change(box, { target: { value: '   ' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.queryAllByTestId('guide-reply')).toHaveLength(0);
    expect(
      screen.getByRole('button', { name: 'Send question' })
    ).toBeDisabled();
  });

  it('answers anything else with the fallback and a 7-day PRO trial link', () => {
    expect(CTA).toBe('Start 7-day PRO trial');
    renderPanel();
    advance(60_000);
    typeAndSend('Will gold go up today?');
    finishReply();
    expect(thread().getByText(FALLBACK)).toBeInTheDocument();
    const cta = screen.getByRole('link', { name: CTA });
    expect(cta).toHaveAttribute('href', '/register?callbackUrl=%2Fterminal');
  });

  it('keeps the country prefix on the trial link', () => {
    mockPathname = '/th/terminal-ads';
    renderPanel();
    advance(60_000);
    typeAndSend('tell me a joke');
    finishReply();
    expect(screen.getByRole('link', { name: CTA })).toHaveAttribute(
      'href',
      '/th/register?callbackUrl=%2Fterminal'
    );
  });

  it('completes the welcome at once when the visitor sends a question while it is typing', () => {
    renderPanel();
    advance(800 + 1000);
    typeAndSend('free vs pro');
    expect(screen.getByTestId('guide-welcome')).toHaveTextContent(WELCOME);
    expect(liveRegion()).toHaveTextContent(WELCOME);
    finishReply();
    expect(thread().getByText(answer('plans'))).toBeInTheDocument();
    expect(liveRegion()).toHaveTextContent(answer('plans'));
  });

  it('calls onCollapsePanel from the collapse button when it is given', () => {
    const onCollapsePanel = jest.fn();
    renderPanel({}, { onCollapsePanel });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse panel' }));
    expect(onCollapsePanel).toHaveBeenCalledTimes(1);
  });

  it('keeps its hidden text inside the panel: the thread and the section are positioned', () => {
    // Browser finding (TA-P4): an absolutely positioned sr-only span inside an overflow container that is
    // not positioned escapes the clip and made the page itself scrollable on 390x844 after a question.
    renderPanel();
    advance(60_000);
    typeAndSend('How do I sign up?');
    expect(screen.getByTestId('guide-thread')).toHaveClass('relative');
    expect(screen.getByTestId('guided-chat-panel')).toHaveClass('relative');
  });

  it('makes zero network calls through the whole flow', () => {
    renderPanel();
    advance(60_000);
    fireEvent.click(chip('Free vs PRO plan'));
    typeAndSend('How do I sign up?');
    typeAndSend('Will gold go up today?');
    finishReply();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('GuidedChatPanel answers: thinking, then streaming (TA-P7)', () => {
  it('shows the question at once, then the indicator for 800 ms, then streams the answer', () => {
    renderPanel();
    advance(60_000);
    typeAndSend('Will gold go up today?');

    expect(screen.getByTestId('guide-question')).toHaveTextContent(
      'Will gold go up today?'
    );
    expect(screen.getByText(TYPING)).toBeInTheDocument();
    expect(screen.queryByTestId('guide-reply')).toBeNull();
    advance(799);
    expect(screen.getByText(TYPING)).toBeInTheDocument();
    expect(screen.queryByTestId('guide-reply')).toBeNull();

    advance(1);
    expect(screen.queryByText(TYPING)).toBeNull();
    advance(1_000); // 65 to 80 characters
    const streamed = screen.getByTestId('guide-reply-text');
    const text = streamed.textContent ?? '';
    expect(text.length).toBeGreaterThanOrEqual(62);
    expect(text.length).toBeLessThanOrEqual(82);
    expect(FALLBACK.startsWith(text)).toBe(true);
    // while it streams it is not read out, and nothing hangs below it yet
    expect(streamed).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('link', { name: CTA })).toBeNull();
    expect(warnings()).toHaveLength(0);
    expect(liveRegion()).not.toHaveTextContent(FALLBACK);

    finishReply();
    expect(screen.getByTestId('guide-reply-text')).toHaveTextContent(FALLBACK);
    expect(screen.getByTestId('guide-reply-text')).not.toHaveAttribute(
      'aria-hidden'
    );
    expect(screen.getByRole('link', { name: CTA })).toBeInTheDocument();
    expect(warnings()).toHaveLength(1);
    expect(liveRegion()).toHaveTextContent(FALLBACK);
  });

  it('shows the answer and the warning at once under prefers-reduced-motion', () => {
    setReducedMotion(true);
    renderPanel();
    typeAndSend('Will gold go up today?');
    expect(screen.queryByText(TYPING)).toBeNull();
    expect(thread().getByText(FALLBACK)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: CTA })).toBeInTheDocument();
    expect(warnings()).toHaveLength(1);
    expect(liveRegion()).toHaveTextContent(FALLBACK);
  });

  it('completes the previous answer when another question arrives while it is on the way', () => {
    renderPanel();
    advance(60_000);
    typeAndSend('How do I sign up?');
    advance(1_000); // still streaming
    typeAndSend('free trial');

    expect(thread().getByText(answer('signup'))).toBeInTheDocument();
    expect(thread().queryByText(answer('trial'))).toBeNull();
    expect(screen.getByText(TYPING)).toBeInTheDocument();
    expect(threadOrder()).toEqual([
      'guide-question',
      'guide-reply',
      'guide-warning',
      'guide-question',
    ]);

    finishReply();
    expect(thread().getByText(answer('trial'))).toBeInTheDocument();
    expect(screen.getAllByTestId('guide-reply')).toHaveLength(2);
    expect(warnings()).toHaveLength(1);
  });

  it('completes an answer that is still thinking when another question arrives', () => {
    renderPanel();
    advance(60_000);
    typeAndSend('How do I sign up?');
    advance(100);
    typeAndSend('free trial');
    expect(thread().getByText(answer('signup'))).toBeInTheDocument();
    expect(screen.getAllByTestId('guide-typing')).toHaveLength(1);
    finishReply();
    expect(thread().getByText(answer('trial'))).toBeInTheDocument();
  });

  it('leaves no timer behind when it unmounts in the middle of an answer', () => {
    const view = renderPanel();
    advance(60_000);
    typeAndSend('How do I sign up?');
    advance(1_000);
    view.unmount();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('GuidedChatPanel warning balloon (TA-P7)', () => {
  it('puts the disclaimer in no answer bubble, and in a WARNING balloon after answers 1, 4 and 7', () => {
    renderPanel();
    advance(60_000);
    const counts: number[] = [];
    for (let reply = 1; reply <= 7; reply += 1) {
      typeAndSend('How do I sign up?');
      finishReply();
      counts.push(warnings().length);
    }
    expect(counts).toEqual([1, 1, 1, 2, 2, 2, 3]);
    for (const bubble of screen.getAllByTestId('guide-reply')) {
      expect(bubble).not.toHaveTextContent(DISCLAIMER);
    }
    for (const warning of warnings()) {
      expect(warning).toHaveTextContent(WARNING);
      expect(warning).toHaveAttribute('role', 'note');
      expect(warning).toHaveAttribute('data-warning-kind', 'legal');
      // not dismissable
      expect(within(warning).queryByRole('button')).toBeNull();
    }
    const order = threadOrder();
    expect(order.slice(0, 4)).toEqual([
      'guide-question',
      'guide-reply',
      'guide-warning',
      'guide-question',
    ]);
  });

  it('shows no warning before the first question', () => {
    renderPanel();
    advance(60_000);
    expect(warnings()).toHaveLength(0);
  });
});
