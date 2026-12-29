/**
 * A suspended (`BANNED` or `TERMINATED`) account: the code sign-in refuses it with, and the page it
 * is sent to. No server imports, so the sign-in forms can use it.
 *
 * Send someone to the page only after they proved the account is theirs: a right password, a
 * completed 2FA step, or an OAuth identity that is that account's. Never for a wrong password. The
 * address takes no query string: nothing about the person travels in it.
 */
export const ACCOUNT_BANNED_CODE = 'ACCOUNT_BANNED';

export const ACCOUNT_SUSPENDED_PATH = '/account-suspended';

/**
 * Where "Appeal this decision" goes when this browser holds no appeal ticket: signing in again is
 * the proof that gets one (lib/auth/appeal-ticket.ts).
 */
export const ACCOUNT_APPEAL_HREF = '/login';

/**
 * Where it goes while appeals cannot be taken here: a mail to support with a fixed subject and
 * nothing about the person.
 */
export const ACCOUNT_APPEAL_MAIL_HREF =
  'mailto:support@davintrade.app?subject=Account%20suspension%20appeal';

// ── The appeal (UB-4) ───────────────────────────────────────────────────────────────────────────

export const APPEAL_STATUS_PATH = '/api/account/ban/status';
export const APPEAL_SEND_PATH = '/api/account/ban/appeal';
/** operation-service measures these after removing control characters (order UB-4, UB4-7). */
export const APPEAL_MIN_LENGTH = 20;
export const APPEAL_MAX_LENGTH = 2000;

/** What a person may know about their own case: no rule, no evidence. */
export interface AppealStatus {
  ref: string;
  bannedAt: string;
  /** `kept`: the appeal was read and the suspension stays. `closed`: the account is terminated. */
  state: 'none' | 'under_review' | 'kept' | 'restored' | 'closed';
  appealAllowed: boolean;
  addendumAllowed: boolean;
  /** The account has two-factor: sending needs a current authenticator code. */
  codeRequired: boolean;
}

// ── A ban that happens while the app is in use ──────────────────────────────────────────────────
// `SuspendedAccountWatcher` asks SUSPENSION_STATUS_PATH and leaves for the page.

export const SUSPENSION_STATUS_PATH = '/api/auth/suspension-status';

/**
 * Left by the server when it refuses a suspended account's session and clears its cookie, so the
 * browser can still learn why. No user data; readable by the client, which deletes it on the next
 * sign-in. Forging it shows the public page and nothing else.
 */
export const SUSPENDED_NOTICE_COOKIE = 'dt-account-suspended';
export const SUSPENDED_NOTICE_MAX_AGE_SECONDS = 10 * 60;

/** sessionStorage: this tab has shown the page, so sign-in must not bounce back to it. */
export const SUSPENDED_SEEN_KEY = 'dt-suspended-seen';

const CHECK_EVENT = 'dt:check-suspension';

/** Something says the account may just have been suspended: the watcher asks at once. */
export function requestSuspensionCheck(): void {
  window.dispatchEvent(new Event(CHECK_EVENT));
}

export function onSuspensionCheckRequested(ask: () => void): () => void {
  window.addEventListener(CHECK_EVENT, ask);
  return () => window.removeEventListener(CHECK_EVENT, ask);
}
