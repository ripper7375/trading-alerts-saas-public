/**
 * Code redemption API Route
 *
 * POST /api/reseller/redeem   body: { code: string }
 *
 * A `FREE-` code also needs `consentVersion`, the version of the consent text the
 * person ticked (`lib/sample-code/consent.ts`); a pass code does not.
 *
 * A signed-in customer turns a code into PRO: a reseller pass code (`DAVIN-`,
 * `lib/reseller/redeem.ts`) or a free sample code (`FREE-`,
 * `lib/sample-code/redeem.ts`). The route authenticates, reads the body, picks
 * the flow and shapes the answer; everything that decides lives in those two
 * modules. The central CSRF check in `proxy.ts` covers every non-GET `/api/**`
 * request, this one included.
 *
 * Never leaks the wholesale price, the creator, or a code: the answer carries
 * the tier, the end date, the days added and whether they were stacked. The
 * code the user typed is not logged here or anywhere below.
 *
 * A sample request also carries a first-party device cookie (a random id, used
 * only for the sample's one-per-device limit; the database keeps a keyed hash
 * of it). It is strictly necessary, HttpOnly, sent only to this route, and not
 * set for someone who has not agreed. A sample request also needs a Turnstile
 * token when the bot check is configured (`lib/security/turnstile.ts`); a paid
 * pass code does not. It may carry `deviceTraits` (a digest) and hands on its
 * user agent; the sample module ignores both while the link check is off.
 *
 * Every answer is `Cache-Control: no-store`.
 *
 * @module app/api/reseller/redeem/route
 */

import { randomBytes } from 'crypto';

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import { clientIp } from '@/lib/auth/auth-throttle';
import { listClaimsForUser } from '@/lib/reseller/claims';
import {
  REPLACEMENT_CODE_PREFIX,
  canonicalizeTypedCode,
} from '@/lib/reseller/code-generator';
import {
  isResellerClaimEnabled,
  isResellerReviewsEnabled,
} from '@/lib/reseller/config';
import type { SellerCard } from '@/lib/reseller/directory';
import { type RedeemResult, redeemResellerCode } from '@/lib/reseller/redeem';
import { redeemReplacementCode } from '@/lib/reseller/replacement-redeem';
import { recordCodeAttempt } from '@/lib/reseller/review-attempts';
import { reviewEligibility } from '@/lib/reseller/review-eligibility';
import { prisma } from '@/lib/db/prisma';
import {
  sellerCardForCode,
  sellerCardForTypedCode,
} from '@/lib/reseller/seller-card';
import { SAMPLE_CODE_PREFIX } from '@/lib/sample-code/code-generator';
import { redeemSampleCode } from '@/lib/sample-code/redeem';
import {
  isRedeemGuess,
  reportCodeGuess,
} from '@/lib/security/user-ban/guess-signal';
import {
  TURNSTILE_FAILED_CODE,
  verifyTurnstile,
} from '@/lib/security/turnstile';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

const DEVICE_COOKIE = 'dt_sample_device';
const DEVICE_ID_PATTERN = /^[0-9a-f]{32}$/;
/** The window the device limit looks back over. */
const DEVICE_COOKIE_MAX_AGE_SECONDS = 90 * 24 * 60 * 60;

function json(
  body: Record<string, unknown>,
  status: number,
  headers: Record<string, string> = {}
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE, ...headers },
  });
}

