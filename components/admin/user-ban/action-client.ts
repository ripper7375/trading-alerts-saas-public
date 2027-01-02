/**
 * How the console's dialogs talk to the action routes, and the words for a refusal. A refusal is
 * read from `code`, never from the status alone: a step-up 401 is not a sign-out. No write is ever
 * retried: with no clear answer the outcome is unknown, and the admin looks before acting again.
 */

import {
  USER_BAN_STEP_UP_HEADER,
  type BanActionAnswer,
} from '@/lib/admin/user-ban/types';

export const UNKNOWN_OUTCOME =
  'The service did not answer, so it is not known whether the change was made. Check before you try again.';

const MESSAGES: Record<string, string> = {
  UNAUTHORIZED: 'Your session has ended. Sign in again.',
  ADMIN_REQUIRED: 'This needs an administrator account.',
  ADMIN_2FA_REQUIRED: 'Turn on two-factor authentication to do this.',
  ADMIN_MFA_REQUIRED: 'Sign in again with your authenticator code to do this.',
  ADMIN_ERROR: 'Your administrator status could not be checked.',
  STEP_UP_REQUIRED:
    'The identity check expired or was already used. Enter a new authenticator code.',
  STEP_UP_UNAVAILABLE:
    'The identity check is temporarily unavailable. Nothing was changed.',
  STEP_UP_RATE_LIMITED: 'Too many attempts. Try again later.',
  INVALID_CODE:
    'That code is wrong or was already used. Wait for the next code.',
  CASE_VERSION_CONFLICT:
    'This case has changed since it was loaded. Check it again before you act.',
  CASE_NOT_OPEN: 'This case is already closed.',
  CASE_NOT_FOUND: 'No such case.',
  USER_NOT_FOUND: 'No such user.',
  ACCOUNT_TERMINATED:
    'A terminated account is restored by undoing the termination.',
  NOT_BANNED: 'This account is not banned, so nothing was changed.',
  NO_WAITING_APPEAL: 'No appeal is waiting on this case.',
  NOT_TERMINATED: 'This case is not terminated.',
  UNDO_WINDOW_CLOSED: 'The time to undo this termination has passed.',
  TARGET_IS_ADMIN: 'An administrator account cannot be banned or terminated.',
  TARGET_ALLOWLISTED: 'This account is on the allow-list.',
  CONFIRMATION_MISMATCH: 'The typed text does not match.',
  ADMIN_NOT_ALLOWED: 'You are not one of the administrators who may terminate.',
  SECOND_ADMIN_REQUIRED: 'Another administrator must approve this termination.',
  ADMIN_LIST_WITHOUT_SELF: 'The list of administrators must include you.',
  ADMIN_LIST_NOT_ADMIN:
    'Only active administrator accounts can be on the list. Nothing was saved.',
  ALLOWLIST_EXPIRY:
    'Each allow-list entry must end in the future and within 30 days.',
  SETTINGS_STALE:
    'The settings have changed since they were loaded. Check them again before you save.',
  KILL_SWITCH_UNAVAILABLE: 'Redis is not answering. Nothing was changed.',
  NO_RECURRING_BILLING:
    'This account has no subscription that renews in Stripe.',
  BILLING_PAUSED_ELSEWHERE:
    'This subscription was paused outside the ban system. Change it in the Stripe Dashboard.',
  BILLING_BUSY: 'Billing of this case is being changed. Try again in a moment.',
  BILLING_UNAVAILABLE:
    'Stripe did not answer. Nothing was recorded on the case; check the subscription before you try again.',
  SIGNUP_NOT_FOUND: 'No such sign-up.',
  SIGNUP_NOT_OPEN: 'This sign-up is closed.',
  SIGNUP_NOT_BLOCKED:
    'This sign-up went through, so there is nothing to allow.',
  SIGNUP_HAS_NO_EMAIL: 'This sign-up has no e-mail address to allow.',
  BLOCK_ENTRY_NOT_FOUND: 'No such entry.',
  NOTHING_TO_REVIEW: 'There are no signals left to review on this account.',
  REVIEW_UNAVAILABLE: 'Redis is not answering. Nothing was recorded.',
};

