/**
 * Shared plumbing of the self-serve reseller routes (`app/api/reseller/**`, Milestone 5).
 *
 * Every route calls `requireReseller()` FIRST (before any other database access), answers
 * `Cache-Control: no-store`, derives the reseller from the session only, and maps errors to the
 * same fixed bodies as the admin console (a database message is never echoed). State-changing
 * routes inherit the central CSRF origin check of `proxy.ts` (`/api/**`).
 */

import 'server-only';

import { NextRequest, NextResponse } from 'next/server';

import { checkRateLimit } from '@/lib/rate-limit';
import { forwardWriteRequestToMoneyService } from '@/lib/money-service/write-routes';
import { reportRateRefusal } from '@/lib/security/user-ban/rate-refusal';

import {
  AdminApiError,
  adminJson,
  clientIp,
  handleAdminError,
  isMultipart,
  parseJsonBody,
  parseMultipart,
} from './admin-api';

export { AdminApiError, clientIp, isMultipart, parseJsonBody, parseMultipart };

/** A JSON answer that is never cached. */
export const portalJson = adminJson;

/** The answer for whatever a portal handler threw (logs the cause, never returns it). */
export function handlePortalError(error: unknown, where: string): NextResponse {
  return handleAdminError(error, where);
}

export interface PortalRateLimit {
  /** Redis key prefix, e.g. `reseller:video`. */
  prefix: string;
  limit: number;
  windowSeconds: number;
}

/**
 * One budget per reseller user and bucket. FAIL CLOSED: when the limiter itself is down the
 * request is refused (503), like the redeem throttle, because these routes write money-adjacent
 * records and store uploads.
 *
 * `account` is the signed-in user a refusal is reported for, where that is not what is counted;
 * null where the caller reports the refusal itself.
 */
export async function enforcePortalRateLimit(
  userId: string,
  budget: PortalRateLimit,
  account: string | null = userId
): Promise<void> {
  let result;
  try {
    result = await checkRateLimit(userId, {
      limit: budget.limit,
      windowSeconds: budget.windowSeconds,
      prefix: budget.prefix,
    });
  } catch {
    throw new AdminApiError(
      503,
      'RATE_LIMIT_UNAVAILABLE',
      'Please try again in a moment'
    );
  }
  if (!result.success) {
    if (account) await reportRateRefusal(account);
    throw new AdminApiError(
      429,
      'RATE_LIMITED',
      'Too many requests. Please wait before trying again',
      { retryAfter: result.reset }
    );
  }
}

export const PORTAL_BUDGETS = {
  // a customer saving or deleting their review of a reseller; not a reseller route
  review: { prefix: 'reseller:review', limit: 10, windowSeconds: 3600 },
  // the reseller replying to or reporting a review
  reviewReply: {
    prefix: 'reseller:review-reply',
    limit: 30,
    windowSeconds: 3600,
  },
  // a buyer's report of a suspect code (claim on redeem); not a reseller route
  codeReport: {
    prefix: 'reseller:code-report',
    limit: 5,
    windowSeconds: 3600,
  },
  // a buyer's payment slip and appeal on a problem case; not reseller routes
  caseSlip: { prefix: 'reseller:case-slip', limit: 5, windowSeconds: 3600 },
  caseAppeal: {
    prefix: 'reseller:case-appeal',
    limit: 5,
    windowSeconds: 3600,
  },
  checkout: { prefix: 'reseller:checkout', limit: 10, windowSeconds: 3600 },
  video: { prefix: 'reseller:video', limit: 20, windowSeconds: 3600 },
  bonusClaim: {
    prefix: 'reseller:bonus-claim',
    limit: 10,
    windowSeconds: 3600,
  },
  // View Bonus v2 M2: its own budget, so asking for an upload URL does not halve the claim budget
  bonusClaimUploadUrl: {
    prefix: 'reseller:bonus-claim-upload',
    limit: 20,
    windowSeconds: 3600,
  },
  usdtSubmit: {
    prefix: 'reseller:usdt-submit',
    limit: 10,
    windowSeconds: 3600,
  },
  // View Bonus v2 M3: connect, callback and disconnect share one budget
  youtube: { prefix: 'reseller:youtube', limit: 20, windowSeconds: 3600 },
  // View Bonus v2 M4: the identity check, saving the Wise recipient, and reading its bank fields
  payoutStepUp: {
    prefix: 'reseller:payout-step-up',
    limit: 20,
    windowSeconds: 3600,
  },
  wiseRecipient: {
    prefix: 'reseller:wise-recipient',
    limit: 10,
    windowSeconds: 3600,
  },
  wiseRequirements: {
    prefix: 'reseller:wise-requirements',
    limit: 60,
    windowSeconds: 3600,
  },
  reportSold: {
    prefix: 'reseller:report-sold',
    limit: 30,
    windowSeconds: 3600,
  },
} as const satisfies Record<string, PortalRateLimit>;

/** What money-service answers to `POST /v1/reseller/stripe-checkout`. */
export interface ForwardedCheckout {
  checkoutUrl: string;
  settlementId: string;
  reference: string;
}

/**
 * Forwards the VALIDATED body to money-service (no local fallback, the caller's own session token)
 * and refuses to hand a browser anything but an https Stripe URL.
 */
export async function forwardStripeCheckout(
  request: NextRequest,
  body: { codeIds: string[] }
): Promise<ForwardedCheckout> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const idempotencyKey = request.headers.get('Idempotency-Key');
  if (idempotencyKey) headers.set('Idempotency-Key', idempotencyKey);
  const forwarded = new NextRequest(request.url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const data = await forwardWriteRequestToMoneyService<ForwardedCheckout>(
    forwarded,
    '/v1/reseller/stripe-checkout'
  );
  if (!isStripeCheckoutUrl(data?.checkoutUrl)) {
    console.error('[reseller-portal] money-service returned a non-Stripe URL');
    throw new AdminApiError(
      502,
      'CHECKOUT_FAILED',
      'The payment page could not be created. Please try again.'
    );
  }
  return data;
}

/** True for an `https://` URL on stripe.com (`checkout.stripe.com`), nothing else. */
export function isStripeCheckoutUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'stripe.com' || url.hostname.endsWith('.stripe.com'))
    );
  } catch {
    return false;
  }
}