/** Two-letter country the edge reports, or null (never a default). */
function edgeCountry(request: NextRequest): string | null {
  const raw =
    request.headers.get('x-vercel-ip-country') ??
    request.headers.get('cf-ipcountry');
  return raw && /^[A-Z]{2}$/.test(raw) && raw !== 'XX' && raw !== 'T1'
    ? raw
    : null;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }

    let rawCode: unknown;
    let turnstileToken: unknown;
    let deviceTraits: unknown;
    let consentVersion: unknown;
    try {
      const body: unknown = await request.json();
      const fields =
        body !== null && typeof body === 'object'
          ? (body as {
              code?: unknown;
              turnstileToken?: unknown;
              deviceTraits?: unknown;
              consentVersion?: unknown;
            })
          : {};
      rawCode = fields.code;
      turnstileToken = fields.turnstileToken;
      deviceTraits = fields.deviceTraits;
      consentVersion = fields.consentVersion;
    } catch {
      rawCode = undefined;
    }

    const input = {
      userId: session.user.id,
      rawCode,
      ip: clientIp(request.headers),
      country: edgeCountry(request),
    };

    if (canonicalizeTypedCode(rawCode)?.startsWith(SAMPLE_CODE_PREFIX)) {
      return await redeemSample(request, session.user, input, {
        turnstileToken,
        deviceTraits,
        consentVersion,
      });
    }

    // A DavinTrade code has no reseller to warn about: it gets the plain answers.
    const replacement = canonicalizeTypedCode(rawCode)?.startsWith(
      REPLACEMENT_CODE_PREFIX
    );
    const result = replacement
      ? await redeemReplacementCode(input)
      : await redeemResellerCode(input);

    if (result.ok && result.waiting) {
      const claim = await waitingClaim(input.userId, result.codeId);
      return json(
        {
          ok: true,
          state: 'WAITING',
          claim,
          // Still inside the window: nothing to rate yet.
          ...(claim?.state === 'CLOSED' &&
            (await reviewInvite(input.userId, result.resellerId))),
        },
        200
      );
    }

    if (result.ok) {
      return json(
        {
          ok: true,
          tier: result.tier,
          expiresAt: result.expiresAt.toISOString(),
          durationDays: result.durationDays,
          stacked: result.stacked,
          carriedDays: result.carriedDays,
          ...(await reviewInvite(input.userId, result.resellerId)),
        },
        200
      );
    }

    noteGuess(session.user, request, result);

    if (replacement) {
      return refusal(result, {
        ...(result.earliestRedeemAt && {
          earliestRedeemAt: result.earliestRedeemAt.toISOString(),
        }),
        ...(result.mine && { mine: true }),
      });
    }

    // Record first: a failed code is what lets this customer rate.
    await rememberAttempt(input, result);
    return refusal(result, {
      ...(result.earliestRedeemAt && {
        earliestRedeemAt: result.earliestRedeemAt.toISOString(),
      }),
      ...(await sellerFields(result, rawCode)),
      ...(ATTEMPT_ANSWERS[result.code] &&
        (await reviewInvite(input.userId, result.resellerId))),
    });
  } catch (error) {
    // Nothing from the request (it holds a code) goes into the log.
    console.error(
      '[Reseller] Redemption failed:',
      error instanceof Error ? error.name : 'unknown error'
    );
    return json({ ok: false, code: 'REDEEM_FAILED' }, 500);
  }
}

/** Answers that mean a genuine code of the reseller did not work for this customer. */
const ATTEMPT_ANSWERS: Record<string, 'UNAVAILABLE' | 'USED'> = {
  CODE_UNAVAILABLE: 'UNAVAILABLE',
  CODE_ALREADY_REDEEMED: 'USED',
  CODE_CLAIMED_BY_ANOTHER: 'USED',
};

/**
 * While reviews are on, a genuine code that could not be used lets the customer rate its reseller.
 * An unknown code never does: anyone can type any handle.
 */
async function rememberAttempt(
  input: { userId: string; country: string | null },
  result: Extract<RedeemResult, { ok: false }>
): Promise<void> {
  const answer = ATTEMPT_ANSWERS[result.code];
  if (!answer || result.mine || !result.codeId || !result.resellerId) return;
  if (!(await isResellerReviewsEnabled())) return;
  await recordCodeAttempt({
    userId: input.userId,
    codeId: result.codeId,
    resellerId: result.resellerId,
    answer,
    country: input.country,
  });
}

/**
 * `review` for an answer about a reseller's code, when this customer may rate that reseller now
 * (D23). A look-up failure drops it and changes nothing else.
 */
async function reviewInvite(
  userId: string,
  resellerId: string | undefined
): Promise<{ review?: { partnerHandle: string; held: boolean } }> {
  if (!resellerId) return {};
  try {
    if (!(await isResellerReviewsEnabled())) return {};
    const eligibility = await reviewEligibility(userId, resellerId);
    if (!eligibility.allowed) return {};
    const reseller = await prisma.resellerProfile.findUnique({
      where: { id: resellerId },
      select: { partnerHandle: true },
    });
    if (!reseller) return {};
    return {
      review: {
        partnerHandle: reseller.partnerHandle,
        held: eligibility.held,
      },
    };
  } catch (error) {
    logLookup('review', error);
    return {};
  }
}

