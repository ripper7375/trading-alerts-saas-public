/**
 * Line-touch alerts API
 *
 * GET  /api/alerts/line?symbol=&timeframe=  - list the user's line alerts
 * POST /api/alerts/line                      - attach an alert to a drawn line
 *
 * The targetLevel is validated against the drawing's available alert levels
 * (shared geometry `levelsForMark`), so the API and chart never drift. TEXT
 * drawings are rejected (not alertable). Creates Alert + DrawingAlert atomically
 * and publishes `alerts:changed` for the Phase 4 worker.
 *
 * @module app/api/alerts/line/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { levelsForMark } from '@/components/charts/drawing/geometry';
import type { MarkSnapshot } from '@/components/charts/drawing/geometry';
import { authOptions } from '@/lib/auth/auth-options';
import { prisma } from '@/lib/db/prisma';
import { AlertAttachZ } from '@/lib/drawing/schema';
import { publishAlertsChanged } from '@/lib/drawing/invalidate';
import { shouldUseOperationServiceForAlertsCrud } from '@/lib/operation-service/flags';
import {
  forwardRequestToOperationService,
  OperationServiceError,
} from '@/lib/operation-service/write-routes';
import {
  reportingForwarded,
  reportObjectRefusal,
  type ObjectContext,
} from '@/lib/security/user-ban/object-signal';
import { type Tier } from '@/lib/tier-config';
import { getPlanTerms } from '@/lib/billing/plan-terms';

interface ApiResponse {
  success: boolean;
  alerts?: unknown[];
  alert?: unknown;
  error?: string;
  message?: string;
}

export async function GET(
  request: NextRequest
): Promise<NextResponse<ApiResponse>> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Session 4B-6: when the flag is on, operation-service's
    // LineAlertsController (Session 4B-5 PORT) already re-implements this
    // list/filter logic against the same schema — forward instead.
    if (shouldUseOperationServiceForAlertsCrud()) {
      const { status: opStatus, body } =
        await forwardRequestToOperationService<ApiResponse>(
          request,
          `/alerts/line${new URL(request.url).search}`
        );
      return NextResponse.json(body, { status: opStatus });
    }

    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get('symbol') ?? undefined;
    const timeframe = searchParams.get('timeframe') ?? undefined;

    const alerts = await prisma.drawingAlert.findMany({
      where: {
        drawing: {
          userId: session.user.id,
          ...(symbol ? { symbol } : {}),
          ...(timeframe ? { timeframe } : {}),
        },
      },
      include: { alert: true, drawing: true },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ success: true, alerts }, { status: 200 });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      // Cast only — forwarded verbatim, not reshaped. operation-service's
      // own error envelope (AllExceptionsFilter, Session 4B-4) doesn't
      // carry this route's local `success` field; ApiResponse is this
      // handler's own return-type contract, not a runtime validation.
      return NextResponse.json(error.body as ApiResponse, {
        status: error.status,
      });
    }
    console.error('GET /api/alerts/line error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch line alerts' },
      { status: 500 }
    );
  }
}

/** The drawing an alert was asked to be attached to. */
const asked = (
  request: Request,
  user: { id: string; role?: string | null },
  objectId: ObjectContext['objectId']
): ObjectContext => ({
  route: '/api/alerts/line',
  user,
  request,
  objectId,
});

/** A copy of the request, to read the drawing's id from if the drawing is refused. */
function copyOf(request: Request): () => Promise<unknown> {
  let copy: Request | undefined;
  try {
    copy = request.clone();
  } catch {
    // no copy, no report
  }
  return async () =>
    ((await copy?.json()) as { drawingId?: unknown } | null)?.drawingId;
}

