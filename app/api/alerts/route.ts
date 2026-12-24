/**
 * Alerts API Route
 *
 * GET: List user's alerts with optional filters
 * POST: Create a new alert with tier validation
 *
 * @module app/api/alerts/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  VIEW_AS_DENIED_BODY,
  resolveViewAsSubject,
} from '@/lib/admin/user-view-as';
import { getSession } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { shouldUseOperationServiceForAlertsCrud } from '@/lib/operation-service/flags';
import {
  forwardRequestToOperationService,
  OperationServiceError,
} from '@/lib/operation-service/write-routes';
import { getPlanTerms } from '@/lib/billing/plan-terms';
import { SYMBOLS, TIMEFRAMES, type Tier } from '@/lib/tier-config';

/**
 * Zod schema for creating an alert.
 * V8: symbol locked to XAUUSD, timeframe locked to M5/M15.
 */
const createAlertSchema = z.object({
  symbol: z.enum(SYMBOLS, {
    errorMap: () => ({ message: 'Only XAUUSD is supported' }),
  }),
  timeframe: z.enum(TIMEFRAMES, {
    errorMap: () => ({ message: 'Only M5 and M15 timeframes are supported' }),
  }),
  conditionType: z.enum(['price_above', 'price_below', 'price_equals'], {
    errorMap: () => ({ message: 'Invalid condition type' }),
  }),
  targetValue: z.number().positive('Target value must be positive'),
  name: z.string().max(100).optional(),
});

type CreateAlertInput = z.infer<typeof createAlertSchema>;

/**
 * GET /api/alerts
 *
 * List user's alerts with optional status filter
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await getSession();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    // Admin read-only "view as user" (billing usage count): ?view_as=user
    // reads the viewed user's alerts via Prisma, skipping the proxy below,
    // which would authenticate as the admin.
    const subject = await resolveViewAsSubject(request, session.user);
    if (subject.kind === 'denied') {
      return NextResponse.json(VIEW_AS_DENIED_BODY, { status: 403 });
    }

    // Session 4B-6: when the flag is on, operation-service's AlertsController
    // (Session 4B-5 PORT) already re-implements this list/filter logic
    // against the same schema — forward instead of running it twice.
    if (subject.kind === 'self' && shouldUseOperationServiceForAlertsCrud()) {
      const { status: opStatus, body } = await forwardRequestToOperationService(
        request,
        `/alerts${new URL(request.url).search}`
      );
      return NextResponse.json(body, { status: opStatus });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const symbol = searchParams.get('symbol');

    // Build query filters
    interface WhereClause {
      userId: string;
      isActive?: boolean;
      symbol?: string;
      lastTriggered?: { not: null };
    }

    const where: WhereClause = { userId: subject.userId };

    // Filter by status
    if (status === 'active') {
      where.isActive = true;
    } else if (status === 'paused') {
      where.isActive = false;
      where.lastTriggered = { not: null };
    } else if (status === 'triggered') {
      where.lastTriggered = { not: null };
    }

    // Filter by symbol
    if (symbol) {
      where.symbol = symbol;
    }

    const alerts = await prisma.alert.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        symbol: true,
        timeframe: true,
        condition: true,
        alertType: true,
        isActive: true,
        lastTriggered: true,
        triggerCount: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json({ alerts });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(error.body, { status: error.status });
    }
    console.error('GET /api/alerts error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch alerts', code: 'FETCH_ERROR' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/alerts
 *
 * Create a new alert.
 * V8: Alerts are a PRO-exclusive feature — FREE users are blocked with 403.
 * PRO users may hold up to the admin's alert limit on XAUUSD M5/M15.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await getSession();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized', code: 'UNAUTHORIZED' },
        { status: 401 }
      );
    }

    // Session 4B-6: when the flag is on, operation-service's AlertsController
    // (Session 4B-5 PORT) already re-implements every check below (tier gate,
    // input validation, alert-limit check) against the same schema — forward
    // the raw request there instead of running this logic twice.
    if (shouldUseOperationServiceForAlertsCrud()) {
      const { status: opStatus, body } = await forwardRequestToOperationService(
        request,
        '/alerts'
      );
      return NextResponse.json(body, { status: opStatus });
    }

    const tier = (session.user.tier as Tier) || 'FREE';

    // V8: strict block — alerts are a PRO feature
    if (tier === 'FREE') {
      const { maxAlerts } = await getPlanTerms();
      return NextResponse.json(
        {
          error: 'Alerts are a PRO feature',
          message: `Price alerts are exclusive to the PRO tier. Upgrade to create up to ${maxAlerts} alerts on XAUUSD M5/M15, plus drawing-engine line alerts and multi-timeframe visualization.`,
          code: 'PRO_FEATURE',
          upgradeUrl: '/pricing',
        },
        { status: 403 }
      );
    }

    // Parse request body
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON body', code: 'INVALID_JSON' },
        { status: 400 }
      );
    }

    // Validate input (symbol/timeframe enums enforce XAUUSD + M5/M15)
    const validation = createAlertSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        {
          error: 'Invalid input',
          code: 'VALIDATION_ERROR',
          details: validation.error.errors,
        },
        { status: 400 }
      );
    }

    const { symbol, timeframe, conditionType, targetValue, name } =
      validation.data as CreateAlertInput;

    // Check alert limit (admin setting)
    const { maxAlerts: limit } = await getPlanTerms();

    const currentAlertCount = await prisma.alert.count({
      where: {
        userId: session.user.id,
        isActive: true,
      },
    });

    if (currentAlertCount >= limit) {
      return NextResponse.json(
        {
          error: 'Alert limit exceeded',
          message: `You have reached your PRO tier limit of ${limit} alerts`,
          code: 'ALERT_LIMIT_EXCEEDED',
          currentCount: currentAlertCount,
          limit,
        },
        { status: 403 }
      );
    }

    // Create alert condition JSON
    const condition = JSON.stringify({
      type: conditionType,
      targetValue,
    });

    // Create alert
    const alert = await prisma.alert.create({
      data: {
        userId: session.user.id,
        symbol,
        timeframe,
        condition,
        alertType: 'PRICE_ALERT',
        name: name || `${symbol} ${timeframe} Alert`,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        symbol: true,
        timeframe: true,
        condition: true,
        alertType: true,
        isActive: true,
        lastTriggered: true,
        triggerCount: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return NextResponse.json(
      {
        alert,
        message: 'Alert created successfully',
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(error.body, { status: error.status });
    }
    console.error('POST /api/alerts error:', error);
    return NextResponse.json(
      { error: 'Failed to create alert', code: 'CREATE_ERROR' },
      { status: 500 }
    );
  }
}
