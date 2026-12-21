'use client';

/**
 * Client engine for the PRO countdown (design doc §4.7 and §4.8).
 *
 * The meter ticks from absolute timestamps, so a slow tab never drifts, and it
 * follows the server's clock rather than the device's. It re-syncs against
 * `GET /api/usage/pro-countdown` about every 30 s, so a code redeemed in
 * another tab shows up as added time, and it stops every timer while the tab
 * is hidden.
 *
 * Display-only: nothing here may gate access (AD-14).
 *
 * @module components/usage/use-pro-countdown
 */
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { breakdown } from '@/lib/billing/pro-countdown/breakdown';
import {
  classifyEndChange,
  derivePhase,
} from '@/lib/billing/pro-countdown/phase';
import type {
  ActiveProCountdownSnapshot,
  CountdownBreakdown,
  ProCountdownPhase,
} from '@/lib/billing/pro-countdown/types';

export const PRO_COUNTDOWN_ENDPOINT = '/api/usage/pro-countdown';
export const RESYNC_INTERVAL_MS = 30_000;
export const RESYNC_MIN_GAP_MS = 5_000;
export const PAGE_SKEW_DEAD_BAND_MS = 30_000;
export const RESYNC_SKEW_DEAD_BAND_MS = 2_000;
export const CHIP_VISIBLE_MS = 12_000;
export const STALE_AFTER_MS = 600_000;
export const REFRESH_GUARD_MS = 30_000;
const LONGEST_BACKOFF_MS = 300_000;
export const BACKOFF_STEPS_MS: readonly number[] = [
  30_000,
  60_000,
  120_000,
  LONGEST_BACKOFF_MS,
];

/**
 * `serverNow + rtt/2 - clientNow`, or 0 when the gap is inside the dead-band
 * (a small gap is network noise, not a wrong clock).
 */
export function computeSkewMs(
  serverNowMs: number,
  clientNowMs: number,
  deadBandMs: number,
  rttMs = 0
): number {
  // Whole milliseconds, so a tick never lands a fraction short of its second
  // and re-arms itself at a zero delay.
  const skew = Math.round(serverNowMs + rttMs / 2 - clientNowMs);
  return Math.abs(skew) <= deadBandMs ? 0 : skew;
}

/** Milliseconds from `correctedNowMs` to the next whole second (1000 on an exact second). */
export function msUntilNextSecond(correctedNowMs: number): number {
  const whole = Math.floor(correctedNowMs);
  return 1000 - (((whole % 1000) + 1000) % 1000);
}

/** 30 s with ±10 % jitter; `random` is in [0, 1]. */
export function resyncDelayMs(random: number): number {
  return RESYNC_INTERVAL_MS * (0.9 + 0.2 * random);
}

/** Delay after the n-th consecutive failure (1-based); stays at the last step. */
export function backoffDelayMs(consecutiveFailures: number): number {
  const index = Math.min(
    Math.max(consecutiveFailures, 1),
    BACKOFF_STEPS_MS.length
  );
  return BACKOFF_STEPS_MS[index - 1] ?? LONGEST_BACKOFF_MS;
}

/** A usable `Retry-After` in ms, capped at the longest backoff step; else null. */
function retryAfterMs(header: string | null): number | null {
  if (header === null || !/^\d+(\.\d+)?$/.test(header.trim())) return null;
  const ms = Number(header) * 1000;
  return ms > 0 ? Math.min(ms, LONGEST_BACKOFF_MS) : null;
}

export interface AddedChip {
  id: number;
  amount: { unit: 'day' | 'hour'; value: number };
}

export interface ProCountdownView {
  snapshot: ActiveProCountdownSnapshot;
  nowMs: number;
  phase: ProCountdownPhase;
  breakdown: CountdownBreakdown;
  added: AddedChip | null;
  dateChanged: boolean;
  stale: boolean;
  /**
   * A push signal ("your PRO time may have changed"): re-reads the plan now,
   * never closer than 5 s to the previous call, with bursts coalesced. Stable
   * across renders; inert while hidden, while the last call failed, and after
   * unmount.
   */
  wake: () => void;
}

