/**
 * Answers of the User Ban console's routes: always `no-store`, and no error text of the database or
 * of a failing service reaches the browser.
 */

import 'server-only';

import { NextResponse } from 'next/server';

import { AuthError } from '@/lib/auth/errors';
import { OperationServiceError } from '@/lib/operation-service/client';

export function banJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

/**
 * A refusal of operation-service carries its code in `error` (order UB-3, deviation D2); a 504 is
 * an unknown outcome and passes through as such.
 */
export function banError(error: unknown, context: string): NextResponse {
  if (error instanceof AuthError) {
    return banJson(
      { error: error.message, code: error.code },
      error.statusCode
    );
  }
  if (error instanceof OperationServiceError && error.status < 500) {
    return banJson(
      {
        error: error.body.message ?? error.body.error ?? 'Request refused',
        code: error.body.error,
      },
      error.status
    );
  }
  console.error(`[user-ban] ${context} failed:`, error);
  if (error instanceof OperationServiceError) {
    return banJson(
      { error: 'The ban service did not answer' },
      error.status === 504 ? 504 : 502
    );
  }
  return banJson({ error: 'Something went wrong' }, 500);
}
