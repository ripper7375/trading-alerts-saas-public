/**
 * POST /api/tracking/event
 *   { eventId, eventName, engagement?, path, landingPath, locale, utm_*, fbclid, fbp, fbc }
 *
 * Records a consented browser event in `<MARKETING_DB>` and, when the database says it is due, sends
 * the same id to the Conversions API after the response (order TA-T3, plan §6.3/§6.5).
 *
 * - Without a current Accept and a visitor token it answers 204 and calls nothing.
 * - Only client events, under a UUID: server facts (`HighIntentVisitor`, `CompleteRegistration`,
 *   `StartTrial`, `Subscribe`) and their ids cannot be posted.
 * - `PreviewEngaged` names its `engagement` (`chat` or `sheet`); no other event takes one.
 * - When the database says this event made the visitor high-intent (once per session), the server
 *   also sends `HighIntentVisitor` under the database's id (order TA-T4). The Pixel never does.
 * - The identity comes from the server session only. Nothing is echoed back.
 * - Under the central CSRF check (`middleware.ts`), rate-limited, body-capped. Imports no
 *   dictionary.
 *
 * @module app/api/tracking/event/route
 */

import { NextRequest, NextResponse, after } from 'next/server';

import { clientIp } from '@/lib/auth/auth-throttle';
import type { RateLimitConfig } from '@/lib/rate-limit';
import {
  CLIENT_EVENT_NAMES,
  isPreviewEngagementKind,
  isTrackingEventId,
  type ClientEventName,
} from '@/lib/tracking/events';
import {
  sendAndMarkCapi,
  type CapiEventInput,
} from '@/lib/tracking/server/capi';
import {
  recordEvent,
  type RecordEventResult,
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
  signedInHash,
} from '@/lib/tracking/server/request';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Per address. Generous, because a mobile carrier puts many ad visitors behind one. */
export const EVENT_RATE_LIMIT: RateLimitConfig = {
  limit: 600,
  windowSeconds: 60 * 60,
  prefix: 'ratelimit:tracking-event',
};

function isClientEventName(value: unknown): value is ClientEventName {
  return (CLIENT_EVENT_NAMES as readonly unknown[]).includes(value);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const refusal = await rateLimited(request, EVENT_RATE_LIMIT);
  if (refusal) return refusal;

  const visitorToken = consentedVisitor(request);
  if (!visitorToken) return emptyResponse();

  const body = await readJsonObject(request);
  const eventId = body?.['eventId'];
  const eventName = body?.['eventName'];
  if (!body || !isClientEventName(eventName) || !isTrackingEventId(eventId)) {
    return errorResponse(400, 'Invalid event');
  }
  const engagement = isPreviewEngagementKind(body['engagement'])
    ? body['engagement']
    : undefined;
  if (
    eventName === 'PreviewEngaged'
      ? engagement === undefined
      : body['engagement'] !== undefined
  ) {
    return errorResponse(400, 'Invalid event');
  }

  const context = readContext(request, body);
  const countryCode = countryCodeOf(request);
  const externalIdHash = await signedInHash();

  let result: RecordEventResult | null;
  try {
    result = await recordEvent({
      ...sessionPayload(visitorToken, context, countryCode, externalIdHash),
      eventId,
      eventName,
      ...(engagement && { engagement }),
    });
  } catch (error) {
    return databaseFailure('tracking/event', error);
  }

  const due: Pick<CapiEventInput, 'eventName' | 'eventId'>[] = [];
  if (result?.capiDue) due.push({ eventName, eventId });
  if (result?.highIntentCrossed && result.highIntentEventId) {
    due.push({
      eventName: 'HighIntentVisitor',
      eventId: result.highIntentEventId,
    });
  }

  if (due.length > 0) {
    const shared: Omit<CapiEventInput, 'eventName' | 'eventId'> = {
      eventSourceUrl: pageUrl(request, context.path),
      clientIp: clientIp(request.headers) ?? undefined,
      userAgent: request.headers.get('user-agent') ?? undefined,
      fbp: context.fbp,
      fbc: context.fbc,
      externalIdHash,
      countryCode,
    };
    after(async () => {
      await Promise.all(
        due.map((event) =>
          sendAndMarkCapi({ ...event, ...shared }, visitorToken)
        )
      );
    });
  }
  return emptyResponse();
}
