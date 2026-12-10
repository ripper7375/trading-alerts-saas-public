'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  PreviewCountdown,
  PreviewToast,
} from '@/components/ads/preview-countdown';
import { PreviewEndModal } from '@/components/ads/preview-end-modal';
import { PreviewEntryModal } from '@/components/ads/preview-entry-modal';
import { PreviewQuotaView } from '@/components/ads/preview-quota-view';
import { AdsPreviewSignalContext } from '@/components/ads/preview-signal';
import { useAllowConsentBannerOnPreview } from '@/components/consent/preview-gate';
import {
  PREVIEW_PERSIST_INTERVAL_MS,
  PREVIEW_STORAGE_KEY,
  PREVIEW_USED_ENDPOINT,
  PreviewClock,
  isPreviewUsed,
  parsePreviewState,
  remainingSeconds as toRemainingSeconds,
  resolvePreviewBudgetMs,
  serializePreviewState,
  warningThresholdMs,
  type PreviewState,
} from '@/lib/ads/preview-clock';
import { useLocale } from '@/lib/context/locale-context';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';

/** How often the clock is read. The chip changes once a second; reading faster keeps it on the second. */
const TICK_MS = 250;

export type PreviewPhase =
  /** Before the browser has been asked (server render and hydration). */
  | 'loading'
  /** `localStorage` says this browser already used its preview. */
  | 'quota'
  /** The entry modal is open; the clock has not started. */
  | 'entry'
  /** The clock is running. */
  | 'running'
  /** 0:00: the end modal is open. */
  | 'ended';

function readStoredState(): PreviewState {
  try {
    return parsePreviewState(window.localStorage.getItem(PREVIEW_STORAGE_KEY));
  } catch {
    // Storage blocked: the preview still works for this page view; the server cookie (set at 0:00)
    // is then the only memory of a used preview.
    return parsePreviewState(null);
  }
}

function storeState(state: PreviewState): void {
  try {
    window.localStorage.setItem(
      PREVIEW_STORAGE_KEY,
      serializePreviewState(state)
    );
  } catch {
    /* storage unavailable or full: nothing to do */
  }
}

/** Marks the quota as used on the server (the `dt_tads_used` cookie). The answer is not needed. */
function reportPreviewUsed(): void {
  try {
    void fetch(PREVIEW_USED_ENDPOINT, {
      method: 'POST',
      keepalive: true,
      cache: 'no-store',
    }).catch(() => undefined);
  } catch {
    /* no fetch: the localStorage layer still holds the quota */
  }
}

interface PreviewLifecycle {
  phase: PreviewPhase;
  /** Whole seconds left on the chip. */
  remainingSeconds: number;
  /** The last minute has begun. */
  warning: boolean;
  /** The text for the polite live region (empty most of the time). */
  announcement: string;
  /** The visitor reloaded with time left: the entry modal was skipped (the welcome is not typed again). */
  resumed: boolean;
  start: () => void;
}

/**
 * The preview state machine (plan TA-P3, §5.2 to §5.4):
 * `loading` -> `entry` (or `quota`, or straight to `running` after a reload with time left)
 * -> `running` -> `ended`.
 *
 * Time is read from `PreviewClock` (visible time only) on a short interval; the state is written to
 * `localStorage` every 5 s, when the tab hides and on `pagehide`. At 0:00 the quota is stamped
 * (`endedAt`) and reported to the server before the end modal is shown.
 */
