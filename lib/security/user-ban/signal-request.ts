/**
 * What a security signal takes from a request, for every web emitter: the headers that say what
 * kind of request it is, and the network and device of the client. Nothing here reads a body.
 *
 * @module lib/security/user-ban/signal-request
 */

import 'server-only';

import {
  UB_FETCH_SITES,
  type UbFetchSite,
  type UbSignalDevice,
  type UbSignalNet,
} from '@trading-alerts/types/user-ban';
import {
  CLIENT_IP_PROFILE_VERCEL,
  resolveClientIp,
} from '@trading-alerts/types/user-ban-server';

import {
  DEVICE_COOKIE_NAME,
  DIGEST_COOKIE_NAME,
  identityKeyring,
  readDeviceId,
  readDigestCookie,
} from '@/lib/identity/device-cookies';
import { osFamilyOf } from '@/lib/sample-code/device-traits';
import { trustedCountry } from '@/lib/trial/trusted-country';

const MAX_USER_AGENT_LENGTH = 512;

export function isPrefetch(requestHeaders: Headers): boolean {
  return (
    (requestHeaders.get('sec-purpose') ?? '').includes('prefetch') ||
    requestHeaders.get('purpose') === 'prefetch'
  );
}

export function fetchSiteOf(requestHeaders: Headers): UbFetchSite | undefined {
  const value = requestHeaders.get('sec-fetch-site');
  return UB_FETCH_SITES.find((site) => site === value);
}

/** The families `parseUserAgent()` names (`lib/security/device-detection.ts`), lower case. */
export function browserFamilyOf(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  if (ua.includes('edg/')) return 'edge';
  if (ua.includes('chrome') && !ua.includes('edg')) return 'chrome';
  if (ua.includes('firefox')) return 'firefox';
  if (ua.includes('safari') && !ua.includes('chrome')) return 'safari';
  return ua.includes('opera') || ua.includes('opr') ? 'opera' : 'unknown';
}

/** The value of one cookie of a `cookie` header. */
export function cookieOf(
  requestHeaders: Headers,
  name: string
): string | undefined {
  for (const part of (requestHeaders.get('cookie') ?? '').split(';')) {
    const equals = part.indexOf('=');
    if (equals < 0 || part.slice(0, equals).trim() !== name) continue;
    const value = part.slice(equals + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return undefined;
}

/** The device id and browser digest of cookies this server signed, when it can check them. */
function deviceCookies(cookie: (name: string) => string | undefined): {
  did?: string;
  fp?: string;
} {
  const deviceCookie = cookie(DEVICE_COOKIE_NAME);
  const digestCookie = cookie(DIGEST_COOKIE_NAME);
  if (!deviceCookie && !digestCookie) return {};
  const keyring = identityKeyring();
  if (!keyring) return {};
  const did = readDeviceId(keyring, deviceCookie);
  const fp = readDigestCookie(keyring, digestCookie);
  return { ...(did && { did }), ...(fp && { fp }) };
}

export function signalNetAndDevice(
  requestHeaders: Headers,
  cookie: (name: string) => string | undefined
): { net: UbSignalNet; device: UbSignalDevice } {
  const client = resolveClientIp(requestHeaders, CLIENT_IP_PROFILE_VERCEL);
  const userAgent = requestHeaders
    .get('user-agent')
    ?.slice(0, MAX_USER_AGENT_LENGTH);
  return {
    net: {
      ip: client.trusted ? client.ip : null,
      ipSource: client.trusted ? client.source : null,
      country: trustedCountry(requestHeaders),
    },
    device: {
      ...deviceCookies(cookie),
      ...(userAgent && {
        os: osFamilyOf(userAgent),
        browser: browserFamilyOf(userAgent),
      }),
    },
  };
}

export function requestIdOf(requestHeaders: Headers): string | undefined {
  return requestHeaders.get('x-vercel-id')?.slice(0, 128) || undefined;
}
