/**
 * Shared plumbing of the `/api/admin/resellers/**` routes (Milestone 3).
 *
 * Every route calls `requireAdmin()` FIRST (before any database access), answers with
 * `Cache-Control: no-store`, and maps errors to a fixed body (a database message is never echoed).
 * The four privileged routes (payout reveal, settlement confirm / refund, breach termination)
 * validate their body with zod and forward to money-service through `forwardPrivileged`, which has
 * no local fallback: money-service owns the transaction and the Step-Up check (design H-09).
 */

import { NextRequest, NextResponse } from 'next/server';
import { ZodError, type ZodTypeAny, type z } from 'zod';

import { AuthError } from '@/lib/auth/errors';
import { requireAdmin } from '@/lib/auth/session';
import {
  MoneyServiceError,
  forwardWriteRequestToMoneyService,
} from '@/lib/money-service/write-routes';
import {
  ResellerPricingUnsetError,
  resellerPricingUnsetBody,
} from '@/lib/reseller/config';

export const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export { requireAdmin };

/** A JSON answer that is never cached. */
export function adminJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export function adminError(
  status: number,
  code: string,
  error: string,
  extra: Record<string, unknown> = {}
): NextResponse {
  return adminJson({ error, code, ...extra }, status);
}

/** A thrown refusal a handler raises on purpose (mapped by `handleAdminError`). */
export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'AdminApiError';
  }
}

interface PrismaLikeError {
  code?: string;
  meta?: { target?: unknown };
}

/** The answer for whatever a route handler threw. Logs the cause; never returns it. */
export function handleAdminError(error: unknown, where: string): NextResponse {
  if (error instanceof AuthError) {
    return adminError(error.statusCode, error.code, error.message);
  }
  if (error instanceof AdminApiError) {
    return adminError(error.status, error.code, error.message, error.extra);
  }
  if (error instanceof ResellerPricingUnsetError) {
    return adminJson(resellerPricingUnsetBody(error), 503);
  }
  if (error instanceof MoneyServiceError) {
    return adminJson(error.body, error.status);
  }
  if (error instanceof ZodError) {
    return adminError(400, 'INVALID_INPUT', 'Invalid request', {
      issues: error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
  }
  const prismaError = error as PrismaLikeError;
  if (prismaError?.code === 'P2002') {
    return adminError(409, 'DUPLICATE', 'That record already exists');
  }
  if (prismaError?.code === 'P2025') {
    return adminError(404, 'NOT_FOUND', 'Record not found');
  }
  console.error(`[${where}] error:`, error);
  return adminError(500, 'INTERNAL_ERROR', 'Something went wrong');
}

/** Parses a JSON body with `schema`, or throws a 400 `AdminApiError`. */
export async function parseJsonBody<S extends ZodTypeAny>(
  request: Request,
  schema: S
): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new AdminApiError(400, 'INVALID_INPUT', 'Invalid request body');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw parsed.error;
  return parsed.data;
}

/** A multipart request's text fields and its (optional) file, size-checked by the caller. */
export interface ParsedForm {
  fields: Record<string, string>;
  file: { bytes: Uint8Array; name: string; type: string } | null;
}

/** The hard cap on a request body this layer will buffer for an upload (4 MB file + fields). */
const MAX_UPLOAD_REQUEST_BYTES = 5 * 1024 * 1024;

export async function parseMultipart(request: Request): Promise<ParsedForm> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(length) && length > MAX_UPLOAD_REQUEST_BYTES) {
    throw new AdminApiError(413, 'FILE_TOO_LARGE', 'The upload is too large');
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new AdminApiError(400, 'INVALID_INPUT', 'Invalid form data');
  }
  const fields: Record<string, string> = {};
  let file: ParsedForm['file'] = null;
  for (const [name, value] of form.entries()) {
    if (typeof value === 'string') {
      fields[name] = value;
    } else if (name === 'file' && value.size > 0) {
      if (value.size > MAX_UPLOAD_REQUEST_BYTES) {
        throw new AdminApiError(
          413,
          'FILE_TOO_LARGE',
          'The upload is too large'
        );
      }
      file = {
        bytes: new Uint8Array(await value.arrayBuffer()),
        name: value.name,
        type: value.type,
      };
    }
  }
  return { fields, file };
}

export function isMultipart(request: Request): boolean {
  return (request.headers.get('content-type') ?? '')
    .toLowerCase()
    .startsWith('multipart/form-data');
}

/**
 * Forwards a privileged call to money-service with the admin's `X-Payout-Step-Up` token and the
 * client's `Idempotency-Key`, sending the VALIDATED body (never the raw one). There is no local
 * fallback: if money-service cannot be reached the admin gets its error and nothing is changed.
 */
export async function forwardPrivileged(
  request: NextRequest,
  path: string,
  body: unknown,
  /** Shapes money-service's answer before it goes to the browser. */
  present?: (data: unknown) => unknown
): Promise<NextResponse> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  for (const name of ['X-Payout-Step-Up', 'Idempotency-Key']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const forwarded = new NextRequest(request.url, {
    method: 'POST',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await forwardWriteRequestToMoneyService<unknown>(
    forwarded,
    path,
    { forwardHeaders: ['X-Payout-Step-Up'] }
  );
  return adminJson(present ? present(data) : data);
}

/** The client address for an audit row (`x-forwarded-for` first hop), or null. */
export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  return first ? first.slice(0, 64) : null;
}

export const PAGE_SIZE_MAX = 50;

export function parsePaging(url: URL): { page: number; pageSize: number } {
  const page = Math.max(
    1,
    Number.parseInt(url.searchParams.get('page') ?? '1', 10) || 1
  );
  const rawSize =
    Number.parseInt(url.searchParams.get('pageSize') ?? '25', 10) || 25;
  return { page, pageSize: Math.min(Math.max(1, rawSize), PAGE_SIZE_MAX) };
}
