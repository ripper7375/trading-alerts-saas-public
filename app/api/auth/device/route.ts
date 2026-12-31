/**
 * POST /api/auth/device  { digest?: string }
 *
 * Called by the sign-up and sign-in pages while `user_ban.identity_capture` is on. Sets `dt_did`
 * (kept, and renewed, for a browser that already has one) and, with a digest, the short-lived
 * `dt_fp`. It writes no database row: that happens at the sign-up or sign-in itself
 * (`lib/identity/record.ts`). While the setting is off it answers 204 and sets nothing.
 *
 * A same-origin browser call, rate-limited per client address.
 *
 * @module app/api/auth/device/route
 */

import { NextRequest, NextResponse } from 'next/server';

import { clientIp } from '@/lib/auth/auth-throttle';
import { csrfErrorResponse, validateOrigin } from '@/lib/csrf';
import {
  DEVICE_COOKIE_MAX_AGE,
  DEVICE_COOKIE_NAME,
  DIGEST_COOKIE_MAX_AGE,
  DIGEST_COOKIE_NAME,
  identityCookieOptions,
  identityKeyring,
  newDeviceId,
  readDeviceId,
} from '@/lib/identity/device-cookies';
import { isIdentityCaptureOn } from '@/lib/identity/setting';
import { checkRateLimit, type RateLimitConfig } from '@/lib/rate-limit';
import { readDeviceTraits } from '@/lib/sample-code/device-traits';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Many people can share one address; the call only sets the caller's own cookies. */
const RATE_LIMIT: RateLimitConfig = {
  limit: 300,
  windowSeconds: 60 * 60,
  prefix: 'ratelimit:auth-device',
};

/** A digest is 64 characters. */
const MAX_BODY_CHARS = 1024;

const NO_STORE = { 'Cache-Control': 'no-store' };

const nothing = (): NextResponse =>
  new NextResponse(null, { status: 204, headers: NO_STORE });

async function digestOf(request: NextRequest): Promise<string | null> {
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_CHARS) return null;
    const body = JSON.parse(raw) as { digest?: unknown } | null;
    return readDeviceTraits(body?.digest);
  } catch {
    return null;
  }
}

async function overTheLimit(request: NextRequest): Promise<boolean> {
  try {
    const rate = await checkRateLimit(
      clientIp(request.headers) ?? 'unknown',
      RATE_LIMIT
    );
    return !rate.success;
  } catch (error) {
    // Redis unavailable: let the page go on.
    console.warn(
      '[auth/device] rate limiter unavailable:',
      error instanceof Error ? error.name : 'unknown'
    );
    return false;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!(await validateOrigin())) {
    return csrfErrorResponse() as NextResponse;
  }
  if (await overTheLimit(request)) {
    return NextResponse.json(
      { error: 'RATE_LIMITED' },
      {
        status: 429,
        headers: {
          ...NO_STORE,
          'Retry-After': String(RATE_LIMIT.windowSeconds),
        },
      }
    );
  }
  if (!(await isIdentityCaptureOn())) return nothing();
  const keyring = identityKeyring();
  if (!keyring) return nothing();

  const digest = await digestOf(request);
  const id =
    readDeviceId(keyring, request.cookies.get(DEVICE_COOKIE_NAME)?.value) ??
    newDeviceId();

  const response = nothing();
  response.cookies.set(
    DEVICE_COOKIE_NAME,
    keyring.signCookieValue(id),
    identityCookieOptions(DEVICE_COOKIE_MAX_AGE)
  );
  if (digest) {
    response.cookies.set(
      DIGEST_COOKIE_NAME,
      keyring.signCookieValue(digest),
      identityCookieOptions(DIGEST_COOKIE_MAX_AGE)
    );
  }
  return response;
}
