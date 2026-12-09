/**
 * The `/terminal-ads` preview clock (plan TA-P3, §5.3 and §5.3.2).
 *
 * A visitor gets one 5-minute preview per browser. The 5 minutes are counted in VISIBLE time only
 * (`document.visibilityState === 'visible'`), so switching to another app or locking the phone does
 * not use the preview up. The state lives in `localStorage` (`dt_tads_preview_v1`) and holds no
 * identifier; a server cookie (`dt_tads_used`) backs the "used up" state (see `middleware.ts`).
 *
 * Everything here is pure (the clock takes its `now` function), so it is unit-tested without a
 * browser. It imports nothing, so `middleware.ts` and a route handler can share the constants.
 */

/** The preview budget: 5 minutes of visible time. */
export const PREVIEW_BUDGET_MS = 300_000;

/** The state is written this often while the preview runs (and on `pagehide`). */
export const PREVIEW_PERSIST_INTERVAL_MS = 5_000;

/** The countdown's "last minute" starts here (shortened with the budget, see `warningThresholdMs`). */
export const PREVIEW_WARNING_MS = 60_000;

/** The end modal counts this many seconds before it sends the visitor to sign in. */
export const PREVIEW_REDIRECT_SECONDS = 45;

/** `localStorage` key: `{ startedAt, visibleMs, endedAt }`. */
export const PREVIEW_STORAGE_KEY = 'dt_tads_preview_v1';

/** The "preview used" cookie: set by `POST /api/ads/preview/used`, read by `middleware.ts`. */
export const USED_COOKIE_NAME = 'dt_tads_used';
export const USED_COOKIE_VALUE = '1';
/** 365 days (decision D16). */
export const USED_COOKIE_MAX_AGE_SECONDS = 31_536_000;

export const PREVIEW_USED_ENDPOINT = '/api/ads/preview/used';
/** The quota page; `middleware.ts` rewrites `/terminal-ads` to it for a visitor whose preview is used. */
export const PREVIEW_USED_PATH = '/terminal-ads/preview-used';

/** Where the end modal and the quota page send the visitor (the country prefix is added by the caller). */
export const PREVIEW_LOGIN_PATH =
  '/login?from=terminal-ads&callbackUrl=%2Fterminal';
export const PREVIEW_REGISTER_PATH = '/register?callbackUrl=%2Fterminal';

export interface PreviewState {
  /** Epoch ms of the first start, or null while the visitor has not begun. */
  startedAt: number | null;
  /** Visible milliseconds spent so far. */
  visibleMs: number;
  /** Epoch ms of 0:00, or null while the preview has not ended. */
  endedAt: number | null;
}

export const EMPTY_PREVIEW_STATE: PreviewState = {
  startedAt: null,
  visibleMs: 0,
  endedAt: null,
};

function finiteNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

/**
 * Reads the stored value. Anything that is not the expected object (missing, corrupt, hand-edited to
 * the wrong types) is an empty state: the preview then simply has not started.
 */
export function parsePreviewState(
  raw: string | null | undefined
): PreviewState {
  if (!raw) return { ...EMPTY_PREVIEW_STATE };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return { ...EMPTY_PREVIEW_STATE };
    }
    const record = parsed as Record<string, unknown>;
    return {
      startedAt: finiteNumberOrNull(record['startedAt']),
      visibleMs: finiteNumberOrNull(record['visibleMs']) ?? 0,
      endedAt: finiteNumberOrNull(record['endedAt']),
    };
  } catch {
    return { ...EMPTY_PREVIEW_STATE };
  }
}

export function serializePreviewState(state: PreviewState): string {
  return JSON.stringify({
    startedAt: state.startedAt,
    visibleMs: Math.round(state.visibleMs),
    endedAt: state.endedAt,
  });
}

/** Whether the visitor has already used the preview (the `localStorage` fallback of the quota). */
export function isPreviewUsed(state: PreviewState): boolean {
  return state.endedAt !== null;
}

