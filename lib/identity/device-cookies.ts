/**
 * The two cookies of the sign-up and sign-in record: `dt_did`, a signed random id that stays with
 * the browser, and `dt_fp`, the signed browser digest, which lives long enough to cross a social
 * sign-in redirect.
 *
 * Both are signed with the cookie key of the ring. Their ids have different shapes (22 characters
 * against 64 hex), so one is never accepted as the other. Every value read here is untrusted.
 *
 * @module lib/identity/device-cookies
 */

import 'server-only';

import { randomBytes } from 'crypto';

import {
  parseKeyring,
  type UbKeyring,
} from '@trading-alerts/types/user-ban-server';

import { sessionCookieDomain } from '@/lib/auth/cookie-domain';
import { readDeviceTraits } from '@/lib/sample-code/device-traits';

export const DEVICE_COOKIE_NAME = 'dt_did';
export const DIGEST_COOKIE_NAME = 'dt_fp';
export const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;
export const DIGEST_COOKIE_MAX_AGE = 30 * 60;

/** What `newDeviceId` makes: 16 random bytes as base64url. */
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

export function newDeviceId(): string {
  return randomBytes(16).toString('base64url');
}

/** Null when the key ring is missing or wrong: nothing is then set or recorded. */
export function identityKeyring(): UbKeyring | null {
  try {
    return parseKeyring(process.env);
  } catch (error) {
    // The key ring's messages are fixed text: they hold no part of a key.
    console.warn(
      '[identity] no usable key ring:',
      error instanceof Error ? error.message : 'unknown'
    );
    return null;
  }
}

/** The id a `dt_did` value carries, or null unless this server signed it. */
export function readDeviceId(
  keyring: UbKeyring,
  value: string | undefined
): string | null {
  const checked = keyring.verifyCookieValue(value);
  return checked.ok && DEVICE_ID_PATTERN.test(checked.id) ? checked.id : null;
}

/** The digest a `dt_fp` value carries, or null unless this server signed it. */
export function readDigestCookie(
  keyring: UbKeyring,
  value: string | undefined
): string | null {
  const checked = keyring.verifyCookieValue(value);
  return checked.ok ? readDeviceTraits(checked.id) : null;
}

export function identityCookieOptions(maxAge: number): {
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax';
  path: '/';
  domain: string | undefined;
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    domain: sessionCookieDomain(),
    maxAge,
  };
}