/** The claim the buyer now holds, or null: the registration already happened. */
async function waitingClaim(userId: string, codeId: string) {
  try {
    const claims = await listClaimsForUser(userId);
    return claims.find((claim) => claim.codeId === codeId) ?? null;
  } catch (error) {
    logLookup('claim', error);
    return null;
  }
}

/** Answers about the code itself: they come with a warning and the seller's directory card. */
const SELLER_ANSWERS = [
  'CODE_INVALID',
  'CODE_UNAVAILABLE',
  'CODE_ALREADY_REDEEMED',
  'CODE_CLAIMED_BY_ANOTHER',
];

/**
 * `seller` for those answers: from the database for a genuine code, from the typed handle for an
 * unknown one. `resellerId` itself never leaves the server.
 */
async function sellerFields(
  result: Extract<RedeemResult, { ok: false }>,
  rawCode: unknown
): Promise<{ mine?: true; seller?: SellerCard | null }> {
  if (!result.mine && !SELLER_ANSWERS.includes(result.code)) return {};
  // The warnings are part of claim on redeem: nothing new while its switch is off.
  if (!(await isResellerClaimEnabled())) return {};
  if (result.mine) return { mine: true };
  try {
    if (result.resellerId) {
      return { seller: await sellerCardForCode(result.resellerId) };
    }
    return {
      seller:
        typeof rawCode === 'string'
          ? await sellerCardForTypedCode(rawCode)
          : null,
    };
  } catch (error) {
    logLookup('seller', error);
    return { seller: null };
  }
}

/** Never the request or the code: only that a look-up failed. */
function logLookup(what: string, error: unknown): void {
  console.error(
    `[Reseller] ${what} look-up failed:`,
    error instanceof Error ? error.name : 'unknown error'
  );
}

function refusal(
  result: { code: string; status: number; retryAfterSeconds?: number },
  extra: Record<string, unknown> = {}
): NextResponse {
  const headers: Record<string, string> = {};
  if (result.retryAfterSeconds !== undefined) {
    headers['Retry-After'] = String(result.retryAfterSeconds);
  }
  return json(
    {
      ok: false,
      code: result.code,
      ...extra,
      ...(result.retryAfterSeconds !== undefined && {
        retryAfterSeconds: result.retryAfterSeconds,
      }),
    },
    result.status,
    headers
  );
}

/** Detection only: it never changes what is answered. */
function noteGuess(
  user: { id: string; role?: string | null },
  request: NextRequest,
  result: { code: string; status: number }
): void {
  if (isRedeemGuess(result.code)) {
    reportCodeGuess({ user, request, status: result.status });
  }
}

async function redeemSample(
  request: NextRequest,
  user: { id: string; role?: string | null },
  input: {
    userId: string;
    rawCode: unknown;
    ip: string | null;
    country: string | null;
  },
  fields: {
    turnstileToken: unknown;
    deviceTraits: unknown;
    consentVersion: unknown;
  }
): Promise<NextResponse> {
  // One person, one free sample: keep scripts out before anything is looked up.
  const humanCheck = await verifyTurnstile(fields.turnstileToken, input.ip);
  if (!humanCheck.ok) {
    return json({ ok: false, code: TURNSTILE_FAILED_CODE }, 400);
  }

  const existing = request.cookies.get(DEVICE_COOKIE)?.value;
  const deviceId =
    existing && DEVICE_ID_PATTERN.test(existing)
      ? existing
      : randomBytes(16).toString('hex');

  const result = await redeemSampleCode({
    ...input,
    deviceId,
    deviceTraits: fields.deviceTraits,
    consentVersion: fields.consentVersion,
    userAgent: request.headers.get('user-agent'),
  });

  if (!result.ok) noteGuess(user, request, result);

  const response = result.ok
    ? json(
        {
          ok: true,
          tier: result.tier,
          expiresAt: result.expiresAt.toISOString(),
          durationDays: result.durationDays,
          stacked: result.stacked,
          kind: result.kind,
        },
        200
      )
    : refusal(result);

  // Switched off: there is no sample limit to count for, so no cookie. Not
  // agreed: nothing is set on the device.
  if (
    !result.ok &&
    (result.code === 'SAMPLE_PROGRAM_DISABLED' ||
      result.code === 'CONSENT_REQUIRED')
  ) {
    return response;
  }

  response.cookies.set(DEVICE_COOKIE, deviceId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/reseller/redeem',
    maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS,
  });
  return response;
}
