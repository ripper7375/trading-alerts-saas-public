'use client';

import { AlertTriangle, Bot, ChevronLeft, SendHorizontal } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useAdsPreviewSignal } from '@/components/ads/preview-signal';
import { Button } from '@/components/ui/button';
import {
  CHIPS_LABEL_KEY,
  CTA_KEY,
  FALLBACK_KEY,
  GUIDE_CHIP_TOPICS,
  GUIDE_REPLY_CHARS_PER_SECOND,
  GUIDE_TYPING_INDICATOR_MS,
  INPUT_LABEL_KEY,
  INPUT_PLACEHOLDER_KEY,
  REGION_LABEL_KEY,
  SEND_KEY,
  TITLE_KEY,
  TYPING_KEY,
  WARNING_KEY,
  WELCOME_KEY,
  YOU_KEY,
  answerKey,
  buildGuideKeywords,
  chipKey,
  matchGuideIntent,
  revealedCount,
  splitGraphemes,
  warningFollowsReply,
  type GuideIntent,
  type GuideTopic,
} from '@/lib/ads/guided-chat';
import { fillTemplate } from '@/lib/ads/preview-format';
import { previewRegisterHref } from '@/lib/ads/preview-links';
import { useLocale } from '@/lib/context/locale-context';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';
import { cn } from '@/lib/utils';

import { useThTrial } from './th-trial-context';

/** How often the typed text is brought up to date (the amount is computed from elapsed time). */
const TYPE_TICK_MS = 40;
/** Same limit as the AI Analyst composer. */
const MAX_QUESTION_LENGTH = 500;

type WelcomeStage = 'waiting' | 'indicator' | 'typing' | 'done';

type Message =
  | { id: number; role: 'user'; text: string }
  | { id: number; role: 'guide'; intent: GuideIntent }
  | { id: number; role: 'warning'; kind: 'legal' };

/** The answer that is on its way: first the indicator, then the text streams in. */
interface ActiveReply {
  id: number;
  stage: 'indicator' | 'typing';
  typed: number;
}

/** The trial answer has a second wording for where no card is needed (WP-B4). */
const replyKey = (intent: GuideIntent, thTrial: boolean): string => {
  if (intent === 'fallback') return FALLBACK_KEY;
  const key = answerKey(intent);
  return thTrial && intent === 'trial' ? `${key}_th` : key;
};

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

interface GuidedChatPanelProps {
  /** Desktop Panel B: the chevron that collapses the panel to its rail. Omitted on mobile. */
  onCollapsePanel?: () => void;
}

/**
 * The guided chat of `/terminal-ads` (plan TA-P4, §5.6, decision D3, "Now: guide"). It replaces the
 * switched-off AI Analyst panel in `presentationMode`.
 *
 * Once the preview runs (the entry modal is closed) it shows `DavinTrade AI is typing…` for 800 ms, then
 * types the welcome at about 35 characters per second (at once under `prefers-reduced-motion`, or after
 * a reload while the preview runs), and announces the finished text once through one polite live region
 * (the text being typed is not itself live). Four suggested-question chips and a free-text composer
 * answer from the curated bank (`lib/ads/guided-chat.ts`); anything else gets the fallback and a
 * `Start 7-day PRO trial` link.
 *
 * Each answer shows the same indicator and then streams in at about 72 characters per second (at once
 * under `prefers-reduced-motion`), and is announced once when it is complete. A question asked while an
 * answer is on its way completes that answer first. The educational disclaimer of the AI chat
 * (`chat.disclaimer.text`) is a separate `WARNING:` balloon after answers 1, 4, 7, ... (TA-P7); it has
 * no dismiss control.
 *
 * Offline by construction: no model, no `/api/chat/*`, nothing of the conversation is sent or stored.
 * The one request is the consented engagement count (TA-T4), which carries no text.
 */