/**
 * The preview budget for this page load. `?previewSeconds=<n>` shortens it (1 to 300 whole
 * seconds) so a browser check need not wait 5 minutes, and works ONLY outside production: with
 * `NODE_ENV === 'production'` the parameter is ignored whatever it says.
 */
export function resolvePreviewBudgetMs(
  search: string,
  nodeEnv: string | undefined = process.env.NODE_ENV
): number {
  if (nodeEnv === 'production') return PREVIEW_BUDGET_MS;
  const raw = new URLSearchParams(search).get('previewSeconds');
  if (raw === null || !/^\d+$/.test(raw.trim())) return PREVIEW_BUDGET_MS;
  const seconds = Number(raw.trim());
  if (!Number.isSafeInteger(seconds) || seconds < 1) return PREVIEW_BUDGET_MS;
  return Math.min(seconds, PREVIEW_BUDGET_MS / 1000) * 1000;
}

/**
 * When the "last minute" begins, in milliseconds left. The full preview warns at 1:00; a shortened
 * test budget warns at half of it, so the amber state and the toast can be seen before 0:00.
 */
export function warningThresholdMs(budgetMs: number): number {
  return Math.min(PREVIEW_WARNING_MS, Math.floor(budgetMs / 2));
}

/** Whole seconds to show for a remaining time: rounded UP, so `0:00` appears only at the very end. */
export function remainingSeconds(remainingMs: number): number {
  return Math.max(0, Math.ceil(remainingMs / 1000));
}

export function splitMinutesSeconds(totalSeconds: number): {
  minutes: number;
  seconds: number;
} {
  const safe = Math.max(0, Math.floor(totalSeconds));
  return { minutes: Math.floor(safe / 60), seconds: safe % 60 };
}

/**
 * The visible-time clock. It counts only between `setVisible(true)` and `setVisible(false)` while the
 * preview is running, and takes its time from an injected `now`, so the tests drive it directly.
 */
export class PreviewClock {
  private visibleMs: number;
  private startedAt: number | null;
  private endedAt: number | null;
  /** Start of the segment being counted, or null while hidden, not started or ended. */
  private segmentStart: number | null = null;

  constructor(
    initial: PreviewState,
    readonly budgetMs: number,
    private readonly now: () => number = Date.now
  ) {
    this.visibleMs = initial.visibleMs;
    this.startedAt = initial.startedAt;
    this.endedAt = initial.endedAt;
  }

  get hasStarted(): boolean {
    return this.startedAt !== null;
  }

  get hasEnded(): boolean {
    return this.endedAt !== null;
  }

  /** Begins (or, after a reload, resumes) the preview. Does nothing once it has ended. */
  start(visible: boolean): void {
    if (this.endedAt !== null) return;
    if (this.startedAt === null) this.startedAt = this.now();
    this.segmentStart = visible ? this.now() : null;
  }

  /** Called when the tab shows or hides: the time up to now is kept, the counting is switched. */
  setVisible(visible: boolean): void {
    if (this.startedAt === null || this.endedAt !== null) return;
    if (visible) {
      if (this.segmentStart === null) this.segmentStart = this.now();
      return;
    }
    this.flushSegment();
  }

  private flushSegment(): void {
    if (this.segmentStart === null) return;
    this.visibleMs += Math.max(0, this.now() - this.segmentStart);
    this.segmentStart = null;
  }

  elapsedMs(): number {
    const live =
      this.segmentStart === null
        ? 0
        : Math.max(0, this.now() - this.segmentStart);
    return this.visibleMs + live;
  }

  remainingMs(): number {
    return Math.max(0, this.budgetMs - this.elapsedMs());
  }

  isExpired(): boolean {
    return this.startedAt !== null && this.remainingMs() <= 0;
  }

  /** The preview reached 0:00: stamps `endedAt` once and stops counting. */
  markEnded(): void {
    if (this.endedAt !== null) return;
    this.flushSegment();
    this.endedAt = this.now();
  }

  /** The state to store (includes the segment being counted, which is left running). */
  snapshot(): PreviewState {
    return {
      startedAt: this.startedAt,
      visibleMs: this.elapsedMs(),
      endedAt: this.endedAt,
    };
  }
}
