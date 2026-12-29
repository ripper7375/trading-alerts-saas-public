/**
 * GET /api/account/ban/status (design v1.2 §14.1): the case of the account the appeal ticket names.
 * `{ appeal: null }` when this browser holds no ticket the service accepts, 503 when appeals are
 * closed (no key ring, or the service cannot answer).
 */

import type { NextRequest, NextResponse } from 'next/server';

import {
  APPEAL_READ_LIMIT,
  APPEAL_READ_WINDOW_SECONDS,
  addressKey,
  appealJson,
  callAppealService,
  readAppealTicket,
} from '@/lib/auth/appeal-gateway';
import { appealsAvailable, clearAppealTicket } from '@/lib/auth/appeal-ticket';
import { clientIp, reserve } from '@/lib/auth/auth-throttle';
import { OperationServiceError } from '@/lib/operation-service/client';

const unavailable = (): NextResponse =>
  appealJson({ error: 'APPEAL_UNAVAILABLE' }, 503);

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!appealsAvailable()) return unavailable();

  const ticket = await readAppealTicket();
  if (!ticket) return appealJson({ appeal: null });

  const key = addressKey('read', clientIp(request.headers));
  if (key) {
    const attempt = await reserve([
      {
        key,
        limit: APPEAL_READ_LIMIT,
        windowSeconds: APPEAL_READ_WINDOW_SECONDS,
      },
    ]);
    if (attempt.blocked) {
      return appealJson({ error: 'APPEAL_RATE_LIMITED' }, 429, {
        'Retry-After': String(attempt.retryAfterSeconds),
      });
    }
  }

  try {
    return appealJson({ appeal: await callAppealService('/status', ticket) });
  } catch (error) {
    if (
      error instanceof OperationServiceError &&
      error.body.error === 'APPEAL_INVALID'
    ) {
      await clearAppealTicket();
      return appealJson({ appeal: null });
    }
    console.error(
      '[appeal] status failed:',
      error instanceof OperationServiceError ? error.status : 'unreachable'
    );
    return unavailable();
  }
}
