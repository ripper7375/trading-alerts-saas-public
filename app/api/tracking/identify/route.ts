/**
 * POST /api/tracking/identify  { path, landingPath, locale, utm_*, fbclid, fbp, fbc }
 *
 * Links a consented, signed-in visitor's session to `externalIdHash = SHA-256(userId)` and, for an
 * account younger than 24 hours, records `CompleteRegistration` and sends it to the Conversions API
 * after the response (order TA-T3, plan §6.3/§6.7).
 *
 * `<MARKETING_DB>` never receives the user id or the e-mail address; the address is hashed at send
 * time. Signed out is 401, no consent is 204. Under the central CSRF check, rate-limited,
 * body-capped. Imports no dictionary.
 *
 * @module app/api/tracking/identify/route
 */

import { NextRequest, NextResponse, after } from 'next/server';

import { clientIp } from '@/lib/auth/auth-throttle';
import { requireAuth } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import type { RateLimitConfig } from '@/lib/rate-limit';
import {
  sendAndMarkCapi,
  sha256Hex,
  type CapiEventInput,
} from '@/lib/tracking/server/capi';
import {
  isMarketingDbConfigured,
  recordConsent,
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

export const IDENTIFY_RATE_LIMIT: RateLimitConfig = {
  limit: 120,
  windowSeconds: 60 * 60,
  prefix: 'ratelimit:tracking-identify',
};

/** A "new account" (plan §6.5). */
const REGISTRATION_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refusal = await rateLimited(request, IDENTIFY_RATE_LIMIT);
  if (refusal) return refusal;

  let userId: string;
  try {
    userId = (await requireAuth()).user.id;
  } catch {
    return errorResponse(401, 'Unauthorized');
  }

  const visitorToken = consentedVisitor(request);
  // without the database there is nowhere to link to and nothing to dedupe against
  if (!visitorToken || !isMarketingDbConfigured()) return emptyResponse();

  const body = await readJsonObject(request);
  if (!body) return errorResponse(400, 'Invalid request');
  const context = readContext(request, body);
  const countryCode = countryCodeOf(request);

  let registration: CapiEventInput | null = null;
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, createdAt: true },
    });
    if (!user) return emptyResponse();

    const externalIdHash = sha256Hex(user.id);
    const payload = sessionPayload(
      visitorToken,
      context,
      countryCode,
      externalIdHash
    );
    await recordConsent(payload);

    if (Date.now() - user.createdAt.getTime() < REGISTRATION_WINDOW_MS) {
      const eventId = `CompleteRegistration:${externalIdHash}`;
      const result = await recordEvent({
        ...payload,
        eventId,
        eventName: 'CompleteRegistration',
      });
      if (result?.capiDue) {
        registration = {
          eventName: 'CompleteRegistration',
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
    }
  } catch (error) {
    return databaseFailure('tracking/identify', error);
  }

  if (registration) {
    const input = registration;
    after(async () => {
      await sendAndMarkCapi(input, visitorToken);
    });
  }
  return emptyResponse();
}