type Timer = ReturnType<typeof setTimeout> | undefined;

function isActiveAnswer(body: unknown): body is ActiveProCountdownSnapshot {
  if (body === null || typeof body !== 'object') return false;
  const b = body as Record<string, unknown>;
  return (
    b['state'] === 'ACTIVE' &&
    typeof b['serverNow'] === 'string' &&
    typeof b['endsAt'] === 'string' &&
    typeof b['expiringAt'] === 'string' &&
    typeof b['accessEndsAt'] === 'string' &&
    Number.isFinite(Date.parse(b['serverNow'])) &&
    Number.isFinite(Date.parse(b['endsAt']))
  );
}

export function useProCountdown(
  initial: ActiveProCountdownSnapshot
): ProCountdownView {
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  const [first] = useState(initial);
  const [snapshot, setSnapshot] = useState(initial);
  const [nowMs, setNowMs] = useState(() => Date.parse(initial.serverNow));
  const [added, setAdded] = useState<AddedChip | null>(null);
  const [dateChanged, setDateChanged] = useState(false);
  const [stale, setStale] = useState(false);
  const wakeRef = useRef<() => void>(() => undefined);
  const wake = useCallback((): void => {
    wakeRef.current();
  }, []);

  useEffect(() => {
    let disposed = false;
    // A signal arrived while a call was in flight: one follow-up when it ends.
    let wakePending = false;
    let hidden = document.visibilityState === 'hidden';
    let skew = computeSkewMs(
      Date.parse(first.serverNow),
      Date.now(),
      PAGE_SKEW_DEAD_BAND_MS
    );
    let currentEndsMs = Date.parse(first.endsAt);
    let failures = 0;
    let fetching = false;
    let lastFetchAt = Date.now();
    let lastRefreshAt = Number.NEGATIVE_INFINITY;
    let chipId = 0;
    let tickTimer: Timer;
    let resyncTimer: Timer;
    let staleTimer: Timer;
    let addedTimer: Timer;
    let changedTimer: Timer;
    let controller: AbortController | null = null;

    const corrected = (): number => Date.now() + skew;

    const tick = (): void => {
      setNowMs(corrected());
      tickTimer = setTimeout(tick, msUntilNextSecond(corrected()));
    };
    const startTicking = (): void => {
      clearTimeout(tickTimer);
      tick();
    };

    const startStaleTimer = (): void => {
      clearTimeout(staleTimer);
      staleTimer = setTimeout(() => setStale(true), STALE_AFTER_MS);
    };

    const scheduleResync = (delayMs: number): void => {
      clearTimeout(resyncTimer);
      if (disposed || hidden) return;
      resyncTimer = setTimeout(() => void resync(), delayMs);
    };

    const refreshPage = (): void => {
      const now = Date.now();
      if (now - lastRefreshAt < REFRESH_GUARD_MS) return;
      lastRefreshAt = now;
      routerRef.current.refresh();
    };

    const succeed = (): void => {
      failures = 0;
      setStale(false);
      startStaleTimer();
      scheduleResync(resyncDelayMs(Math.random()));
    };

    const fail = (delayMs: number | null): void => {
      failures += 1;
      scheduleResync(delayMs ?? backoffDelayMs(failures));
    };

    const showAdded = (chip: AddedChip): void => {
      clearTimeout(addedTimer);
      setAdded(chip);
      addedTimer = setTimeout(() => {
        setAdded((current) => (current?.id === chip.id ? null : current));
      }, CHIP_VISIBLE_MS);
    };

    const showDateChanged = (): void => {
      clearTimeout(changedTimer);
      setDateChanged(true);
      changedTimer = setTimeout(() => setDateChanged(false), CHIP_VISIBLE_MS);
    };

    const apply = (answer: ActiveProCountdownSnapshot, rttMs: number): void => {
      skew = computeSkewMs(
        Date.parse(answer.serverNow),
        Date.now(),
        RESYNC_SKEW_DEAD_BAND_MS,
        rttMs
      );
      const nextEndsMs = Date.parse(answer.endsAt);
      const change = classifyEndChange(currentEndsMs, nextEndsMs);
      currentEndsMs = nextEndsMs;
      setSnapshot(answer);
      setNowMs(corrected());
      if (change.kind === 'ADDED') {
        chipId += 1;
        showAdded({ id: chipId, amount: change.amount });
        // The top-up history under the meter is rendered by the server: ask
        // for the page again so the new row appears (same guard as NONE).
        refreshPage();
      } else if (change.kind === 'MOVED_BACK') {
        showDateChanged();
      }
    };

    async function resync(): Promise<void> {
      if (disposed || hidden || fetching) return;
      fetching = true;
      const sentAt = Date.now();
      lastFetchAt = sentAt;
      controller = new AbortController();
      try {
        const res = await fetch(PRO_COUNTDOWN_ENDPOINT, {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: controller.signal,
        });
        if (disposed) return;
        const rttMs = Date.now() - sentAt;
        if (res.status === 401) {
          refreshPage();
          fail(null);
        } else if (res.status === 429) {
          fail(retryAfterMs(res.headers.get('retry-after')));
        } else if (!res.ok) {
          fail(null);
        } else {
          const body: unknown = await res.json();
          if (disposed) return;
          if (isActiveAnswer(body)) {
            apply(body, rttMs);
            succeed();
          } else {
            // NONE (or anything unreadable): the plan is gone, so let the
            // server render the page without the meter.
            refreshPage();
            succeed();
          }
        }
      } catch {
        // Hiding the tab aborts the request on purpose: not a failure.
        if (!disposed && !hidden) fail(null);
      } finally {
        fetching = false;
        if (wakePending && !disposed) {
          wakePending = false;
          onSignal();
        }
      }
    }

    const gapAllowsResync = (): boolean =>
      Date.now() - lastFetchAt >= RESYNC_MIN_GAP_MS;

    // The push signal. Re-sync now when the 5 s gap allows, else once at the
    // end of the gap (a trailing call, never a dropped one); a burst makes one
    // call. The backoff and a Retry-After stay in charge after a failure.
    const onSignal = (): void => {
      if (disposed || hidden || failures > 0) return;
      if (fetching) {
        wakePending = true;
        return;
      }
      clearTimeout(resyncTimer);
      const wait = RESYNC_MIN_GAP_MS - (Date.now() - lastFetchAt);
      if (wait <= 0) {
        void resync();
      } else {
        resyncTimer = setTimeout(() => void resync(), wait);
      }
    };
    wakeRef.current = onSignal;

    const pause = (): void => {
      hidden = true;
      clearTimeout(tickTimer);
      clearTimeout(resyncTimer);
      clearTimeout(staleTimer);
      clearTimeout(addedTimer);
      clearTimeout(changedTimer);
      controller?.abort();
      setAdded(null);
      setDateChanged(false);
    };

    const resume = (): void => {
      hidden = false;
      startTicking();
      startStaleTimer();
      if (gapAllowsResync()) {
        void resync();
      } else {
        scheduleResync(resyncDelayMs(Math.random()));
      }
    };

    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') pause();
      else if (hidden) resume();
    };

    const onWake = (): void => {
      if (hidden || fetching || !gapAllowsResync()) return;
      clearTimeout(resyncTimer);
      void resync();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);

    if (!hidden) {
      startTicking();
      startStaleTimer();
      scheduleResync(resyncDelayMs(Math.random()));
    }

    return () => {
      disposed = true;
      wakeRef.current = () => undefined;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      clearTimeout(tickTimer);
      clearTimeout(resyncTimer);
      clearTimeout(staleTimer);
      clearTimeout(addedTimer);
      clearTimeout(changedTimer);
      controller?.abort();
    };
  }, [first]);

  const phase = useMemo(() => derivePhase(snapshot, nowMs), [snapshot, nowMs]);
  const parts = useMemo(
    () => breakdown(nowMs, Date.parse(snapshot.endsAt)),
    [nowMs, snapshot.endsAt]
  );

  return {
    snapshot,
    nowMs,
    phase,
    breakdown: parts,
    added,
    dateChanged,
    stale,
    wake,
  };
}
