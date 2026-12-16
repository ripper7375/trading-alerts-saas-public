/**
 * Browser-side helpers of the Reseller admin console (Milestone 3). Admin pages carry English
 * text (no dictionary rows required); every call goes to `/api/admin/resellers/**`.
 */

import {
  PAYOUT_STEP_UP_HEADER,
  requestPayoutStepUp,
} from '@/app/admin/disbursement/batches/payout-step-up';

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
  method: 'POST' | 'PATCH' = 'POST'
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
    headers: { [PAYOUT_STEP_UP_HEADER]: token },
  });
}

/** A fresh idempotency key is not needed for these calls; money-service dedupes by settlement state. */

export const fmtDate = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toISOString().slice(0, 10) : '-';

export const fmtDateTime = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
    : '-';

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
  PAID: 'bg-green-100 text-green-800',
  ACTIVE: 'bg-green-100 text-green-800',
  CONFIRMED: 'bg-green-100 text-green-800',
  REDEEMED: 'bg-blue-100 text-blue-800',
  SCHEDULED: 'bg-blue-100 text-blue-800',
  PENDING_PAYMENT: 'bg-amber-100 text-amber-800',
  PENDING_VERIFICATION: 'bg-amber-100 text-amber-800',
  PENDING_ONBOARDING: 'bg-amber-100 text-amber-800',
  DRAFT: 'bg-slate-100 text-slate-700',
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
