/**
 * Self-serve redemption of a reseller pass code (Reseller M2; design §5.3.C,
 * H-11, H-12, H-14, H-16, C-02, C-05, C-16).
 *
 * `redeemResellerCode` is the whole of `POST /api/reseller/redeem` after the
 * session check: the route only authenticates, reads the body and shapes the
 * answer.
 *
 * Phase 1 (root client, before the transaction; a refusal here never rolls back
 * a throttle counter or a FraudAlert):
 *   1. master switch: SystemConfig `reseller_program_enabled` AND the
 *      RESELLER_PROGRAM_ENABLED=false env kill switch, fail closed
 *   2. the account is active and not deleted
 *   3. the code is normalised and shape-checked (C-16)
 *   4. the failures-only throttle (fail closed when Redis is down)
 *   5. the code is looked up; a code that is not ACTIVE is a counted failure
 *
 * Phase 2 (one transaction, 10 s):
 *   `SELECT ... FOR UPDATE` on the User row serialises two redemptions by one
 *   user (H-11: it holds under PgBouncer transaction pooling, where an advisory
 *   session lock would not), then everything is re-read under that lock, the
 *   conflict guards run, the expiry is stacked, the code is claimed by an atomic
 *   `updateMany(ACTIVE -> REDEEMED)` (count must be 1), and the subscription,
 *   user, notification and audit rows are written.
 *
 * The e-mail goes out through the outbox (`RESELLER_CODE_REDEEMED`, M2b), written in
 * the same transaction as the redemption.
 *
 * Confidentiality (Agreement 8.2): the plan is written with `amountUsd = 0`; no
 * price, wholesale figure, creator identity or plaintext code is selected for
 * output, logged, put in a notification or in the audit log (the last four
 * characters of the code are kept for support).
 *
 * @module lib/reseller/redeem
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';

import { clearedPrepaidFields } from '@/lib/billing/prepaid';
import { prisma } from '@/lib/db/prisma';
import { currentExpiryOf, stackedExpiry } from '@/lib/dlocal/stacked-expiry';

import { normalizeResellerCode } from './code-generator';
import { getResellerSettings } from './config';
import {
  RedeemThrottleUnavailableError,
  type RedeemFailureKind,
  recordRedeemFailure,
  releaseRedeemAttempt,
  reserveRedeemAttempt,
} from './redeem-throttle';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const DAY_MS = 24 * 60 * 60 * 1000;

/** A customer never holds more than this much PRO from codes (D2). */
export const MAX_STACK_DAYS = 365;

/** The transaction budget (the lock wait is part of it). */
export const REDEEM_TRANSACTION_TIMEOUT_MS = 10_000;

export const REDEEM_STATUS = {
  RESELLER_PROGRAM_DISABLED: 503,
  RATE_LIMIT_UNAVAILABLE: 503,
  RATE_LIMITED: 429,
  ACCOUNT_INACTIVE: 403,
  CODE_INVALID: 404,
  CODE_NOT_ACTIVATED: 409,
  CODE_ALREADY_REDEEMED: 409,
  CODE_UNAVAILABLE: 410,
  SELF_REDEMPTION_FORBIDDEN: 403,
  LIVE_CARD_SUBSCRIPTION: 409,
  COMP_ACCOUNT_BLOCKED: 409,
  OTHER_PREPAID_PLAN_ACTIVE: 409,
  MAX_STACK_EXCEEDED: 409,
} as const;

export type RedeemErrorCode = keyof typeof REDEEM_STATUS;

export type RedeemResult =
  | {
      ok: true;
      tier: 'PRO';
      expiresAt: Date;
      durationDays: number;
      /** true when the days were added after a pass or a trial that was still running */
      stacked: boolean;
      /**
       * Days the customer still had (a running pass or trial), rounded up, that
       * the new days were added after; 0 when not stacked.
       */
      carriedDays: number;
    }
  | {
      ok: false;
      code: RedeemErrorCode;
      status: number;
      /** RATE_LIMITED: seconds until the window ends. */
      retryAfterSeconds?: number;
      /** MAX_STACK_EXCEEDED: the first moment the same code would fit. */
      earliestRedeemAt?: Date;
    };

