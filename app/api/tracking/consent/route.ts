/**
 * POST /api/tracking/consent  { choice: 'accept' | 'reject', version: 'v1' }
 *
 * Records the visitor's cookie choice (orders TA-T2 and TA-T3, plan §6.3/§6.4). It writes two cookies
 * and calls no one at Meta.
 *
 * - `dt_consent`: the choice and policy version. Not HttpOnly (it holds no identifier).
 * - `dt_vt`: a random visitor token, HttpOnly, set on Accept (an existing one is kept) and deleted on
 *   Reject, which is also how consent is withdrawn.
 *
 * Accept records the session in `<MARKETING_DB>` after the response. Reject with an existing `dt_vt`
 * sets the withdrawal key (so no queued Conversions API retry is sent) and records the withdrawal;
 * without one nothing is stored. A database or Redis failure never fails the choice.
 *
 * It is a same-origin browser call, so it stays under the central CSRF check in `middleware.ts`
 * (`validateOrigin()`); it must NOT be added to `CSRF_EXEMPT_API_PREFIXES`. It is rate-limited per
 * client address and its body is capped. It must not import `lib/i18n/get-dictionary.ts` or any
 * dictionary (see `.claude/rules/i18n-compliance.md`).
 *
 * @module app/api/tracking/consent/route
 */

import { NextRequest, NextResponse, after } from 'next/server';

import { clientIp } from '@/lib/auth/auth-throttle';
import {
  CONSENT_COOKIE_MAX_AGE_SECONDS,
  CONSENT_COOKIE_NAME,
  CONSENT_VERSION,
  VISITOR_TOKEN_COOKIE_NAME,
  VISITOR_TOKEN_MAX_AGE_SECONDS,
  isConsentChoice,
  isValidVisitorToken,
  serializeConsentCookie,
  type ConsentChoice,
} from '@/lib/consent/consent';
import { checkRateLimit, type RateLimitConfig } from '@/lib/rate-limit';
import type { TrackingContext } from '@/lib/tracking/events';
import {
  clearWithdrawal,
  isWithdrawn,
  markWithdrawn,
} from '@/lib/tracking/server/capi';
import {
  describeDbError,
  recordConsent,
} from '@/lib/tracking/server/marketing-db';
import {
  MAX_TRACKING_BODY_BYTES,
  SOURCE_DOMAIN,
  countryCodeOf,
  readContext,
  readJsonObject,
  sessionPayload,
  signedInHash,
} from '@/lib/tracking/server/request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** An Accept carries the page and campaign fields. */
export const MAX_CONSENT_BODY_BYTES = MAX_TRACKING_BODY_BYTES;

/**
 * 300 calls per hour per address. A visitor calls this once or a few times, but a mobile carrier can
 * put many ad visitors behind one address, and a refusal would also block a withdrawal. The call only
 * writes the caller's own cookies, so the limit is there to cap abuse, nothing more.
 */
export const CONSENT_RATE_LIMIT: RateLimitConfig = {
  limit: 300,
  windowSeconds: 60 * 60,
  prefix: 'ratelimit:tracking-consent',
};

const NO_STORE = { 'Cache-Control': 'no-store' };

function badRequest(): NextResponse {
  return NextResponse.json(
    { ok: false, error: 'Invalid consent request' },
    { status: 400, headers: NO_STORE }
  );
}

async function readChoice(
  request: NextRequest
): Promise<{ choice: ConsentChoice; context: TrackingContext } | null> {
  const body = await readJsonObject(request);
  if (!body) return null;
  const { choice, version, context } = body;
  // a page loaded before a version bump must ask again, not record the old policy
  if (version !== CONSENT_VERSION || !isConsentChoice(choice)) return null;
  return { choice, context: readContext(request, context) };
}

/** Bookkeeping around the choice: a failure is logged by its code and goes no further. */
async function quietly(
  what: string,
  work: () => Promise<unknown>
): Promise<void> {
  try {
    await work();
  } catch (error) {
    console.warn(`[tracking/consent] ${what} failed:`, describeDbError(error));
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const rate = await checkRateLimit(
      clientIp(request.headers) ?? 'unknown',
      CONSENT_RATE_LIMIT
    );
    if (!rate.success) {
      return NextResponse.json(
        { ok: false, error: 'Too many requests' },
        {
          status: 429,
          headers: {
            ...NO_STORE,
            'Retry-After': String(CONSENT_RATE_LIMIT.windowSeconds),
          },
        }
      );
    }
  } catch (error) {
    // Redis unavailable: fail open. The call only writes the caller's own cookies, and refusing it
    // would block a withdrawal of consent.
    console.warn('[tracking/consent] rate limiter unavailable:', error);
  }

  const parsed = await readChoice(request);
  if (!parsed) return badRequest();
  const { choice, context } = parsed;

  const response = NextResponse.json(
    { ok: true, choice, version: CONSENT_VERSION },
    { status: 200, headers: NO_STORE }
  );
  const secure = process.env.NODE_ENV === 'production';
  response.cookies.set(
    CONSENT_COOKIE_NAME,
    serializeConsentCookie({ version: CONSENT_VERSION, choice }),
    {
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: CONSENT_COOKIE_MAX_AGE_SECONDS,
    }
  );

  const existing = request.cookies.get(VISITOR_TOKEN_COOKIE_NAME)?.value;
  const previous = isValidVisitorToken(existing) ? existing : null;
  const accepted = choice === 'accept';
  const visitorToken = accepted ? (previous ?? crypto.randomUUID()) : '';
  response.cookies.set(VISITOR_TOKEN_COOKIE_NAME, visitorToken, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: accepted ? VISITOR_TOKEN_MAX_AGE_SECONDS : 0,
  });

  if (accepted) {
    // before the response, so it can never undo a withdrawal that follows
    if (previous) {
      await quietly('lifting the withdrawal', () => clearWithdrawal(previous));
    }
    const countryCode = countryCodeOf(request);
    after(() =>
      quietly('recording consent', async () => {
        // a withdrawal that arrived in the meantime wins
        if (await isWithdrawn(visitorToken).catch(() => false)) return;
        await recordConsent(
          sessionPayload(
            visitorToken,
            context,
            countryCode,
            await signedInHash()
          )
        );
      })
    );
  } else if (previous) {
    await quietly('marking the withdrawal', () => markWithdrawn(previous));
    after(() =>
      quietly('recording the withdrawal', () =>
        recordConsent({
          visitorToken: previous,
          consentMarketing: false,
          consentVersion: CONSENT_VERSION,
          sourceDomain: SOURCE_DOMAIN,
        })
      )
    );
  }
  return response;
}
