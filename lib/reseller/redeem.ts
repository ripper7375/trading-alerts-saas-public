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
 * Claim on redeem (`reseller_claim_enabled`): an unfunded code is registered to the buyer instead
 * of refused. It starts the remittance window, nobody else can redeem it, and it is redeemed for
 * the claimant once the payment is confirmed (`lib/reseller/activation.ts`).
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
  openCase,
  openCaseForHeldCode,
  resolveCasesOnRedemption,
} from './problem-cases';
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
  CODE_CLAIMED_BY_ANOTHER: 409,
  TOO_MANY_WAITING: 409,
} as const;

export type RedeemErrorCode = keyof typeof REDEEM_STATUS;

export type RedeemResult =
  | {
      ok: true;
      waiting?: false;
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
      /** The code's reseller. For the server only: never serialized. */
      resellerId: string;
    }
  /** The code is registered to this buyer and waits for the reseller's payment. */
  | { ok: true; waiting: true; codeId: string; resellerId: string }
  | {
      ok: false;
      code: RedeemErrorCode;
      status: number;
      /** RATE_LIMITED: seconds until the window ends. */
      retryAfterSeconds?: number;
      /** MAX_STACK_EXCEEDED: the first moment the same code would fit. */
      earliestRedeemAt?: Date;
      /** A genuine code and its reseller. For the server only: never serialized. */
      codeId?: string;
      resellerId?: string;
      /** CODE_ALREADY_REDEEMED by this same account. */
      mine?: boolean;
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

export function refuseRedeem(
  code: RedeemErrorCode,
  extra: Partial<Extract<RedeemResult, { ok: false }>> = {}
): RedeemResult {
  return refuse(code, extra);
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
  CODE_CLAIMED_BY_ANOTHER: 'ALREADY_REDEEMED',
};

/** A genuine code, as named in an answer about it. */
type Genuine = { codeId: string; resellerId: string };

/** The answer for a genuine code that is not ACTIVE. */
function refusalForStatus(status: string, genuine: Genuine): RedeemResult {
  switch (status) {
    case 'PENDING_PAYMENT':
      return refuse('CODE_NOT_ACTIVATED', genuine);
    case 'REDEEMED':
      return refuse('CODE_ALREADY_REDEEMED', genuine);
    case 'REVOKED':
    case 'EXPIRED':
      return refuse('CODE_UNAVAILABLE', genuine);
    default:
      return refuse('CODE_INVALID');
  }
}

/** Whether a code is registered to an account other than this one. */
const claimedByAnother = (
  claimedByUserId: string | null | undefined,
  userId: string
): boolean => Boolean(claimedByUserId) && claimedByUserId !== userId;

/** The tail kept for support and the audit trail: never the whole code. */
export function codeLast4(code: string): string {
  return code.slice(-4);
}

/** Statuses of a card subscription that is alive or owes money (H-12). */
const LIVE_CARD_STATUSES = ['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID'];
/** Providers whose plan is a prepaid purchase this code must not overwrite (H-14). */
const OTHER_PREPAID_PROVIDERS = [
  'BANK_TRANSFER',
  'SKRILL',
  'DLOCAL',
  'REMITTANCE_AGENT',
];

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// REDEEM
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Counts the attempt (reserve-first) before any look-up, for reseller and DavinTrade codes alike.
 * `finish` keeps the reservation for a wrong guess and gives it back otherwise; `release` gives it
 * back after a failure of ours.
 */
export async function startRedeemAttempt(
  input: { userId: string; ip?: string | null },
  now: Date
): Promise<
  | { refused: RedeemResult }
  | {
      finish: (result: RedeemResult) => Promise<RedeemResult>;
      release: () => Promise<void>;
    }
> {
  let reservation: Awaited<
    ReturnType<typeof reserveRedeemAttempt>
  >['reservation'];
  try {
    const verdict = await reserveRedeemAttempt({
      userId: input.userId,
      ip: input.ip ?? null,
    });
    reservation = verdict.reservation;
    if (verdict.blocked) {
      // The counters stay raised: a refused attempt is not given back.
      return {
        refused: refuse('RATE_LIMITED', {
          retryAfterSeconds: verdict.retryAfterSeconds,
        }),
      };
    }
  } catch (error) {
    if (error instanceof RedeemThrottleUnavailableError) {
      return { refused: refuse('RATE_LIMIT_UNAVAILABLE') };
    }
    throw error;
  }

  const release = async (): Promise<void> => {
    await releaseRedeemAttempt(reservation);
  };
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
      await release();
    }
    return result;
  };
  return { finish, release };
}