export interface RedeemInput {
  userId: string;
  /** What the user typed, untrusted. Never logged. */
  rawCode: unknown;
  /** The client address (already read from the trusted proxy headers). */
  ip?: string | null;
  /** Two-letter country from the edge, or null. */
  country?: string | null;
  now?: Date;
}

function refuse(
  code: RedeemErrorCode,
  extra: Partial<Extract<RedeemResult, { ok: false }>> = {}
): RedeemResult {
  return { ok: false, code, status: REDEEM_STATUS[code], ...extra };
}

/** Failures that count as guessing, by the answer they produce. */
const FAILURE_KIND: Partial<Record<RedeemErrorCode, RedeemFailureKind>> = {
  CODE_INVALID: 'INVALID',
  CODE_NOT_ACTIVATED: 'NOT_ACTIVATED',
  CODE_UNAVAILABLE: 'UNAVAILABLE',
  CODE_ALREADY_REDEEMED: 'ALREADY_REDEEMED',
};

/** The answer for a code that is not ACTIVE. */
function refusalForStatus(status: string | null): RedeemResult {
  switch (status) {
    case 'PENDING_PAYMENT':
      return refuse('CODE_NOT_ACTIVATED');
    case 'REDEEMED':
      return refuse('CODE_ALREADY_REDEEMED');
    case 'REVOKED':
    case 'EXPIRED':
      return refuse('CODE_UNAVAILABLE');
    default:
      return refuse('CODE_INVALID');
  }
}

/** The tail kept for support and the audit trail: never the whole code. */
export function codeLast4(code: string): string {
  return code.slice(-4);
}

/** Statuses of a card subscription that is alive or owes money (H-12). */
const LIVE_CARD_STATUSES = ['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID'];
/** Providers whose plan is a prepaid purchase this code must not overwrite (H-14). */
const OTHER_PREPAID_PROVIDERS = ['BANK_TRANSFER', 'SKRILL', 'DLOCAL'];

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// REDEEM
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export async function redeemResellerCode(
  input: RedeemInput
): Promise<RedeemResult> {
  const now = input.now ?? new Date();

  // 1. Master switch, fail closed: a settings read that fails is "off".
  try {
    const settings = await getResellerSettings();
    if (!settings.effectiveEnabled) {
      return refuse('RESELLER_PROGRAM_DISABLED');
    }
  } catch {
    return refuse('RESELLER_PROGRAM_DISABLED');
  }

  // 2. The account must still be usable (a session can outlive a deletion).
  const account = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, isActive: true, deletedAt: true },
  });
  if (!account || account.isActive !== true || account.deletedAt !== null) {
    return refuse('ACCOUNT_INACTIVE');
  }

  // 3. + 4. Normalise, then count the attempt (reserve-first) before any lookup.
  const normalized = normalizeResellerCode(input.rawCode);

  let reservation;
  try {
    const verdict = await reserveRedeemAttempt({
      userId: input.userId,
      ip: input.ip ?? null,
    });
    reservation = verdict.reservation;
    if (verdict.blocked) {
      // The counters stay raised: a refused attempt is not given back.
      return refuse('RATE_LIMITED', {
        retryAfterSeconds: verdict.retryAfterSeconds,
      });
    }
  } catch (error) {
    if (error instanceof RedeemThrottleUnavailableError) {
      return refuse('RATE_LIMIT_UNAVAILABLE');
    }
    throw error;
  }

  const finish = async (result: RedeemResult): Promise<RedeemResult> => {
    const kind = result.ok ? undefined : FAILURE_KIND[result.code];
    if (kind) {
      // A guess: the reservation stays as the recorded failure.
      await recordRedeemFailure({
        userId: input.userId,
        ip: input.ip ?? null,
        kind,
        now,
      });
    } else {
      // A redemption, or a refusal that is not guessing (a live card, the
      // 365-day cap, a failure of ours): do not spend the failure budget on it.
      await releaseRedeemAttempt(reservation);
    }
    return result;
  };

  if (!normalized) return finish(refuse('CODE_INVALID'));

  // 5. Look the code up outside the transaction (a refusal must never be
  // rolled back together with the failure it caused).
  let found: { id: string; status: string } | null;
  try {
    found = await prisma.resellerCode.findUnique({
      where: { code: normalized },
      select: { id: true, status: true },
    });
  } catch (error) {
    await releaseRedeemAttempt(reservation);
    throw error;
  }
  if (!found) return finish(refuse('CODE_INVALID'));
  if (found.status !== 'ACTIVE') return finish(refusalForStatus(found.status));

  // Phase 2.
  let result: RedeemResult;
  try {
    result = await prisma.$transaction(
      (tx) => redeemInTransaction(tx, { ...input, now, codeId: found.id }),
      { timeout: REDEEM_TRANSACTION_TIMEOUT_MS }
    );
  } catch (error) {
    await releaseRedeemAttempt(reservation);
    throw error;
  }
  return finish(result);
}

