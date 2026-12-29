/**
 * POST /api/account/ban/appeal (design v1.2 §10.2 and §14.1): the appeal, or the one note added to
 * it (`kind`). Order of the checks: this site, appeals open, a ticket, the body, the canary field,
 * Turnstile (when configured), 5 sends an hour per address. operation-service verifies the ticket
 * and decides everything about the case. The words are passed on and never logged.
 */

import type { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import {
  APPEAL_SEND_LIMIT,
  APPEAL_SEND_WINDOW_SECONDS,
  addressKey,
  appealJson,
  callAppealService,
  readAppealTicket,
} from '@/lib/auth/appeal-gateway';
import { appealsAvailable } from '@/lib/auth/appeal-ticket';
import { clientIp, release, reserve } from '@/lib/auth/auth-throttle';
import { csrfErrorResponse, validateOrigin } from '@/lib/csrf';
import { OperationServiceError } from '@/lib/operation-service/client';
import {
  TURNSTILE_FAILED_CODE,
  verifyTurnstile,
} from '@/lib/security/turnstile';

const bodySchema = z.object({
  kind: z.enum(['appeal', 'addendum']),
  // The service measures 20 to 2,000 characters after cleaning; this only refuses the absurd.
  message: z.string().min(1).max(4000),
  code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
  locale: z
    .string()
    .regex(/^[a-z]{2}(-[A-Z]{2})?$/)
    .optional(),
  turnstileToken: z.string().optional(),
  /** The canary field: a person never sees it, so anything in it is a program. */
  website: z.string().optional(),
});

/** The service's refusals the person can act on, passed on as they are. */
const PASSED_ON = new Set([
  'APPEAL_INVALID',
  'APPEAL_ALREADY_FILED',
  'CODE_REQUIRED',
  'CODE_INVALID',
]);

const refuse = (
  error: string,
  status: number,
  headers?: Record<string, string>
): NextResponse => appealJson({ error }, status, headers);

function serviceRefusal(error: unknown): NextResponse {
  if (error instanceof OperationServiceError) {
    const code = error.body.error;
    if (code && PASSED_ON.has(code)) return refuse(code, error.status);
    if (error.status === 429) return refuse('APPEAL_RATE_LIMITED', 429);
    if (error.status === 400) return refuse('MESSAGE_INVALID', 400);
  }
  // The status only: an error's message could repeat what was sent.
  console.error(
    '[appeal] send failed:',
    error instanceof OperationServiceError ? error.status : 'unreachable'
  );
  return refuse('APPEAL_UNAVAILABLE', 503);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!(await validateOrigin())) {
    return csrfErrorResponse() as NextResponse;
  }
  if (!appealsAvailable()) return refuse('APPEAL_UNAVAILABLE', 503);

  const ticket = await readAppealTicket();
  if (!ticket) return refuse('APPEAL_INVALID', 400);

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return refuse('MESSAGE_INVALID', 400);
  const { kind, message, code, locale, turnstileToken, website } = parsed.data;

  if (website) return refuse('REQUEST_REJECTED', 400);

  const ip = clientIp(request.headers);
  // Before the limit, so a program without a token cannot use up an address's sends.
  const humanCheck = await verifyTurnstile(turnstileToken, ip);
  if (!humanCheck.ok) return refuse(TURNSTILE_FAILED_CODE, 400);

  const key = addressKey('send', ip);
  if (key) {
    const attempt = await reserve([
      {
        key,
        limit: APPEAL_SEND_LIMIT,
        windowSeconds: APPEAL_SEND_WINDOW_SECONDS,
      },
    ]);
    if (attempt.blocked) {
      return refuse('APPEAL_RATE_LIMITED', 429, {
        'Retry-After': String(attempt.retryAfterSeconds),
      });
    }
  }

  try {
    const appeal = await callAppealService(
      kind === 'appeal' ? '' : '/addendum',
      ticket,
      {
        message,
        ...(code ? { code } : {}),
        ...(kind === 'appeal' && locale ? { locale } : {}),
      }
    );
    return appealJson({ appeal });
  } catch (error) {
    const response = serviceRefusal(error);
    // The service could not take it: that is not one of the person's five.
    if (response.status === 503 && key) await release([key]);
    return response;
  }
}
