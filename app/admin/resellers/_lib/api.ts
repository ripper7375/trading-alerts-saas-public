/**
 * Browser-side helpers of the Reseller admin console (Milestone 3). Admin pages carry English
 * text (no dictionary rows required); every call goes to `/api/admin/resellers/**`.
 */

import {
  PAYOUT_STEP_UP_HEADER,
  requestPayoutStepUp,
} from '@/app/admin/disbursement/batches/payout-step-up';
import { ICT_OFFSET_HOURS, ictDateOf } from '@/lib/reseller/cutoff';

export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  code: string | null;
}

export async function adminApi<T = Record<string, unknown>>(
  path: string,
  init: {
    method?: string;
    json?: unknown;
    form?: FormData;
    headers?: Record<string, string>;
  } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { ...(init.headers ?? {}) };
  let body: BodyInit | undefined;
  if (init.form) {
    body = init.form;
  } else if (init.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.json);
  }
  try {
    const response = await fetch(path, {
      method: init.method ?? (body ? 'POST' : 'GET'),
      headers,
      body,
      cache: 'no-store',
    });
    const data = (await response.json().catch(() => null)) as
      | (T & { error?: string; code?: string })
      | null;
    return {
      ok: response.ok,
      status: response.status,
      data: response.ok ? (data as T) : null,
      error: response.ok
        ? null
        : (data?.error ?? `Request failed (${response.status})`),
      code: response.ok ? null : (data?.code ?? null),
    };
  } catch {
    return {
      ok: false,
      status: 0,
      data: null,
      error: 'Network error',
      code: null,
    };
  }
}

/**
 * Trades a fresh authenticator code for a one-call step-up token and runs the privileged call with
 * it in `X-Payout-Step-Up`. A refused code or a refused call comes back as an `ApiResult`.
 */
export async function withStepUp<T = Record<string, unknown>>(
  code: string,
  path: string,
  json?: unknown,
  method: 'POST' | 'PATCH' = 'POST',
  headers: Record<string, string> = {}
): Promise<ApiResult<T>> {
  let token: string;
  try {
    token = await requestPayoutStepUp(code);
  } catch (error) {
    return {
      ok: false,
      status: 403,
      data: null,
      error:
        error instanceof Error
          ? error.message
          : 'Could not confirm your identity',
      code: 'STEP_UP_FAILED',
    };
  }
  return adminApi<T>(path, {
    method,
    ...(json === undefined ? {} : { json }),
    headers: { ...headers, [PAYOUT_STEP_UP_HEADER]: token },
  });
}

/** A fresh idempotency key is not needed for these calls; money-service dedupes by settlement state. */

export const fmtDate = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toISOString().slice(0, 10) : '-';

export const fmtDateTime = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
    : '-';

/** An activation batch as its Bangkok day, always the 10:00 ICT run. */
export const fmtBatch = (iso: string | null | undefined): string =>
  iso ? `${ictDateOf(new Date(iso))} 10:00 ICT` : '-';

/**
 * The value of a `datetime-local` field labelled UTC, as an instant. `new Date(value)` alone would
 * read it in the browser's own zone (7 hours early from Bangkok), so the zone is stated.
 */
export const utcInputToIso = (value: string): string =>
  new Date(`${value}Z`).toISOString();

/** An instant as Bangkok wall-clock time, `YYYY-MM-DD HH:mm`. */
export const ictDateTime = (iso: string): string =>
  new Date(Date.parse(iso) + ICT_OFFSET_HOURS * 3_600_000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 16);

export const usd = (value: string | number | null | undefined): string =>
  value === null || value === undefined || value === ''
    ? '-'
    : `$${Number(value).toFixed(2)}`;

export const STATUS_TONE: Record<string, string> = {
  DRAFT_SUBMITTED: 'bg-slate-100 text-slate-700',
  CHANGES_REQUESTED: 'bg-amber-100 text-amber-800',
  APPROVED: 'bg-green-100 text-green-800',
  PUBLISHED: 'bg-blue-100 text-blue-800',
  COMPLIANCE_STRIKE: 'bg-red-100 text-red-800',
  SUBMITTED: 'bg-amber-100 text-amber-800',
  UNDER_REVIEW: 'bg-orange-100 text-orange-800',
  BLOCKED: 'bg-red-100 text-red-800',
  STRONG: 'bg-green-100 text-green-800',
  REVIEW: 'bg-amber-100 text-amber-800',
  HOLD: 'bg-orange-100 text-orange-800',
  MATCHED_SETTLEMENT: 'bg-green-100 text-green-800',
  MATCHED_BONUS: 'bg-green-100 text-green-800',
  UNMATCHED_PERSONAL: 'bg-slate-100 text-slate-700',
  PAID: 'bg-green-100 text-green-800',
  ACTIVE: 'bg-green-100 text-green-800',
  CONFIRMED: 'bg-green-100 text-green-800',
  REDEEMED: 'bg-blue-100 text-blue-800',
  SCHEDULED: 'bg-blue-100 text-blue-800',
  PENDING_PAYMENT: 'bg-amber-100 text-amber-800',
  PENDING_VERIFICATION: 'bg-amber-100 text-amber-800',
  PENDING_ONBOARDING: 'bg-amber-100 text-amber-800',
  DRAFT: 'bg-slate-100 text-slate-700',
  NEW: 'bg-slate-100 text-slate-700',
  AWAITING_MANUAL_FUNDING: 'bg-amber-100 text-amber-800',
  FUNDED: 'bg-blue-100 text-blue-800',
  CANCELLED: 'bg-slate-200 text-slate-700',
  PENDING: 'bg-slate-100 text-slate-700',
  PROCESSING: 'bg-blue-100 text-blue-800',
  FAILED: 'bg-red-100 text-red-800',
  REVERSED: 'bg-red-100 text-red-800',
  NEEDS_REVIEW: 'bg-orange-100 text-orange-800',
  SUSPENDED: 'bg-orange-100 text-orange-800',
  EXPIRED: 'bg-slate-200 text-slate-700',
  REVOKED: 'bg-red-100 text-red-800',
  REJECTED: 'bg-red-100 text-red-800',
  REFUNDED: 'bg-red-100 text-red-800',
  TERMINATED: 'bg-red-100 text-red-800',
  TERMINATED_BREACH: 'bg-red-100 text-red-800',
  TERMINATED_CONVENIENCE: 'bg-slate-200 text-slate-700',
};