export async function redeemResellerCode(
  input: RedeemInput
): Promise<RedeemResult> {
  const now = input.now ?? new Date();

  // 1. Master switch, fail closed: a settings read that fails is "off".
  let claiming: boolean;
  let maxWaiting: number;
  try {
    const settings = await getResellerSettings();
    if (!settings.effectiveEnabled) {
      return refuse('RESELLER_PROGRAM_DISABLED');
    }
    claiming = settings.settings?.claimEnabled.value === true;
    maxWaiting = settings.settings?.buyerMaxWaitingClaims.value ?? 0;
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

  const attempt = await startRedeemAttempt(input, now);
  if ('refused' in attempt) return attempt.refused;
  const { finish, release } = attempt;

  if (!normalized) return finish(refuse('CODE_INVALID'));

  // 5. Look the code up outside the transaction (a refusal must never be
  // rolled back together with the failure it caused).
  let found: {
    id: string;
    status: string;
    resellerId: string;
    claimedByUserId: string | null;
    redeemedByUserId: string | null;
  } | null;
  try {
    found = await prisma.resellerCode.findUnique({
      where: { code: normalized },
      select: {
        id: true,
        status: true,
        resellerId: true,
        claimedByUserId: true,
        redeemedByUserId: true,
      },
    });
  } catch (error) {
    await release();
    throw error;
  }
  if (!found) return finish(refuse('CODE_INVALID'));
  const genuine = { codeId: found.id, resellerId: found.resellerId };

  const open = found.status === 'PENDING_PAYMENT' || found.status === 'ACTIVE';
  if (open && claimedByAnother(found.claimedByUserId, input.userId)) {
    return finish(refuse('CODE_CLAIMED_BY_ANOTHER', genuine));
  }
  if (found.status === 'PENDING_PAYMENT') {
    // Already registered to this buyer: nothing to write, and not a guess.
    if (found.claimedByUserId === input.userId) {
      if (claiming) await reopenHeldCase(input.userId, found.id, now);
      return finish({ ok: true, waiting: true, ...genuine });
    }
    if (!claiming) {
      return finish(refusalForStatus(found.status, genuine));
    }
  } else if (found.status !== 'ACTIVE') {
    const refusal = refusalForStatus(found.status, genuine);
    return finish(
      !refusal.ok &&
        found.status === 'REDEEMED' &&
        found.redeemedByUserId === input.userId
        ? { ...refusal, mine: true }
        : refusal
    );
  }

  // Phase 2.
  const phaseTwo = { ...input, now, codeId: found.id };
  const unfunded = found.status === 'PENDING_PAYMENT';
  let result: RedeemResult;
  try {
    result = await prisma.$transaction(
      (tx) =>
        unfunded
          ? claimInTransaction(tx, { ...phaseTwo, maxWaiting })
          : redeemInTransaction(tx, phaseTwo),
      { timeout: REDEEM_TRANSACTION_TIMEOUT_MS }
    );
  } catch (error) {
    await release();
    throw error;
  }
  return finish(result);
}

/** Best effort: the answer about a registered code never depends on its problem case. */
async function reopenHeldCase(
  buyerUserId: string,
  codeId: string,
  now: Date
): Promise<void> {
  try {
    await prisma.$transaction((tx) =>
      openCaseForHeldCode(tx, { buyerUserId, codeId, now })
    );
  } catch (error) {
    console.error(
      '[Reseller] problem case not opened:',
      error instanceof Error ? error.name : 'unknown error'
    );
  }
}

type Tx = Prisma.TransactionClient;

type Eligibility =
  | { ok: false; refusal: RedeemResult }
  | {
      ok: true;
      newExpiresAt: Date;
      /** Days still left on a trial or pass that the new days are added after. */
      carriedDays: number;
    };

/**
 * The conflict guards and the stacked expiry, shared by a redemption and a claim (so nobody holds
 * a claim that could not apply). None of these is a guess.
 */
export async function loadEligibility(
  tx: Tx,
  input: {
    userId: string;
    /** The reseller's own account, which may not use its code; null for a DavinTrade code. */
    resellerUserId: string | null;
    durationDays: number;
    now: Date;
  }
): Promise<Eligibility> {
  const { userId, now } = input;
  const no = (
    code: RedeemErrorCode,
    extra: Partial<Extract<RedeemResult, { ok: false }>> = {}
  ): Eligibility => ({ ok: false, refusal: refuse(code, extra) });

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

  if (input.resellerUserId === userId) {
    return no('SELF_REDEMPTION_FORBIDDEN');
  }

  const expiresAtMs = subscription?.expiresAt?.getTime() ?? null;
  if (
    subscription?.stripeSubscriptionId &&
    (LIVE_CARD_STATUSES.includes(subscription.status) ||
      (expiresAtMs !== null && expiresAtMs > now.getTime()))
  ) {
    return no('LIVE_CARD_SUBSCRIPTION');
  }

  if (
    subscription?.billingProvider === 'RESELLER_COMP' &&
    subscription.status === 'ACTIVE'
  ) {
    return no('COMP_ACCOUNT_BLOCKED');
  }

  // A prepaid plan that has run out (the downgrade job has not reached it yet)
  // is over; one with no end date is treated as running.
  const otherPrepaidActive =
    subscription?.status === 'ACTIVE' &&
    (Boolean(subscription.dLocalPaymentId) ||
      OTHER_PREPAID_PROVIDERS.includes(subscription.billingProvider ?? '')) &&
    (expiresAtMs === null || expiresAtMs > now.getTime());
  if (otherPrepaidActive) return no('OTHER_PREPAID_PLAN_ACTIVE');

  // Stacked expiry: max(now, trial end, running reseller pass) + duration.
  const passEnd = currentExpiryOf(
    subscription?.billingProvider === 'RESELLER_CODE' ? subscription : null
  );
  const trialEnd = trial?.endsAt ?? null;
  const base = new Date(
    Math.max(trialEnd?.getTime() ?? 0, passEnd?.getTime() ?? 0)
  );
  const newExpiresAt = stackedExpiry(base, input.durationDays, now.getTime());
  // Same rounding as a bank transfer's "days carried over" (lib/transfer/review.ts).
  const carriedDays =
    base.getTime() > now.getTime()
      ? Math.ceil((base.getTime() - now.getTime()) / DAY_MS)
      : 0;

  if (newExpiresAt.getTime() > now.getTime() + MAX_STACK_DAYS * DAY_MS) {
    // The first moment this code fits under the cap.
    return no('MAX_STACK_EXCEEDED', {
      earliestRedeemAt: new Date(
        newExpiresAt.getTime() - MAX_STACK_DAYS * DAY_MS
      ),
    });
  }
  return { ok: true, newExpiresAt, carriedDays };
}

/**
 * Registers an unfunded code to the buyer. Nothing is granted: it records who is waiting, starts
 * the reseller's remittance window and tells the reseller.
 */
async function claimInTransaction(
  tx: Tx,
  input: RedeemInput & { now: Date; codeId: string; maxWaiting: number }
): Promise<RedeemResult> {
  const { userId, now, codeId } = input;

  // The same row lock as a redemption: the waiting limit holds under concurrency.
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true, deletedAt: true },
  });
  if (!user || user.isActive !== true || user.deletedAt !== null) {
    return refuse('ACCOUNT_INACTIVE');
  }

  const read = () =>
    tx.resellerCode.findUnique({
      where: { id: codeId },
      select: {
        id: true,
        code: true,
        sequenceLabel: true,
        status: true,
        durationDays: true,
        resellerId: true,
        claimedByUserId: true,
        settlementId: true,
        pendingExpiresAt: true,
        reseller: {
          select: { userId: true, status: true, partnerHandle: true },
        },
        contract: {
          select: { status: true, endDate: true, remittanceSlaHours: true },
        },
      },
    });
  const code = await read();
  if (!code) return refuse('CODE_INVALID');
  const { resellerId } = code;
  const genuine = { codeId, resellerId };
  const waiting: RedeemResult = { ok: true, waiting: true, ...genuine };
  if (code.claimedByUserId === userId) return waiting;
  if (claimedByAnother(code.claimedByUserId, userId)) {
    return refuse('CODE_CLAIMED_BY_ANOTHER', genuine);
  }
  // Paid between the look-up and the lock: redeem it.
  if (code.status === 'ACTIVE') return redeemInTransaction(tx, input);
  if (code.status !== 'PENDING_PAYMENT') {
    return refusalForStatus(code.status, genuine);
  }
  if (
    code.reseller.userId !== userId &&
    (code.reseller.status !== 'ACTIVE' ||
      code.contract.status !== 'ACTIVE' ||
      code.contract.endDate.getTime() <= now.getTime())
  ) {
    return refuse('CODE_UNAVAILABLE', genuine);
  }
  // A code on a payment is in flight; an unbound one past its deadline can never be paid for.
  if (
    code.settlementId === null &&
    code.pendingExpiresAt.getTime() <= now.getTime()
  ) {
    return refuse('CODE_UNAVAILABLE', genuine);
  }

  const eligibility = await loadEligibility(tx, {
    userId,
    resellerUserId: code.reseller.userId,
    durationDays: code.durationDays,
    now,
  });
  if (!eligibility.ok) return eligibility.refusal;

  const waitingCount = await tx.resellerCode.count({
    where: {
      claimedByUserId: userId,
      status: { in: ['PENDING_PAYMENT', 'ACTIVE'] },
    },
  });
  if (waitingCount >= input.maxWaiting) return refuse('TOO_MANY_WAITING');

  const claimed = await tx.resellerCode.updateMany({
    where: { id: codeId, status: 'PENDING_PAYMENT', claimedByUserId: null },
    data: {
      claimedByUserId: userId,
      claimedAt: now,
      claimedCountry: input.country ?? null,
    },
  });
  if (claimed.count !== 1) {
    // Someone else won, or the code moved on: say which.
    const again = await read();
    if (again?.claimedByUserId === userId) return waiting;
    if (claimedByAnother(again?.claimedByUserId, userId)) {
      return refuse('CODE_CLAIMED_BY_ANOTHER', genuine);
    }
    return again?.status === 'ACTIVE'
      ? redeemInTransaction(tx, input)
      : refusalForStatus(again?.status ?? '', genuine);
  }

  // A buyer holding the code is a sale: the contract's remittance window starts.
  await tx.resellerCode.updateMany({
    where: { id: codeId, soldReportedAt: null },
    data: { soldReportedAt: now },
  });
  await tx.resellerAuditLog.create({
    data: {
      resellerId,
      actorId: userId,
      actorRole: 'USER',
      action: 'CODE_CLAIMED',
      entityType: 'ResellerCode',
      entityId: codeId,
      ipAddress: input.ip ?? null,
      metadata: {
        codeLast4: codeLast4(code.code),
        redeemerCountry: input.country ?? null,
      },
    },
  });
  await tx.outboxEvent.create({
    data: {
      aggregateType: 'User',
      aggregateId: code.reseller.userId,
      eventType: 'RESELLER_CUSTOMER_WAITING',
      payload: { sequenceLabel: code.sequenceLabel },
    },
  });
  // The buyer's way out if the payment never comes: its appeal date starts now.
  await openCase(tx, {
    buyerUserId: userId,
    resellerId,
    kind: 'LOCKED',
    codeId,
    codeLast4: codeLast4(code.code),
    handle: code.reseller.partnerHandle,
    remittanceSlaHours: code.contract.remittanceSlaHours,
    now,
  });
  return waiting;
}