export type BanReply =
  | { ok: true; body: BanActionAnswer & { stepUpToken?: string } }
  | { ok: false; status: number; code?: string; message: string };

export async function postBan(
  url: string,
  body: object,
  headers: Record<string, string> = {},
  method: 'POST' | 'PUT' = 'POST'
): Promise<BanReply> {
  try {
    const response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    const data = (await response
      .json()
      .catch(() => ({}))) as BanActionAnswer & {
      code?: string;
      error?: string;
    };
    if (response.ok) return { ok: true, body: data };

    const { status } = response;
    const known = data.code ? MESSAGES[data.code] : undefined;
    return {
      ok: false,
      status,
      code: data.code,
      message:
        known ??
        (status >= 500 ? UNKNOWN_OUTCOME : (data.error ?? 'Request refused')),
    };
  } catch {
    return { ok: false, status: 0, message: UNKNOWN_OUTCOME };
  }
}

/** Trades a current authenticator code for a one-use proof, and gives the header to send it in. */
export async function requestBanStepUp(
  code: string
): Promise<
  { headers: Record<string, string> } | { headers?: never; message: string }
> {
  const reply = await postBan('/api/admin/user-ban/step-up', { code });
  if (reply.ok && reply.body.stepUpToken) {
    return { headers: { [USER_BAN_STEP_UP_HEADER]: reply.body.stepUpToken } };
  }
  // Nothing was changed by a failed check, whatever went wrong.
  return {
    message:
      !reply.ok && reply.message !== UNKNOWN_OUTCOME
        ? reply.message
        : 'The identity check could not be completed. Nothing was changed.',
  };
}

/** What the page says after an action. */
export interface ActionNotice {
  tone: 'ok' | 'warning' | 'error';
  text: string;
}

export const NOTICE_TONES: Record<ActionNotice['tone'], string> = {
  ok: 'border-green-500/50 bg-green-500/10',
  warning: 'border-amber-500/50 bg-amber-500/10',
  error: 'border-red-500/50 bg-red-500/10',
};

const OUTCOMES: Record<string, string> = {
  unbanned: 'Unbanned. Sign-in may take up to 30 seconds.',
  kept: 'The appeal is answered. The account stays banned.',
  already_kept: 'This appeal was already answered.',
  already_active: 'This account was already unbanned.',
  terminated: 'Terminated. It can be undone until the time shown under Case.',
  already_terminated: 'This account was already terminated.',
  requested: 'Termination requested. Another administrator must approve it.',
  restored_to_banned: 'Termination undone. The account is banned again.',
  cancelled: 'The termination request was cancelled.',
  paused: 'Billing paused. Nothing is charged; invoices are kept as drafts.',
  already_paused: 'Billing was already paused.',
  resumed: 'Billing resumed.',
  already_running: 'Billing was not paused.',
  allowed:
    'Allowed. The person can sign up with the same e-mail address for 7 days.',
  already_allowed: 'This sign-up was already allowed.',
  removed: 'Entry removed. It no longer blocks sign-ups.',
  already_removed: 'This entry was already removed.',
  reviewed: 'Review saved.',
  already_reviewed: 'These signals were already reviewed.',
};

/** What an action on the account could not finish in Stripe. */
const BILLING_LEFT: Partial<Record<string, string>> = {
  pending:
    'The subscription is not yet changed in Stripe; the service retries every 5 minutes.',
  by_hand: 'The subscription must be changed by hand in the Stripe Dashboard.',
};

export function noticeFor(
  body: BanActionAnswer,
  fallback: string
): ActionNotice {
  const text = (body.outcome && OUTCOMES[body.outcome]) || fallback;
  const warnings: string[] = [];
  if (body.gate === 'failed') {
    warnings.push(
      'The change is saved, but the live gate was not updated. Use Re-sync.'
    );
  }
  const left = body.billing && BILLING_LEFT[body.billing];
  if (left) warnings.push(left);
  if (!warnings.length) return { tone: 'ok', text };
  return { tone: 'warning', text: [text, ...warnings].join(' ') };
}
