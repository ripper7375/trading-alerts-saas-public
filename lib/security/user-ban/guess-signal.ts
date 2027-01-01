/**
 * Tells detection that a signed-in account was refused a secret or a code (rules UB-AUTH-001 and
 * UB-CODE-001, order UB-6c1). Called once the answer is decided; the publish runs after the
 * response. Only headers are read: what was typed is never looked at. Nothing here throws, and
 * nothing changes what the request is answered.
 *
 * Only a report that can be charged to the account is sent (attribution gate, design v1.2 §8.2).
 *
 * @module lib/security/user-ban/guess-signal
 */

import 'server-only';

import { after } from 'next/server';

import { validateOrigin } from '@/lib/csrf';

import { isNotAnAdministrator } from './account-role';
import { emitSignal } from './emitter';
import { routeTemplateOf } from './payload-fields';
import {
  cookieOf,
  fetchSiteOf,
  isPrefetch,
  requestIdOf,
  signalNetAndDevice,
} from './signal-request';

/** Who was refused, and the request that carried the guess. */
export interface GuessContext {
  user: { id: string; role?: string | null };
  request: Request;
}

export interface GuessReport extends GuessContext {
  /** The status the request is answered with. */
  status: number;
}

type GuessRule = 'UB-AUTH-001' | 'UB-CODE-001';

/** The redemption answers that are reported. */
const REDEEM_GUESSES: ReadonlySet<string> = new Set([
  'CODE_INVALID',
  'CODE_NOT_ACTIVATED',
  'CODE_UNAVAILABLE',
  'CODE_ALREADY_REDEEMED',
  'CODE_CLAIMED_BY_ANOTHER',
  'RATE_LIMITED',
]);

/** The refusals of operation-service that are reported: status, then words. */
const FORWARDED_SECRET_REFUSALS: ReadonlyArray<readonly [number, string]> = [
  [401, 'Current password is incorrect'],
  [401, 'Incorrect password'],
  [400, 'Invalid verification code'],
  [400, 'Invalid verification code. Please try again.'],
  [429, 'Too many failed attempts. Please try again later.'],
];

export function isRedeemGuess(code: string): boolean {
  return REDEEM_GUESSES.has(code);
}

const failed = (error: unknown): void => {
  // The kind only: a message can quote what it was given.
  console.warn(
    '[security] a signal was not made:',
    error instanceof Error ? error.name : 'unknown'
  );
};

async function publish(ruleId: GuessRule, report: GuessReport): Promise<void> {
  const { request, status, user } = report;
  const { headers, method, url } = request;
  const site = headers.get('sec-fetch-site');
  // Every guarded route changes state, so the same origin test as a write applies.
  if (
    isPrefetch(headers) ||
    (site !== null && site !== 'same-origin') ||
    !(await validateOrigin(request)) ||
    !(await isNotAnAdministrator(user.id))
  ) {
    return;
  }

  const fetchSite = fetchSiteOf(headers);
  const requestId = requestIdOf(headers);
  await emitSignal({
    ruleId,
    actorId: user.id,
    attributable: true,
    ctx: {
      method,
      route: routeTemplateOf(new URL(url).pathname),
      status,
      ...(requestId && { requestId }),
      ...(fetchSite && { fetchSite }),
    },
    ...signalNetAndDevice(headers, (name) => cookieOf(headers, name)),
  });
}

function report(ruleId: GuessRule, guess: GuessReport): void {
  // An administrator is never scored, and a "view as" session is an administrator's.
  if (guess.user.role === 'ADMIN') return;
  try {
    after(() => publish(ruleId, guess).catch(failed));
  } catch (error) {
    failed(error);
  }
}

/** A wrong or limit-refused password or one-time code. */
export function reportSecretGuess(guess: GuessReport): void {
  report('UB-AUTH-001', guess);
}

/** A code that was not good, or a refused redemption. */
export function reportCodeGuess(guess: GuessReport): void {
  report('UB-CODE-001', guess);
}

/** The status and body of a refusal another service answered, whatever it threw. */
function refusalOf(error: unknown): {
  status?: number;
  body?: { message?: unknown; code?: unknown };
} {
  return typeof error === 'object' && error !== null ? error : {};
}

/** For a secret operation-service checked: reports what it refused as a guess, nothing else. */
export function reportForwardedSecretGuess(
  context: GuessContext,
  error: unknown
): void {
  const { status, body } = refusalOf(error);
  const guessed = FORWARDED_SECRET_REFUSALS.some(
    ([refusedStatus, words]) =>
      status === refusedStatus && body?.message === words
  );
  if (guessed) reportSecretGuess({ ...context, status: status as number });
}

/** For a checkout money-service answered: reports the refusal of a code, nothing else. */
export function reportForwardedCodeGuess(
  context: GuessContext,
  error: unknown
): void {
  const { status, body } = refusalOf(error);
  if (status === 400 && body?.code === 'INVALID_AFFILIATE_CODE') {
    reportCodeGuess({ ...context, status });
  }
}
