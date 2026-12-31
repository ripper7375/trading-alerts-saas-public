/**
 * A signed-in account that is not an administrator was refused an admin API route: the signal of
 * rule UB-AUTHZ-001. The request is read while it is live; the publish runs after the response.
 * Nothing here throws, and nothing changes what the request is answered. Whether the account is
 * named follows the attribution gate of design v1.2 §8.2.
 *
 * @module lib/security/user-ban/privileged-route
 */

import 'server-only';

import { cookies, headers } from 'next/headers';
import { after } from 'next/server';

import {
  UB_FETCH_SITES,
  type UbFetchSite,
} from '@trading-alerts/types/user-ban';
import {
  CLIENT_IP_PROFILE_VERCEL,
  resolveClientIp,
} from '@trading-alerts/types/user-ban-server';

import { validateOrigin } from '@/lib/csrf';
import {
  DEVICE_COOKIE_NAME,
  DIGEST_COOKIE_NAME,
  identityKeyring,
  readDeviceId,
  readDigestCookie,
} from '@/lib/identity/device-cookies';
import { osFamilyOf } from '@/lib/sample-code/device-traits';
import { parseUserAgent } from '@/lib/security/device-detection';
import { trustedCountry } from '@/lib/trial/trusted-country';

import { adminRouteTemplate } from './admin-routes';
import { emitSignal, type SignalDraft } from './emitter';
import { REQUEST_METHOD_HEADER, REQUEST_PATH_HEADER } from './request-context';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const MAX_USER_AGENT_LENGTH = 512;

function isPrefetch(requestHeaders: Headers): boolean {
  return (
    (requestHeaders.get('sec-purpose') ?? '').includes('prefetch') ||
    requestHeaders.get('purpose') === 'prefetch'
  );
}

function fetchSiteOf(requestHeaders: Headers): UbFetchSite | undefined {
  const value = requestHeaders.get('sec-fetch-site');
  return UB_FETCH_SITES.find((site) => site === value);
}

/** The device id and browser digest of cookies this server signed, when it can check them. */
async function deviceCookies(): Promise<{ did?: string; fp?: string }> {
  const jar = await cookies();
  const deviceCookie = jar.get(DEVICE_COOKIE_NAME)?.value;
  const digestCookie = jar.get(DIGEST_COOKIE_NAME)?.value;
  if (!deviceCookie && !digestCookie) return {};
  const keyring = identityKeyring();
  if (!keyring) return {};
  const did = readDeviceId(keyring, deviceCookie);
  const fp = readDigestCookie(keyring, digestCookie);
  return { ...(did && { did }), ...(fp && { fp }) };
}

export async function reportAdminRouteDenial(userId: string): Promise<void> {
  try {
    const requestHeaders = await headers();
    const path = requestHeaders.get(REQUEST_PATH_HEADER);
    const method = requestHeaders.get(REQUEST_METHOD_HEADER);
    const route = path ? adminRouteTemplate(path) : null;
    if (!route || !method || isPrefetch(requestHeaders)) return;

    const fetchSite = requestHeaders.get('sec-fetch-site');
    const attributable =
      (fetchSite === null || fetchSite === 'same-origin') &&
      (SAFE_METHODS.has(method) || (await validateOrigin()));

    const client = resolveClientIp(requestHeaders, CLIENT_IP_PROFILE_VERCEL);
    const userAgent = requestHeaders
      .get('user-agent')
      ?.slice(0, MAX_USER_AGENT_LENGTH);
    const requestId = requestHeaders.get('x-vercel-id')?.slice(0, 128);
    const site = fetchSiteOf(requestHeaders);
    const draft: SignalDraft = {
      ruleId: 'UB-AUTHZ-001',
      actorId: userId,
      attributable,
      ctx: {
        method,
        route,
        status: 403,
        ...(requestId && { requestId }),
        ...(site && { fetchSite: site }),
      },
      net: {
        ip: client.trusted ? client.ip : null,
        ipSource: client.trusted ? client.source : null,
        country: trustedCountry(requestHeaders),
      },
      device: {
        ...(await deviceCookies()),
        ...(userAgent && {
          os: osFamilyOf(userAgent),
          browser: parseUserAgent(userAgent).browser.toLowerCase(),
        }),
      },
    };
    after(() => emitSignal(draft));
  } catch (error) {
    console.warn(
      '[security] a signal was not made:',
      error instanceof Error ? error.name : 'unknown'
    );
  }
}
