/**
 * The sign-up guard (design §12.4), run by both sign-up paths: e-mail sign-up in operation-service
 * and the first social sign-in in the web app. Each gives it a store over its own database.
 *
 * Its rules:
 * - With `user_ban.signup_guard` off (the default) it reads the settings and nothing else.
 * - `shadow` records what `enforce` would have refused, and lets the person through.
 * - A refusal needs `enforce`, a score at the block threshold, no live allowance for the e-mail,
 *   the kill switch not set and the event stored (the reference the person is given must exist).
 * - An allowance (made by an admin) is matched on the e-mail only. The sign-up it lets through is
 *   still recorded, as allowed.
 * - It never throws, and any failure lets the sign-up go on: a guard that failed closed would stop
 *   every new customer during an outage.
 */

// TypeScript 6 includes no @types package on its own: this subpath needs Node's types.
/// <reference types="node" />

import { randomInt } from 'node:crypto';

import { resolveUbConfig } from '../user-ban/config';
import { SIGNUP_BLOCK_REFERENCE_PREFIX } from '../user-ban/errors';
import {
  canonicalEmail,
  identityValue,
  socialSubject,
  type IdentityValueKind,
} from '../user-ban/identity';
import {
  scoreSignup,
  type SignupEntry,
  type SignupGuardMode,
  type SignupWeights,
} from '../user-ban/signup';

import { parseClientIp } from './client-ip';
import { readDeviceIdCookie, readDigestCookieValue } from './identity-cookies';
import type { UbKeyring } from './keyring';

export type SignupProvider = 'credentials' | 'google' | 'twitter' | 'linkedin';

export interface SignupAttempt {
  readonly provider: SignupProvider;
  readonly email: string | null;
  /** The provider's own id for the person, for a social sign-up. */
  readonly providerAccountId?: string | null;
  /** The raw `dt_did` and `dt_fp` values: they are verified here. */
  readonly deviceCookie?: string | null;
  readonly digestCookie?: string | null;
  readonly osFamily?: string | null;
  readonly browser?: string | null;
  /** Only an address the platform vouches for. */
  readonly ip?: string | null;
}

/** A row of `signup_block_events`: hashes and scores, never an identifier. */
export interface SignupBlockRecord {
  readonly ref: string;
  readonly decision: 'BLOCK' | 'REVIEW';
  readonly score: number;
  readonly caseIds: string[];
  readonly provider: SignupProvider;
  readonly emailHash: string | null;
  readonly didHash: string | null;
  readonly ipHash: string | null;
  readonly kid: string;
  /** Set when an admin's allowance let it through; otherwise the database's default applies. */
  readonly status?: 'ALLOWED';
}

