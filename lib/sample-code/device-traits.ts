/**
 * Server side of the free sample link check: what the browser may send, and the
 * forms in which it is stored.
 *
 * The browser sends only a SHA-256 of the listed traits
 * (`device-traits-client.ts`), never the traits. The server keeps a keyed HMAC of
 * that digest, the operating-system family from the user agent and a keyed HMAC
 * of the client's /24 (IPv6: /48). All three are purged after 90 days
 * (`lib/reseller/retention.ts`). Every value here is untrusted input; none of
 * them is logged.
 *
 * @module lib/sample-code/device-traits
 */

import 'server-only';

import { createHmac } from 'crypto';

import { ipPrefix } from '@trading-alerts/types/user-ban-server';

const DIGEST_PATTERN = /^[0-9a-f]{64}$/i;

/** Longer user agents are cut here: the family is named near the start. */
const MAX_USER_AGENT_LENGTH = 512;

export type OsFamily =
  | 'windows'
  | 'macos'
  | 'linux'
  | 'android'
  | 'ios'
  | 'chromeos'
  | 'other';

/** The order matters: Android says "Linux", iOS says "like Mac OS X". */
const OS_PATTERNS: ReadonlyArray<readonly [RegExp, OsFamily]> = [
  [/android/i, 'android'],
  [/iphone|ipad|ipod/i, 'ios'],
  [/\bcros\b/i, 'chromeos'],
  [/windows/i, 'windows'],
  [/mac os x|macintosh/i, 'macos'],
  [/linux/i, 'linux'],
];

/** The digest the browser sent, lower-cased, or null for anything else. */
export function readDeviceTraits(raw: unknown): string | null {
  return typeof raw === 'string' && DIGEST_PATTERN.test(raw)
    ? raw.toLowerCase()
    : null;
}

export function osFamilyOf(userAgent: string | null | undefined): OsFamily {
  const text = (userAgent ?? '').slice(0, MAX_USER_AGENT_LENGTH);
  return OS_PATTERNS.find(([pattern]) => pattern.test(text))?.[1] ?? 'other';
}

const keyed = (purpose: string, value: string, key: string): string =>
  createHmac('sha256', key).update(`${purpose}:${value}`).digest('hex');

/** The stored form of a trait digest. */
export function sampleFpHash(digest: string, key: string): string {
  return keyed('sample_fp', digest, key);
}

/** The stored form of the client's network, or null when it is no address. */
export function sampleIpPrefixHash(
  ip: string | null | undefined,
  key: string
): string | null {
  const prefix = ip ? ipPrefix(ip) : null;
  return prefix ? keyed('sample_ip_prefix', prefix, key) : null;
}