export function GuidedChatPanel({
  onCollapsePanel,
}: GuidedChatPanelProps): React.JSX.Element {
  const { t } = useLocale();
  const thTrial = useThTrial();
  const pathname = usePathname();
  const { running, resumed, liveAi } = useAdsPreviewSignal();

  const welcomeText = t(WELCOME_KEY);
  const welcomeGraphemes = useMemo(
    () => splitGraphemes(welcomeText),
    [welcomeText]
  );
  const keywords = useMemo(() => buildGuideKeywords((key) => t(key)), [t]);

  const [stage, setStage] = useState<WelcomeStage>('waiting');
  const [typed, setTyped] = useState(0);
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeReply, setActiveReply] = useState<ActiveReply | null>(null);
  const [input, setInput] = useState('');
  const [announcement, setAnnouncement] = useState({ id: 0, text: '' });

  const stageRef = useRef<WelcomeStage>('waiting');
  const timersRef = useRef<{ start?: number; tick?: number }>({});
  const welcomeAnnouncedRef = useRef(false);
  const nextIdRef = useRef(1);
  // the answer on its way, and how many have been completed (for the warning cadence)
  const pendingReplyRef = useRef<{ id: number; text: string } | null>(null);
  const replyTimersRef = useRef<{ start?: number; tick?: number }>({});
  const completedRepliesRef = useRef(0);
  const threadRef = useRef<HTMLDivElement>(null);
  const totalRef = useRef(welcomeGraphemes.length);
  totalRef.current = welcomeGraphemes.length;

  const changeStage = useCallback((next: WelcomeStage): void => {
    stageRef.current = next;
    setStage(next);
  }, []);

  const announce = useCallback((text: string): void => {
    setAnnouncement((previous) => ({ id: previous.id + 1, text }));
  }, []);

  const clearTimers = useCallback((): void => {
    window.clearTimeout(timersRef.current.start);
    window.clearInterval(timersRef.current.tick);
    timersRef.current = {};
  }, []);

  // The welcome: waits for the running preview, then indicator (800 ms) -> typing -> done.
  useEffect(() => {
    if (!running || stageRef.current === 'done') return;
    if (resumed || prefersReducedMotion()) {
      setTyped(totalRef.current);
      changeStage('done');
      return;
    }
    changeStage('indicator');
    timersRef.current.start = window.setTimeout(() => {
      changeStage('typing');
      const startedAt = Date.now();
      timersRef.current.tick = window.setInterval(() => {
        const count = revealedCount(Date.now() - startedAt, totalRef.current);
        setTyped(count);
        if (count >= totalRef.current) {
          window.clearInterval(timersRef.current.tick);
          changeStage('done');
        }
      }, TYPE_TICK_MS);
    }, GUIDE_TYPING_INDICATOR_MS);
    return clearTimers;
  }, [running, resumed, changeStage, clearTimers]);

  // The finished welcome is announced once.
  useEffect(() => {
    if (stage !== 'done' || welcomeAnnouncedRef.current) return;
    welcomeAnnouncedRef.current = true;
    announce(welcomeText);
  }, [stage, welcomeText, announce]);

  const clearReplyTimers = useCallback((): void => {
    window.clearTimeout(replyTimersRef.current.start);
    window.clearInterval(replyTimersRef.current.tick);
    replyTimersRef.current = {};
  }, []);

  useEffect(() => clearReplyTimers, [clearReplyTimers]);

  /** Shows the pending answer in full, announces it once and adds the warning balloon when it is due. */
  const completeReply = useCallback((): void => {
    const pending = pendingReplyRef.current;
    if (pending === null) return;
    pendingReplyRef.current = null;
    clearReplyTimers();
    setActiveReply(null);
    announce(pending.text);
    completedRepliesRef.current += 1;
    if (!warningFollowsReply(completedRepliesRef.current)) return;
    const warning: Message = {
      id: nextIdRef.current++,
      role: 'warning',
      kind: 'legal',
    };
    setMessages((previous) => {
      const at = previous.findIndex((message) => message.id === pending.id);
      return [...previous.slice(0, at + 1), warning, ...previous.slice(at + 1)];
    });
  }, [announce, clearReplyTimers]);

  /** The indicator, then the text at the answer speed, then `completeReply`. */
  const startReply = useCallback(
    (id: number, text: string): void => {
      pendingReplyRef.current = { id, text };
      if (prefersReducedMotion()) {
        completeReply();
        return;
      }
      const total = splitGraphemes(text).length;
      setActiveReply({ id, stage: 'indicator', typed: 0 });
      replyTimersRef.current.start = window.setTimeout(() => {
        setActiveReply({ id, stage: 'typing', typed: 0 });
        const startedAt = Date.now();
        replyTimersRef.current.tick = window.setInterval(() => {
          const typedCount = revealedCount(
            Date.now() - startedAt,
            total,
            GUIDE_REPLY_CHARS_PER_SECOND
          );
          if (typedCount >= total) {
            completeReply();
            return;
          }
          setActiveReply({ id, stage: 'typing', typed: typedCount });
        }, TYPE_TICK_MS);
      }, GUIDE_TYPING_INDICATOR_MS);
    },
    [completeReply]
  );

  // While the welcome types, keep its end in view; after a question, show the start of that question
  // and its answer (a long answer on a phone must not scroll to its tail). A warning balloon below the
  // fold is brought up as far as the start of its answer allows.
  useEffect(() => {
    const thread = threadRef.current;
    if (!thread) return;
    const questions = thread.querySelectorAll<HTMLElement>(
      '[data-testid="guide-question"]'
    );
    const last = questions[questions.length - 1];
    if (last === undefined) {
      thread.scrollTop = thread.scrollHeight;
      return;
    }
    let top = last.offsetTop - 8;
    const tail = thread.lastElementChild as HTMLElement | null;
    if (tail?.dataset['testid'] === 'guide-warning') {
      const answer = tail.previousElementSibling as HTMLElement;
      const reveal =
        tail.offsetTop + tail.offsetHeight + 8 - thread.clientHeight;
      top = Math.max(top, Math.min(reveal, answer.offsetTop - 8));
    }
    thread.scrollTop = Math.max(0, top);
  }, [typed, stage, messages, activeReply]);

  const ask = useCallback(
    (question: string, intent: GuideIntent): void => {
      // a question during the typing completes the welcome, or the previous answer, first
      if (stageRef.current !== 'done') {
        clearTimers();
        setTyped(totalRef.current);
        changeStage('done');
      }
      completeReply();
      const asked: Message = {
        id: nextIdRef.current++,
        role: 'user',
        text: question,
      };
      const replyId = nextIdRef.current++;
      setMessages((previous) => [
        ...previous,
        asked,
        { id: replyId, role: 'guide', intent },
      ]);
      startReply(replyId, t(replyKey(intent, thTrial)));
      // never the question itself: only that one was asked (TA-T4, consented only)
      trackPreviewEvent('PreviewEngaged', { engagement: 'chat' });
    },
    [changeStage, clearTimers, completeReply, startReply, t, thTrial]
  );

  const submitText = useCallback((): void => {
    const question = input.trim();
    if (question === '') return;
    setInput('');
    ask(question, matchGuideIntent(question, keywords));
  }, [ask, input, keywords]);

  const pressChip = useCallback(
    (topic: GuideTopic): void => ask(t(chipKey(topic)), topic),
    [ask, t]
  );

  const welcomeDone = stage === 'done';
  const showWelcome = stage === 'typing' || welcomeDone;
  const registerHref = previewRegisterHref(pathname);
  const sendLabel = t(SEND_KEY);

  return (
    <section
      data-testid="guided-chat-panel"
      data-live-ai={liveAi ? 'true' : 'false'}
      aria-label={t(REGION_LABEL_KEY)}
      // `relative`: the visually hidden text inside must stay inside the panel (an absolutely positioned
      // child of a static ancestor escapes the scroll clip and makes the page itself scrollable)
      className="relative flex h-full w-full min-w-0 flex-col overflow-hidden border-e border-border bg-card"
    >
      <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-3 md:h-14 md:px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <Bot className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="truncate text-xs font-bold text-foreground">
            {t(TITLE_KEY)}
          </h2>
        </div>
        {onCollapsePanel === undefined ? null : (
          <Button
            variant="ghost"
            size="icon"
            onClick={onCollapsePanel}
            className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
            title={t('Collapse panel')}
            aria-label={t('Collapse panel')}
          >
            <ChevronLeft
              className="h-4 w-4 rtl:rotate-180"
              aria-hidden="true"
            />
          </Button>
        )}
      </header>

      <div
        ref={threadRef}
        data-testid="guide-thread"
        // a scrollable region has to be reachable with the keyboard
        tabIndex={0}
        aria-label={t(REGION_LABEL_KEY)}
        className="relative min-h-0 flex-1 select-text space-y-2 overflow-y-auto overscroll-contain px-3 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {stage === 'indicator' ? (
          <TypingIndicator label={t(TYPING_KEY)} />
        ) : null}

        {showWelcome ? (
          <GuideBubble>
            <p
              data-testid="guide-welcome"
              // while it types it is decoration: the finished text is announced once, by the live region
              aria-hidden={welcomeDone ? undefined : true}
            >
              {welcomeGraphemes.slice(0, typed).join('')}
            </p>
          </GuideBubble>
        ) : null}

        {messages.map((message) => {
          if (message.role === 'user') {
            return (
              <div
                key={message.id}
                data-testid="guide-question"
                className="ms-auto w-fit max-w-[85%] rounded-2xl rounded-ee-sm border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[13px] leading-relaxed text-foreground"
              >
                <span className="sr-only">{t(YOU_KEY)}: </span>
                <p className="whitespace-pre-wrap break-words">
                  {message.text}
                </p>
              </div>
            );
          }
          if (message.role === 'warning') {
            return (
              <div
                key={message.id}
                role="note"
                data-testid="guide-warning"
                data-warning-kind={message.kind}
                className="flex items-start gap-2 rounded-lg border border-amber-500/60 bg-amber-500/15 px-3 py-2 text-xs font-medium leading-snug text-amber-900 dark:text-amber-200"
              >
                <AlertTriangle
                  className="mt-px h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <p className="min-w-0">
                  {fillTemplate(t(WARNING_KEY), {
                    disclaimer: t('chat.disclaimer.text'),
                  })}
                </p>
              </div>
            );
          }
          const active = activeReply?.id === message.id ? activeReply : null;
          if (active?.stage === 'indicator') {
            return <TypingIndicator key={message.id} label={t(TYPING_KEY)} />;
          }
          const text = t(replyKey(message.intent, thTrial));
          return (
            <GuideBubble key={message.id} testId="guide-reply">
              <p
                data-testid="guide-reply-text"
                aria-hidden={active === null ? undefined : true}
              >
                {active === null
                  ? text
                  : splitGraphemes(text).slice(0, active.typed).join('')}
              </p>
              {active === null && message.intent === 'fallback' ? (
                <Link
                  href={registerHref}
                  prefetch={false}
                  onClick={() =>
                    trackPreviewEvent('SignupIntent', {
                      customData: { source: 'chat' },
                    })
                  }
                  className="mt-2 inline-flex min-h-8 items-center rounded-md bg-amber-500 px-3 py-1 text-xs font-semibold text-black transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {t(CTA_KEY)}
                </Link>
              ) : null}
            </GuideBubble>
          );
        })}
      </div>

      <div
        role="group"
        aria-label={t(CHIPS_LABEL_KEY)}
        inert={!welcomeDone}
        className={cn(
          'flex shrink-0 gap-1.5 overflow-x-auto px-3 py-1.5 [scrollbar-width:none] md:flex-wrap md:overflow-visible [&::-webkit-scrollbar]:hidden',
          !welcomeDone && 'invisible'
        )}
      >
        {GUIDE_CHIP_TOPICS.map((topic) => (
          <button
            key={topic}
            type="button"
            onClick={() => pressChip(topic)}
            className="h-8 shrink-0 whitespace-nowrap rounded-full border border-amber-500/30 bg-amber-500/10 px-3 text-xs font-medium text-foreground transition-colors hover:bg-amber-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t(chipKey(topic))}
          </button>
        ))}
      </div>

      <form
        className="flex shrink-0 items-end gap-2 border-t border-border p-2"
        onSubmit={(event) => {
          event.preventDefault();
          submitText();
        }}
      >
        <textarea
          value={input}
          rows={1}
          maxLength={MAX_QUESTION_LENGTH}
          aria-label={t(INPUT_LABEL_KEY)}
          placeholder={t(INPUT_PLACEHOLDER_KEY)}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            // Enter sends, Shift+Enter adds a line, and Enter that confirms an IME composition does neither
            if (
              event.key !== 'Enter' ||
              event.shiftKey ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229
            ) {
              return;
            }
            event.preventDefault();
            submitText();
          }}
          className="max-h-24 min-h-10 min-w-0 flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring md:text-sm"
        />
        <Button
          type="submit"
          size="icon"
          disabled={input.trim() === ''}
          aria-label={sendLabel}
          title={sendLabel}
          className="h-10 w-10 shrink-0 bg-amber-500 text-black hover:bg-amber-400 disabled:bg-muted disabled:text-muted-foreground"
        >
          <SendHorizontal
            className="h-4 w-4 rtl:-scale-x-100"
            aria-hidden="true"
          />
        </Button>
      </form>

      {/* The only live region: the finished welcome and each finished answer, once. */}
      <div role="status" aria-live="polite" className="sr-only">
        <span key={announcement.id}>{announcement.text}</span>
      </div>
    </section>
  );
}

function TypingIndicator({ label }: { label: string }): React.JSX.Element {
  return (
    <div
      data-testid="guide-typing"
      className="flex items-center gap-2 text-xs text-muted-foreground"
    >
      <span className="inline-flex gap-1" aria-hidden="true">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 motion-safe:animate-pulse" />
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 [animation-delay:150ms] motion-safe:animate-pulse" />
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 [animation-delay:300ms] motion-safe:animate-pulse" />
      </span>
      <span>{label}</span>
    </div>
  );
}

function GuideBubble({
  children,
  testId,
}: {
  children: React.ReactNode;
  testId?: string;
}): React.JSX.Element {
  return (
    <div className="flex items-start gap-2">
      <div
        className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
        aria-hidden="true"
      >
        <Bot className="h-3.5 w-3.5" />
      </div>
      <div
        {...(testId === undefined ? {} : { 'data-testid': testId })}
        className="min-w-0 max-w-[85%] rounded-2xl rounded-ss-sm bg-muted px-3 py-2 text-[13px] leading-relaxed text-foreground"
      >
        {children}
      </div>
    </div>
  );
}
