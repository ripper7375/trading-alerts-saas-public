/**
 * POST /api/tracking/trial  { path, landingPath, locale, utm_*, fbclid, fbp, fbc }
 *
 * Records `StartTrial` for a consented, signed-in visitor whose trial the server itself can see, and
 * sends it to the Conversions API after the response (order TA-T4, plan §6.5/§10.2).
 *
 * - READ-ONLY on billing (Davin's sign-off, 2026-12-08): it reads `Subscription` and `User`, and
 *   asks Stripe only when the row says ACTIVE, because a new trial can still read ACTIVE there.
 *   It changes nothing, and nothing the browser sends can make a trial.
 * - A trial is TRIALING in the row, or ACTIVE with Stripe saying `trialing`. A dLocal 3-day plan is
 *   prepaid, never a trial. When Stripe cannot answer, nothing is recorded.
 * - The id is `StartTrial:<hash of the subscription id>`, so a return to the page counts once. The
 *   browser gets that id only the first time, to repeat the event on the Pixel.
 * - No value reaches Meta or the browser: a free trial is not revenue (Davin, 2026-12-08). The
 *   stored row carries 0; what is really collected is reported by `Subscribe`.
 * - `<MARKETING_DB>` receives no user id, address or Stripe id; the address is hashed at send time.
 * - Signed out is 401, no consent is 204. Under the central CSRF check, rate-limited, body-capped.
 *   Imports no dictionary.
 *
 * @module app/api/tracking/trial/route
 */

import { NextRequest, NextResponse, after } from 'next/server';

import { clientIp } from '@/lib/auth/auth-throttle';
import { requireAuth } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import type { RateLimitConfig } from '@/lib/rate-limit';
import { getSubscription } from '@/lib/stripe/stripe';
import {
  sendAndMarkCapi,
  sha256Hex,
  type CapiEventInput,
} from '@/lib/tracking/server/capi';
import {
  describeDbError,
  isMarketingDbConfigured,
  recordEvent,
} from '@/lib/tracking/server/marketing-db';
import {
  consentedVisitor,
  countryCodeOf,
  databaseFailure,
  emptyResponse,
  errorResponse,
  pageUrl,
  rateLimited,
  readContext,
  readJsonObject,
  sessionPayload,
} from '@/lib/tracking/server/request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const TRIAL_RATE_LIMIT: RateLimitConfig = {
  limit: 60,
  windowSeconds: 60 * 60,
  prefix: 'ratelimit:tracking-trial',
};

async function isRunningTrial(subscription: {
  status: string;
  planType: string | null;
  stripeSubscriptionId: string | null;
}): Promise<boolean> {
  if (subscription.planType === 'THREE_DAY') return false;
  if (subscription.status === 'TRIALING') return true;
  if (subscription.status !== 'ACTIVE' || !subscription.stripeSubscriptionId) {
    return false;
  }
  try {
    const live = await getSubscription(subscription.stripeSubscriptionId);
    return live.status === 'trialing';
  } catch (error) {
    console.warn(
      '[tracking/trial] subscription lookup failed:',
      describeDbError(error)
    );
    return false;
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refusal = await rateLimited(request, TRIAL_RATE_LIMIT);
  if (refusal) return refusal;

  let userId: string;
  try {
    userId = (await requireAuth()).user.id;
  } catch {
    return errorResponse(401, 'Unauthorized');
  }

  const visitorToken = consentedVisitor(request);
  // without the database nothing says whether this trial was already counted
  if (!visitorToken || !isMarketingDbConfigured()) return emptyResponse();

  const body = await readJsonObject(request);
  if (!body) return errorResponse(400, 'Invalid request');
  const context = readContext(request, body);
  const countryCode = countryCodeOf(request);

  let eventId: string;
  let created: boolean;
  let input: CapiEventInput | null = null;
  try {
    const subscription = await prisma.subscription.findUnique({
      where: { userId },
      select: {
        id: true,
        status: true,
        stripeSubscriptionId: true,
        planType: true,
      },
    });
    if (!subscription || !(await isRunningTrial(subscription))) {
      return emptyResponse();
    }
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true },
    });
    if (!user) return emptyResponse();

    const externalIdHash = sha256Hex(user.id);
    eventId = `StartTrial:${sha256Hex(
      subscription.stripeSubscriptionId ?? subscription.id
    )}`;

    const result = await recordEvent({
      ...sessionPayload(visitorToken, context, countryCode, externalIdHash),
      eventId,
      eventName: 'StartTrial',
      valueUsd: 0,
      currency: 'USD',
    });
    created = result?.eventCreated === true;
    if (result?.capiDue) {
      input = {
        eventName: 'StartTrial',
        eventId,
        eventSourceUrl: pageUrl(request, context.path),
        clientIp: clientIp(request.headers) ?? undefined,
        userAgent: request.headers.get('user-agent') ?? undefined,
        fbp: context.fbp,
        fbc: context.fbc,
        externalIdHash,
        email: user.email,
        countryCode,
      };
    }
  } catch (error) {
    return databaseFailure('tracking/trial', error);
  }

  if (input) {
    const due = input;
    after(async () => {
      await sendAndMarkCapi(due, visitorToken);
    });
  }
  if (!created) return emptyResponse();
  return NextResponse.json(
    { tracked: true, eventId },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
