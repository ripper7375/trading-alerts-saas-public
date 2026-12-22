/**
 * Error answer of the `/api/admin/sample-codes/**` routes. Known refusals go through the shared
 * admin handler; anything else is logged with every code removed, because a database error can
 * quote the row it failed on.
 *
 * @module lib/sample-code/route-helpers
 */

import 'server-only';

import type { NextResponse } from 'next/server';
import { ZodError } from 'zod';

import { AuthError } from '@/lib/auth/errors';
import {
  AdminApiError,
  adminError,
  handleAdminError,
} from '@/lib/reseller/admin-api';

import { redactCodes } from './code-generator';

export function handleSampleCodeError(
  error: unknown,
  where: string
): NextResponse {
  const code = (error as { code?: unknown } | null)?.code;
  if (
    error instanceof AuthError ||
    error instanceof AdminApiError ||
    error instanceof ZodError ||
    code === 'P2002' ||
    code === 'P2025'
  ) {
    return handleAdminError(error, where);
  }
  console.error(
    `[${where}] error:`,
    redactCodes(
      error instanceof Error
        ? `${error.name}: ${error.message}\n${error.stack ?? ''}`
        : String(error)
    )
  );
  return adminError(500, 'INTERNAL_ERROR', 'Something went wrong');
}