/**
 * What a redeemed code gives: the plan, the tier, the in-app notice and the e-mail. Shared by a
 * reseller code and a DavinTrade replacement code; the caller has already claimed its own code and
 * passed the eligibility checks in the same transaction.
 */
export async function grantResellerPass(
  tx: Tx,
  input: {
    userId: string;
    trialStatus: string | null;
    newExpiresAt: Date;
    carriedDays: number;
    /** The full code, kept as the subscription's prepaid reference. */
    reference: string;
    durationDays: number;
    now: Date;
  }
): Promise<{ subscriptionId: string }> {
  const { userId, newExpiresAt, carriedDays, now } = input;

  // The plan. `amountUsd = 0` is what keeps the wholesale price off every
  // customer surface and out of MRR; the Stripe columns are cleared so no
  // leftover card state reads as live.
  const plan = {
    ...clearedPrepaidFields(),
    status: 'ACTIVE' as const,
    planType: 'MONTHLY',
    amountUsd: 0,
    billingProvider: 'RESELLER_CODE',
    prepaidReference: input.reference,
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

  await tx.user.update({
    where: { id: userId },
    data: {
      tier: 'PRO',
      hasUsedFreeTrial: true,
      // An active no-card trial is converted: the expiry job leaves it alone.
      ...(input.trialStatus === 'ACTIVE' && {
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
        durationDays: input.durationDays,
        codeLast4: codeLast4(input.reference),
      },
    },
  });

  return { subscriptionId: row.id };
}

/** The redemption of an ACTIVE code, also used to activate a claim. */
export async function redeemInTransaction(
  tx: Tx,
  input: RedeemInput & {
    now: Date;
    codeId: string;
    /** Activation: redeem only while the claim is still this account's. */
    claimantOnly?: boolean;
  }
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
      claimedByUserId: true,
      reseller: { select: { userId: true } },
    },
  });
  if (!code) return refuse('CODE_INVALID');
  const genuine = { codeId: code.id, resellerId: code.resellerId };
  // Taken by someone else between the look-up and the lock.
  if (code.status !== 'ACTIVE') {
    return refusalForStatus(code.status, genuine);
  }
  // An admin may release a claim while its activation is under way.
  if (input.claimantOnly && code.claimedByUserId !== userId) {
    return refuse('CODE_ALREADY_REDEEMED');
  }
  if (claimedByAnother(code.claimedByUserId, userId)) {
    return refuse('CODE_CLAIMED_BY_ANOTHER', genuine);
  }

  const eligibility = await loadEligibility(tx, {
    userId,
    resellerUserId: code.reseller.userId,
    durationDays: code.durationDays,
    now,
  });
  if (!eligibility.ok) return eligibility.refusal;
  const { newExpiresAt, carriedDays } = eligibility;

  // The atomic claim: two requests for one code, or a revoke at the same time,
  // leave exactly one winner.
  const claimed = await tx.resellerCode.updateMany({
    where: {
      id: code.id,
      status: 'ACTIVE',
      ...(input.claimantOnly
        ? { claimedByUserId: userId }
        : { OR: [{ claimedByUserId: null }, { claimedByUserId: userId }] }),
    },
    data: {
      status: 'REDEEMED',
      redeemedByUserId: userId,
      redeemedAt: now,
      redeemerCountry: input.country ?? null,
    },
  });
  if (claimed.count !== 1) return refuse('CODE_ALREADY_REDEEMED', genuine);

  const { subscriptionId } = await grantResellerPass(tx, {
    userId,
    trialStatus: user.trialStatus,
    newExpiresAt,
    carriedDays,
    reference: code.code,
    durationDays: code.durationDays,
    now,
  });

  await tx.resellerCode.update({
    where: { id: code.id },
    data: { subscriptionId },
  });

  // A working code from this reseller settles the buyer's open problem with them.
  await resolveCasesOnRedemption(tx, {
    buyerUserId: userId,
    resellerId: code.resellerId,
    codeId: code.id,
    now,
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

  return {
    ok: true,
    tier: 'PRO',
    expiresAt: newExpiresAt,
    durationDays: code.durationDays,
    stacked: carriedDays > 0,
    carriedDays,
    resellerId: code.resellerId,
  };
}
