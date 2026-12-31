/**
 * Reading the two signed identity cookies: `dt_did` (a random id that stays with the browser) and
 * `dt_fp` (the browser digest). Their ids have different shapes (22 characters against 64 hex), so
 * one is never accepted as the other. Every value given here is untrusted.
 */

// TypeScript 6 includes no @types package on its own: this subpath needs Node's types.
/// <reference types="node" />

import type { UbKeyring } from './keyring';

/** 16 random bytes as base64url. */
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
const DIGEST_PATTERN = /^[0-9a-f]{64}$/i;

/** The id a `dt_did` value carries, or null unless this key ring signed it. */
export function readDeviceIdCookie(
  keyring: UbKeyring,
  value: string | null | undefined
): string | null {
  const checked = keyring.verifyCookieValue(value);
  return checked.ok && DEVICE_ID_PATTERN.test(checked.id) ? checked.id : null;
}

/** The digest a `dt_fp` value carries, lower-cased, or null unless this key ring signed it. */
export function readDigestCookieValue(
  keyring: UbKeyring,
  value: string | null | undefined
): string | null {
  const checked = keyring.verifyCookieValue(value);
  return checked.ok && DIGEST_PATTERN.test(checked.id)
    ? checked.id.toLowerCase()
    : null;
}