export async function POST(
  request: NextRequest
): Promise<NextResponse<ApiResponse>> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Session 4B-6: when the flag is on, operation-service's
    // LineAlertsController (Session 4B-5 PORT) already re-implements every
    // check below (tier gate, geometry validation, quota check) against
    // the same schema — forward the raw request there instead.
    if (shouldUseOperationServiceForAlertsCrud()) {
      const drawingId = copyOf(request);
      const { status: opStatus, body } =
        await forwardRequestToOperationService<ApiResponse>(
          request,
          '/alerts/line'
        ).catch(reportingForwarded(asked(request, session.user, drawingId)));
      return NextResponse.json(body, { status: opStatus });
    }

    // V8: drawing-engine line alerts are PRO-exclusive.
    if (((session.user.tier as Tier) || 'FREE') !== 'PRO') {
      return NextResponse.json(
        {
          success: false,
          error: 'Line alerts are a PRO feature',
          message:
            'Drawing-engine line alerts are exclusive to the PRO tier. Upgrade to attach alerts to your chart drawings.',
        },
        { status: 403 }
      );
    }

    const body = await request.json();
    const parsed = AlertAttachZ.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid input',
          message: parsed.error.errors[0]?.message ?? 'Invalid request data',
        },
        { status: 400 }
      );
    }

    const {
      drawingId,
      targetLevel,
      direction,
      tolerance,
      cooldownSec,
      oneShot,
      name,
    } = parsed.data;

    const drawing = await prisma.drawing.findUnique({
      where: { id: drawingId },
    });
    if (!drawing) {
      reportObjectRefusal(asked(request, session.user, drawingId), 404);
      return NextResponse.json(
        { success: false, error: 'Drawing not found' },
        { status: 404 }
      );
    }
    if (drawing.userId !== session.user.id) {
      reportObjectRefusal(asked(request, session.user, drawingId), 403);
      return NextResponse.json(
        { success: false, error: 'Forbidden' },
        { status: 403 }
      );
    }

    // Validate the target level against the drawing's available levels.
    const snapshot = {
      id: drawing.id,
      type: drawing.type,
      anchors: drawing.anchors,
      style: drawing.style,
    } as unknown as MarkSnapshot;
    const levelIds = levelsForMark(snapshot).map((l) => l.id);

    if (levelIds.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Not alertable',
          message: `Drawings of type ${drawing.type} cannot have alerts.`,
        },
        { status: 400 }
      );
    }
    if (!levelIds.includes(targetLevel)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid target level',
          message: `targetLevel must be one of: ${levelIds.join(', ')}`,
        },
        { status: 400 }
      );
    }

    // Alert quota (admin setting, shared with price alerts).
    const { maxAlerts: limit } = await getPlanTerms();
    const current = await prisma.alert.count({
      where: { userId: session.user.id },
    });
    if (current >= limit) {
      return NextResponse.json(
        {
          success: false,
          error: 'Alert limit reached',
          message: `PRO tier allows ${limit} alerts. Delete or pause existing alerts to create new ones.`,
        },
        { status: 403 }
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const alert = await tx.alert.create({
        data: {
          userId: session.user.id,
          name: name ?? null,
          symbol: drawing.symbol,
          timeframe: drawing.timeframe,
          alertType: 'PRICE_TOUCH_LINE',
          condition: JSON.stringify({
            targetLevel,
            direction,
            tolerance,
            cooldownSec,
            oneShot,
          }),
          isActive: true,
        },
      });
      const drawingAlert = await tx.drawingAlert.create({
        data: {
          drawingId,
          alertId: alert.id,
          targetLevel,
          direction,
          tolerance,
          cooldownSec,
          oneShot,
        },
        include: { alert: true, drawing: true },
      });
      return drawingAlert;
    });

    await publishAlertsChanged({
      symbol: drawing.symbol,
      timeframe: drawing.timeframe,
      alertId: created.alertId,
      drawingId: drawing.id,
      reason: 'alert_created',
    });

    return NextResponse.json(
      { success: true, alert: created },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(error.body as ApiResponse, {
        status: error.status,
      });
    }
    console.error('POST /api/alerts/line error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create line alert' },
      { status: 500 }
    );
  }
}