type Tx = Prisma.TransactionClient;

async function redeemInTransaction(
  tx: Tx,
  input: RedeemInput & { now: Date; codeId: string }
): Promise<RedeemResult> {
  const { userId, now } = input;

  // H-11: the row lock that serialises this user's redemptions.
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;

  // Re-read everything under the lock.
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      isActive: true,
      deletedAt: true,
      trialStatus: true,
    },
  });
  if (!user || user.isActive !== true || user.deletedAt !== null) {
    return refuse('ACCOUNT_INACTIVE');
  }

  const code = await tx.resellerCode.findUnique({
    where: { id: input.codeId },
    select: {
      id: true,
      code: true,
      status: true,
      durationDays: true,
      resellerId: true,
      reseller: { select: { userId: true } },
    },
  });
  if (!code) return refuse('CODE_INVALID');
  // Taken by someone else between the look-up and the lock.
  if (code.status !== 'ACTIVE') return refusalForStatus(code.status);

  const subscription = await tx.subscription.findUnique({
    where: { userId },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      billingProvider: true,
      dLocalPaymentId: true,
      stripeSubscriptionId: true,
    },
  });
  const trial = await tx.trialGrant.findUnique({
    where: { userId },
    select: { endsAt: true },
  });

  // Eligibility and conflict guards. None of them is a guess, so none counts.
  if (code.reseller.userId === userId) {
    return refuse('SELF_REDEMPTION_FORBIDDEN');
  }

  const expiresAtMs = subscription?.expiresAt?.getTime() ?? null;
  if (
    subscription?.stripeSubscriptionId &&
    (LIVE_CARD_STATUSES.includes(subscription.status) ||
      (expiresAtMs !== null && expiresAtMs > now.getTime()))
  ) {
    return refuse('LIVE_CARD_SUBSCRIPTION');
  }

  if (
    subscription?.billingProvider === 'RESELLER_COMP' &&
    subscription.status === 'ACTIVE'
  ) {
    return refuse('COMP_ACCOUNT_BLOCKED');
  }

  // A prepaid plan that has run out (the downgrade job has not reached it yet)
  // is over; one with no end date is treated as running.
  const otherPrepaidActive =
    subscription?.status === 'ACTIVE' &&
    (Boolean(subscription.dLocalPaymentId) ||
      OTHER_PREPAID_PROVIDERS.includes(subscription.billingProvider ?? '')) &&
    (expiresAtMs === null || expiresAtMs > now.getTime());
  if (otherPrepaidActive) return refuse('OTHER_PREPAID_PLAN_ACTIVE');

  // Stacked expiry: max(now, trial end, running reseller pass) + duration.
  const passEnd = currentExpiryOf(
    subscription?.billingProvider === 'RESELLER_CODE' ? subscription : null
  );
  const trialEnd = trial?.endsAt ?? null;
  const base = new Date(
    Math.max(trialEnd?.getTime() ?? 0, passEnd?.getTime() ?? 0)
  );
  const newExpiresAt = stackedExpiry(base, code.durationDays, now.getTime());
  const stacked = base.getTime() > now.getTime();
  // Same rounding as a bank transfer's "days carried over" (lib/transfer/review.ts).
  const carriedDays = stacked
    ? Math.ceil((base.getTime() - now.getTime()) / DAY_MS)
    : 0;

  const ceiling = now.getTime() + MAX_STACK_DAYS * DAY_MS;
  if (newExpiresAt.getTime() > ceiling) {
    // The first moment this code fits under the cap.
    return refuse('MAX_STACK_EXCEEDED', {
      earliestRedeemAt: new Date(
        newExpiresAt.getTime() - MAX_STACK_DAYS * DAY_MS
      ),
    });
  }

  // The atomic claim: two requests for one code, or a revoke at the same time,
  // leave exactly one winner.
  const claimed = await tx.resellerCode.updateMany({
    where: { id: code.id, status: 'ACTIVE' },
    data: {
      status: 'REDEEMED',
      redeemedByUserId: userId,
      redeemedAt: now,
      redeemerCountry: input.country ?? null,
    },
  });
  if (claimed.count !== 1) return refuse('CODE_ALREADY_REDEEMED');

  // The plan. `amountUsd = 0` is what keeps the wholesale price off every
  // customer surface and out of MRR; the Stripe columns are cleared so no
  // leftover card state reads as live.
  const plan = {
    ...clearedPrepaidFields(),
    status: 'ACTIVE' as const,
    planType: 'MONTHLY',
    amountUsd: 0,
    billingProvider: 'RESELLER_CODE',
    prepaidReference: code.code,
    expiresAt: newExpiresAt,
    renewalReminderSent: false,
    stripeSubscriptionId: null,
    stripePriceId: null,
    stripeCurrentPeriodEnd: null,
    stripeScheduleId: null,
    cancelAtPeriodEnd: false,
    cancelRequestedAt: null,
    cancellationReason: null,
    pendingPlanType: null,
    pendingPlanEffectiveAt: null,
  };
  const row = await tx.subscription.upsert({
    where: { userId },
    update: plan,
    create: { userId, ...plan },
    select: { id: true },
  });

  await tx.resellerCode.update({
    where: { id: code.id },
    data: { subscriptionId: row.id },
  });

  await tx.user.update({
    where: { id: userId },
    data: {
      tier: 'PRO',
      hasUsedFreeTrial: true,
      // An active no-card trial is converted: the expiry job leaves it alone.
      ...(user.trialStatus === 'ACTIVE' && {
        trialStatus: 'CONVERTED' as const,
        trialConvertedAt: now,
      }),
    },
  });

  // English in-app notice only: no price, no code.
  await tx.notification.create({
    data: {
      userId,
      type: 'SUBSCRIPTION',
      title: 'PRO pass activated',
      body:
        carriedDays > 0
          ? `Your PRO pass is active until ${newExpiresAt.toISOString().slice(0, 16).replace('T', ' ')} UTC. The days you still had were kept: ${carriedDays}. Your new pass starts after them.`
          : `Your PRO pass is active until ${newExpiresAt.toISOString().slice(0, 10)}.`,
      priority: 'HIGH',
      link: '/settings/billing',
    },
  });

  await tx.resellerAuditLog.create({
    data: {
      resellerId: code.resellerId,
      actorId: userId,
      actorRole: 'USER',
      action: 'CODE_REDEEMED',
      entityType: 'ResellerCode',
      entityId: code.id,
      ipAddress: input.ip ?? null,
      metadata: {
        codeLast4: codeLast4(code.code),
        redeemerCountry: input.country ?? null,
      },
    },
  });

  // The localized "pass activated" e-mail (Reseller M2b), sent by
  // operation-service from this outbox row. DEPLOY ORDER: operation-service must
  // be live with the RESELLER_CODE_REDEEMED consumer before any such row exists
  // in production; until then the program stays dark (`reseller_program_enabled`
  // = false), so none is produced. The payload holds no price and no code.
  await tx.outboxEvent.create({
    data: {
      aggregateType: 'User',
      aggregateId: userId,
      eventType: 'RESELLER_CODE_REDEEMED',
      payload: {
        expiresAt: newExpiresAt.toISOString(),
        durationDays: code.durationDays,
        codeLast4: codeLast4(code.code),
      },
    },
  });

  return {
    ok: true,
    tier: 'PRO',
    expiresAt: newExpiresAt,
    durationDays: code.durationDays,
    stacked,
    carriedDays,
  };
}
