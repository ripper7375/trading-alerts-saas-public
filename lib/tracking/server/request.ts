/**
 * What the three tracking routes read from a request (order TA-T3): the consent gate, a capped body
 * and the page and campaign fields, cleaned to what the SQL contract takes. Anything else a browser
 * sends is dropped. Imports no dictionary.
 */
import 'server-only';

import { NextResponse, type NextRequest } from 'next/server';

import { clientIp } from '@/lib/auth/auth-throttle';

import { getSession } from '@/lib/auth/session';
import {
  CONSENT_COOKIE_NAME,
  CONSENT_VERSION,
  VISITOR_TOKEN_COOKIE_NAME,
  isMarketingConsented,
  isValidVisitorToken,
} from '@/lib/consent/consent';
import { isTerminalAdsPath } from '@/lib/consent/paths';
import { extractGeoCountryHeader } from '@/lib/preferences/geo-locale';
import { checkRateLimit, type RateLimitConfig } from '@/lib/rate-limit';
import {
  FIELD_LIMITS,
  UTM_KEYS,
  type TrackingContext,
} from '@/lib/tracking/events';
import { sha256Hex } from '@/lib/tracking/server/capi';
import {
  describeDbError,
  isInvalidPayloadError,
} from '@/lib/tracking/server/marketing-db';

export const SOURCE_DOMAIN = 'davintrade.app';

/** Every field at its column limit, in a three-byte script, still fits. */
export const MAX_TRACKING_BODY_BYTES = 8192;

const NO_STORE = { 'Cache-Control': 'no-store' };

export function emptyResponse(): NextResponse {
  return new NextResponse(null, { status: 204, headers: NO_STORE });
}

export function errorResponse(
  status: number,
  error: string,
  headers: Record<string, string> = {}
): NextResponse {
  return NextResponse.json(
    { ok: false, error },
    { status, headers: { ...NO_STORE, ...headers } }
  );
}

/** A refusal when the address is over its limit. Fails open without Redis, as the consent call does. */
export async function rateLimited(
  request: NextRequest,
  config: RateLimitConfig
): Promise<NextResponse | null> {
  try {
    const rate = await checkRateLimit(
      clientIp(request.headers) ?? 'unknown',
      config
    );
    if (rate.success) return null;
  } catch (error) {
    console.warn(
      '[tracking] rate limiter unavailable:',
      describeDbError(error)
    );
    return null;
  }
  return errorResponse(429, 'Too many requests', {
    'Retry-After': String(config.windowSeconds),
  });
}

/** 400 when the SQL function refused the payload, else 503. Logs the code only. */
export function databaseFailure(route: string, error: unknown): NextResponse {
  console.warn(`[${route}] database call failed:`, describeDbError(error));
  return isInvalidPayloadError(error)
    ? errorResponse(400, 'Invalid request')
    : errorResponse(503, 'Tracking unavailable');
}

/** The request body, or `null` once it passes the cap (read in chunks, so it is never buffered). */
async function readCappedBody(request: NextRequest): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_TRACKING_BODY_BYTES) {
    return null;
  }
  const reader = request.body?.getReader();
  if (!reader) return '';

  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_TRACKING_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** The body as a JSON object; `null` when it is too long, unreadable or something else. */
export async function readJsonObject(
  request: NextRequest
): Promise<Record<string, unknown> | null> {
  try {
    const raw = await readCappedBody(request);
    if (raw === null) return null;
    const body: unknown = JSON.parse(raw);
    return typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** The visitor token, only for a current Accept. `null` means: do nothing at all. */
export function consentedVisitor(request: NextRequest): string | null {
  if (!isMarketingConsented(request.cookies.get(CONSENT_COOKIE_NAME)?.value)) {
    return null;
  }
  const token = request.cookies.get(VISITOR_TOKEN_COOKIE_NAME)?.value;
  return isValidVisitorToken(token) ? token : null;
}

/** No control characters or half surrogates (Postgres refuses both in jsonb), cut by code point. */
function text(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value.replace(/[\p{Cc}\p{Cs}]/gu, '');
  return Array.from(clean).slice(0, limit).join('') || undefined;
}

function path(value: unknown): string | undefined {
  const found = text(value, 2048)?.split(/[?#]/)[0];
  return found?.startsWith('/') ? found.slice(0, FIELD_LIMITS.path) : undefined;
}

const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const META_COOKIE_VALUE = /^fb\.\d\.\d+\.[^\s;]+$/;

function metaValue(value: unknown, limit: number): string | undefined {
  const found = text(value, limit);
  return found && META_COOKIE_VALUE.test(found) ? found : undefined;
}

export function readContext(
  request: NextRequest,
  body: unknown
): TrackingContext {
  const source = (
    typeof body === 'object' && body !== null ? body : {}
  ) as Record<string, unknown>;
  const current = path(source['path']);
  const locale = text(source['locale'], FIELD_LIMITS.locale);
  const context: TrackingContext = {
    path: current ?? '/',
    landingPath: path(source['landingPath']) ?? current ?? '/',
    locale: locale && LOCALE.test(locale) ? locale : 'en-US',
  };
  for (const key of UTM_KEYS) {
    const value = text(source[key], FIELD_LIMITS.utm);
    if (value) context[key] = value;
  }
  const fbclid = text(source['fbclid'], FIELD_LIMITS.fbclid);
  if (fbclid) context.fbclid = fbclid;
  // the cookie Meta set travels with the request; the body covers a derived `fbc`
  const fbp =
    metaValue(request.cookies.get('_fbp')?.value, FIELD_LIMITS.fbp) ??
    metaValue(source['fbp'], FIELD_LIMITS.fbp);
  const fbc =
    metaValue(request.cookies.get('_fbc')?.value, FIELD_LIMITS.fbc) ??
    metaValue(source['fbc'], FIELD_LIMITS.fbc);
  if (fbp) context.fbp = fbp;
  if (fbc) context.fbc = fbc;
  return context;
}

export function countryCodeOf(request: NextRequest): string | undefined {
  const code = extractGeoCountryHeader(request)?.toUpperCase();
  return code && /^[A-Z]{2}$/.test(code) && code !== 'XX' ? code : undefined;
}

/** `externalIdHash` of the verified server session, never of anything the browser claims. */
export async function signedInHash(): Promise<string | undefined> {
  const id = (await getSession().catch(() => null))?.user?.id;
  return id ? sha256Hex(id) : undefined;
}

/** The payload `record_consent_v1` takes; `record_event_v1` takes it plus the event. */
export function sessionPayload(
  visitorToken: string,
  context: TrackingContext,
  countryCode: string | undefined,
  externalIdHash: string | undefined
): Record<string, unknown> {
  const { path: _page, ...fields } = context;
  return {
    ...fields,
    visitorToken,
    consentMarketing: true,
    consentVersion: CONSENT_VERSION,
    sourceDomain: SOURCE_DOMAIN,
    landingKind: isTerminalAdsPath(context.landingPath)
      ? 'terminal-ads'
      : undefined,
    countryCode,
    externalIdHash,
  };
}

/** The page of this site that Meta is told about: no query, so no token or address with it. */
export function pageUrl(request: NextRequest, pagePath: string): string {
  const url = new URL(request.nextUrl.origin);
  url.pathname = pagePath;
  return url.toString();
}