export interface SignupGuardStore {
  /** The stored `SystemConfig` values of these keys; a key with no row is left out. */
  configValues(keys: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** Block-list rows with one of these hashes, neither revoked nor expired. */
  liveRows(valueHashes: readonly string[]): Promise<readonly SignupEntry[]>;
  /** Whether an allowance for one of these e-mail hashes has not ended. */
  hasAllowance(emailHashes: readonly string[], now: Date): Promise<boolean>;
  recordEvent(record: SignupBlockRecord): Promise<void>;
  /** True while the kill switch is set, or when it cannot be read. */
  refusalsStopped(): Promise<boolean>;
}

export type SignupVerdict =
  | { readonly refused: true; readonly ref: string }
  /** `eventRef` is set when the sign-up goes on but was recorded. */
  | { readonly refused: false; readonly eventRef?: string };

const MODE_KEY = 'user_ban.signup_guard';
const BLOCK_KEY = 'user_ban.signup.block_score';
const REVIEW_KEY = 'user_ban.signup.review_score';
const WEIGHTS_KEY = 'user_ban.signup.weights';

/** Crockford base32: no I, L, O or U, so a reference read aloud stays unambiguous. */
const REF_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** OS and browser family names are short words; anything else is left out. */
const FAMILY_PATTERN = /^[a-z]{1,16}$/;

function newSignupRef(): string {
  let ref = SIGNUP_BLOCK_REFERENCE_PREFIX;
  for (let i = 0; i < 6; i += 1) {
    ref += REF_ALPHABET[randomInt(REF_ALPHABET.length)];
  }
  return ref;
}

interface Hashes {
  /** One hash per known key, the active one first; empty when there is no value. */
  readonly all: string[];
  readonly active: string | null;
}

function hashesOf(
  keyring: UbKeyring,
  kind: IdentityValueKind,
  value: string | null
): Hashes {
  if (!value) return { all: [], active: null };
  const all = keyring
    .hmacCandidates(identityValue(kind, value))
    .map((candidate) => candidate.hash);
  return { all, active: all[0] ?? null };
}

function familyOf(value: string | null | undefined): string | null {
  return value && FAMILY_PATTERN.test(value) ? value : null;
}

async function decide(
  store: SignupGuardStore,
  loadKeyring: () => UbKeyring,
  attempt: SignupAttempt,
  now: Date
): Promise<SignupVerdict> {
  const stored = await store.configValues([
    MODE_KEY,
    BLOCK_KEY,
    REVIEW_KEY,
    WEIGHTS_KEY,
  ]);
  const setting = (key: string): unknown =>
    resolveUbConfig(key, stored.get(key)).value;
  const mode = setting(MODE_KEY) as SignupGuardMode;
  if (mode === 'off') return { refused: false };

  const keyring = loadKeyring();
  const ip = attempt.ip ? (parseClientIp(attempt.ip)?.ip ?? null) : null;
  const email = hashesOf(
    keyring,
    'email',
    attempt.email ? canonicalEmail(attempt.email) : null
  );
  const did = hashesOf(
    keyring,
    'did',
    readDeviceIdCookie(keyring, attempt.deviceCookie)
  );
  const fp = hashesOf(
    keyring,
    'fp',
    readDigestCookieValue(keyring, attempt.digestCookie)
  );
  const address = hashesOf(keyring, 'ip', ip);
  const social = hashesOf(
    keyring,
    'social',
    attempt.provider !== 'credentials' && attempt.providerAccountId
      ? socialSubject(attempt.provider, attempt.providerAccountId)
      : null
  );

  const signals = {
    deviceIdHashes: did.all,
    fingerprintHashes: fp.all,
    emailHashes: email.all,
    oauthHashes: social.all,
    ipHashes: address.all,
    osFamily: familyOf(attempt.osFamily),
    browser: familyOf(attempt.browser),
  };
  const hashes = [
    ...did.all,
    ...fp.all,
    ...email.all,
    ...social.all,
    ...address.all,
  ];
  if (hashes.length === 0) return { refused: false };

  const { decision, score, caseIds } = scoreSignup(
    signals,
    await store.liveRows(hashes),
    {
      weights: setting(WEIGHTS_KEY) as SignupWeights,
      blockScore: setting(BLOCK_KEY) as number,
      reviewScore: setting(REVIEW_KEY) as number,
      now,
    }
  );
  if (decision === 'ALLOW') return { refused: false };

  // Only a refusal can be lifted, so nothing else is asked about.
  const allowed =
    decision === 'BLOCK' &&
    email.all.length > 0 &&
    (await store.hasAllowance(email.all, now));

  const ref = newSignupRef();
  await store.recordEvent({
    ref,
    decision,
    score,
    caseIds,
    provider: attempt.provider,
    emailHash: email.active,
    didHash: did.active,
    ipHash: address.active,
    kid: keyring.activeKid,
    ...(allowed && { status: 'ALLOWED' as const }),
  });

  if (
    mode === 'enforce' &&
    decision === 'BLOCK' &&
    !allowed &&
    !(await store.refusalsStopped())
  ) {
    return { refused: true, ref };
  }
  return { refused: false, eventRef: ref };
}

export async function checkSignup(
  store: SignupGuardStore,
  loadKeyring: () => UbKeyring,
  attempt: SignupAttempt,
  onError: (error: unknown) => void,
  now = new Date()
): Promise<SignupVerdict> {
  try {
    return await decide(store, loadKeyring, attempt, now);
  } catch (error) {
    onError(error);
    return { refused: false };
  }
}