function usePreviewLifecycle(): PreviewLifecycle {
  const { t } = useLocale();
  const [phase, setPhase] = useState<PreviewPhase>('loading');
  const [remaining, setRemaining] = useState(toRemainingSeconds(300_000));
  const [warning, setWarning] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [resumed, setResumed] = useState(false);
  const clockRef = useRef<PreviewClock | null>(null);
  const phaseRef = useRef<PreviewPhase>('loading');
  const warnedRef = useRef(false);
  const tRef = useRef(t);
  tRef.current = t;

  const changePhase = useCallback((next: PreviewPhase): void => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const finish = useCallback((): void => {
    const clock = clockRef.current;
    if (!clock || phaseRef.current === 'ended') return;
    clock.markEnded();
    storeState(clock.snapshot());
    reportPreviewUsed();
    trackPreviewEvent('PreviewCompleted');
    setRemaining(0);
    setAnnouncement(tRef.current('terminalAds.countdown.announce_ended'));
    changePhase('ended');
  }, [changePhase]);

  // First look at the browser: which phase does this visitor start in?
  useEffect(() => {
    const state = readStoredState();
    if (isPreviewUsed(state)) {
      changePhase('quota');
      return;
    }
    const budgetMs = resolvePreviewBudgetMs(window.location.search);
    const clock = new PreviewClock(state, budgetMs);
    clockRef.current = clock;
    setRemaining(toRemainingSeconds(clock.remainingMs()));

    if (!clock.hasStarted) {
      changePhase('entry');
      return;
    }
    // A reload with time left continues the same countdown; with none left it ends at once.
    clock.start(document.visibilityState === 'visible');
    if (clock.isExpired()) {
      finish();
      return;
    }
    setResumed(true);
    changePhase('running');
  }, [changePhase, finish]);

  // The clock while it runs.
  useEffect(() => {
    if (phase !== 'running') return;
    const clock = clockRef.current;
    if (!clock) return;
    const threshold = warningThresholdMs(clock.budgetMs);

    const tick = (): void => {
      const left = clock.remainingMs();
      setRemaining(toRemainingSeconds(left));
      if (left <= 0) {
        finish();
        return;
      }
      if (left <= threshold && !warnedRef.current) {
        warnedRef.current = true;
        setWarning(true);
        setAnnouncement(tRef.current('terminalAds.toast.message'));
      }
    };
    const persist = (): void => storeState(clock.snapshot());
    const onVisibility = (): void => {
      const visible = document.visibilityState === 'visible';
      clock.setVisible(visible);
      if (!visible) persist();
    };

    storeState(clock.snapshot());
    tick();
    const tickTimer = window.setInterval(tick, TICK_MS);
    const persistTimer = window.setInterval(
      persist,
      PREVIEW_PERSIST_INTERVAL_MS
    );
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', persist);
    return () => {
      window.clearInterval(tickTimer);
      window.clearInterval(persistTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', persist);
    };
  }, [phase, finish]);

  const start = useCallback((): void => {
    const clock = clockRef.current;
    if (!clock || phaseRef.current !== 'entry') return;
    clock.start(document.visibilityState === 'visible');
    storeState(clock.snapshot());
    changePhase('running');
  }, [changePhase]);

  return {
    phase,
    remainingSeconds: remaining,
    warning,
    announcement,
    resumed,
    start,
  };
}

/**
 * Wraps the ad workspace with the 5-minute preview (plan TA-P3). It renders the workspace once the
 * browser has been asked, the entry modal over it before the clock starts, the countdown chip and the
 * one-minute toast while it runs, and the end modal at 0:00. A browser whose preview is already used
 * (per `localStorage`) gets the quota screen instead of the workspace.
 *
 * It also tells the guided chat (plan TA-P4) when to begin: `AdsPreviewSignalContext` says whether the
 * clock is running (the entry modal is closed), whether the visitor resumed after a reload, and
 * whether the server switched live AI on (`liveAi`, always false until P6).
 */
export function PreviewLifecycle({
  children,
  liveAi = false,
}: {
  children: React.ReactNode;
  liveAi?: boolean;
}): React.JSX.Element {
  const { phase, remainingSeconds, warning, announcement, resumed, start } =
    usePreviewLifecycle();
  const signal = useMemo(
    () => ({ running: phase === 'running', resumed, liveAi }),
    [phase, resumed, liveAi]
  );
  // the consent banner waits until the entry modal is closed (TA-T2); the quota screen says so itself
  useAllowConsentBannerOnPreview(phase === 'running');

  if (phase === 'quota') return <PreviewQuotaView />;

  return (
    <>
      {phase === 'loading' ? (
        <div
          data-testid="preview-loading"
          aria-hidden="true"
          className="h-svh w-full bg-background"
        />
      ) : (
        <AdsPreviewSignalContext.Provider value={signal}>
          {children}
        </AdsPreviewSignalContext.Provider>
      )}
      {phase === 'entry' ? <PreviewEntryModal onStart={start} /> : null}
      {phase === 'running' ? (
        <>
          <PreviewCountdown
            remainingSeconds={remainingSeconds}
            warning={warning}
          />
          {warning ? <PreviewToast /> : null}
        </>
      ) : null}
      {phase === 'ended' ? <PreviewEndModal /> : null}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </>
  );
}
