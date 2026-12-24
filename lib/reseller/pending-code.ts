/**
 * A redemption the visitor started on `/redeem` and has not finished, kept in
 * this browser only. The code never goes into a URL, a referrer or a log.
 *
 * It lives in localStorage, not sessionStorage: the verification e-mail of a
 * new account opens a new tab. `code` is '' when the visitor left to create an
 * account without a code link, so there is nothing to fill in yet.
 *
 * Client-safe: imports nothing.
 *
 * @module lib/reseller/pending-code
 */

export const PENDING_CODE_STORAGE_KEY = 'davintrade.reseller.pendingCode';

/** How long a waiting code is kept. */
export const PENDING_CODE_TTL_MS = 24 * 60 * 60 * 1000;

export interface PendingRedemption {
  code: string;
  savedAt: number;
  /** The visitor closed the reminder. `/redeem` still fills the code in. */
  dismissed: boolean;
}

/** The waiting entry, or null. A malformed or expired one is dropped. */
export function readPendingRedemption(): PendingRedemption | null {
  try {
    const raw = window.localStorage.getItem(PENDING_CODE_STORAGE_KEY);
    if (raw === null) return null;
    type Entry = {
      code?: unknown;
      savedAt?: unknown;
      dismissed?: unknown;
    } | null;
    let entry: Entry = null;
    try {
      entry = JSON.parse(raw) as Entry;
    } catch {
      // Not JSON: dropped below.
    }
    const savedAt = typeof entry?.savedAt === 'number' ? entry.savedAt : NaN;
    const age = Date.now() - savedAt;
    if (
      typeof entry?.code === 'string' &&
      age >= 0 &&
      age < PENDING_CODE_TTL_MS
    ) {
      return {
        code: entry.code,
        savedAt,
        dismissed: entry.dismissed === true,
      };
    }
    window.localStorage.removeItem(PENDING_CODE_STORAGE_KEY);
    return null;
  } catch {
    return null;
  }
}

function store(entry: {
  code: string;
  savedAt: number;
  dismissed?: boolean;
}): void {
  try {
    window.localStorage.setItem(
      PENDING_CODE_STORAGE_KEY,
      JSON.stringify(entry)
    );
  } catch {
    // Storage can be blocked: the visitor types the code again.
  }
}

export function clearPendingRedemption(): void {
  try {
    window.localStorage.removeItem(PENDING_CODE_STORAGE_KEY);
  } catch {
    // Storage can be blocked.
  }
}

/** Keeps a code from a link, with a fresh 24 hours. '' clears. */
export function savePendingCode(code: string): void {
  if (code) store({ code, savedAt: Date.now() });
  else clearPendingRedemption();
}

/**
 * The visitor is leaving `/redeem` to create an account. A waiting code keeps
 * its own time: this never extends it.
 */
export function noteRedemptionStarted(): void {
  const waiting = readPendingRedemption();
  if (waiting) store({ code: waiting.code, savedAt: waiting.savedAt });
  else store({ code: '', savedAt: Date.now() });
}

export function dismissPendingRedemption(): void {
  const waiting = readPendingRedemption();
  if (waiting) store({ ...waiting, dismissed: true });
}
