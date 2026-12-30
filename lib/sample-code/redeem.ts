/**
 * Redemption of a free sample code (`FREE-<TAG>-<10>`): 7 days of PRO with no
 * card and no payment (blueprint §7.2-§7.3, Milestone 2).
 *
 * Before the transaction (a refusal here never rolls back a throttle counter):
 *   1. program switch AND a usable `TRIAL_IDENTITY_HMAC_KEY`, fail closed
 *   -  the person agreed to the device and network collection (`consent.ts`);
 *      without it nothing is counted, looked up or written
 *   2. the account is active and not deleted
 *   3. the code is normalised; an attempt is reserved on the SAME throttle as the
 *      reseller codes, so switching code type does not double the guesses
 *   4. the code is looked up; a code that is not redeemable is a counted failure
 *
 * In one transaction (10 s): the User row is locked, everything is re-read, the
 * guards run, the code is claimed and the trial is written. Every refusal inside
 * the transaction THROWS, so nothing written before it survives and the code
 * stays ACTIVE.
 *
 * Rules that keep the upgrade guardrails true (blueprint §8.1): NO `Subscription`
 * row is ever written, an account with any `Subscription` row (dead ones
 * included) is refused, and both halves of a trial are written (the `User`
 * columns and a `TrialGrant` ending at the same moment).
 *
 * Privacy: the e-mail address, the client address and the device cookie are only
 * ever stored as keyed hashes; neither they nor the code are logged.
 *
 * Link check (off by default, `sample_code_link_check_*`): while it collects,
 * a redemption also stores a keyed hash of the browser's trait digest, the
 * operating-system family and a keyed hash of the client's network
 * (`device-traits.ts`). A sample strongly linked to another account's is
 * recorded as a fraud alert and, when enforced, refused. It never acts on an
 * account.
 *
 * @module lib/sample-code/redeem
 */

import 'server-only';

import { createHmac } from 'crypto';

import type { Prisma } from '.prisma/non-market-client';

import { heldPlanKindOf, runningTrialEndOf } from '@/lib/billing/held-plan';
import { prisma } from '@/lib/db/prisma';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';
import {
  RedeemThrottleUnavailableError,
  type RedeemFailureKind,
  ipThrottleKey,
  recordRedeemFailure,
  releaseRedeemAttempt,
  reserveRedeemAttempt,
} from '@/lib/reseller/redeem-throttle';
import { hashIdentity } from '@/lib/trial/identity-hash';

import { normalizeSampleCode } from './code-generator';
import {
  type ResolvedSampleCodeSettings,
  getSampleCodeSettings,
} from './config';
import { SAMPLE_CONSENT_VERSION } from './consent';
import {
  type OsFamily,
  osFamilyOf,
  readDeviceTraits,
  sampleFpHash,
  sampleIpPrefixHash,
} from './device-traits';
import { isSampleEligibleEmail } from './email-gate';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES AND CONSTANTS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const DAY_MS = 24 * 60 * 60 * 1000;

/** The transaction budget (the lock waits are part of it). */
export const SAMPLE_REDEEM_TRANSACTION_TIMEOUT_MS = 10_000;

/** The device limit counts redemptions over the hash retention window. */
export const SAMPLE_DEVICE_WINDOW_DAYS = 90;

/** The link check compares with the same window: older values are purged. */
export const SAMPLE_LINK_WINDOW_DAYS = 90;

/** Shorter keys are refused (`lib/trial/identity-hash.ts`). */
const MIN_HMAC_KEY_LENGTH = 32;

export const SAMPLE_FRAUD_PATTERN = 'SAMPLE_CODE_IP_VELOCITY';
export const SAMPLE_LINK_PATTERN = 'SAMPLE_CODE_LINKED_REDEMPTION';

export const SAMPLE_REDEEM_STATUS = {
  SAMPLE_PROGRAM_DISABLED: 503,
  CONSENT_REQUIRED: 400,
  RATE_LIMIT_UNAVAILABLE: 503,
  RATE_LIMITED: 429,
  ACCOUNT_INACTIVE: 403,
  CODE_INVALID: 404,
  CODE_UNAVAILABLE: 410,
  CODE_ALREADY_REDEEMED: 409,
  SELF_REDEMPTION_FORBIDDEN: 403,
  ALREADY_PRO: 409,
  FREE_TRIAL_ALREADY_USED: 409,
  ACCOUNT_NOT_ELIGIBLE: 409,
  SAMPLE_LIMIT_REACHED: 429,
} as const;

export type SampleRedeemErrorCode = keyof typeof SAMPLE_REDEEM_STATUS;

export type SampleRedeemResult =
  | {
      ok: true;
      tier: 'PRO';
      expiresAt: Date;
      durationDays: number;
      /** A sample never stacks: the account had no PRO. */
      stacked: false;
      kind: 'FREE_SAMPLE';
    }
  | {
      ok: false;
      code: SampleRedeemErrorCode;
      status: number;
      /** RATE_LIMITED: seconds until the window ends. */
      retryAfterSeconds?: number;
    };

export interface SampleRedeemInput {
  userId: string;
  /** What the user typed, untrusted. Never logged. */
  rawCode: unknown;
  /** The client address (already read from the trusted proxy headers). */
  ip?: string | null;
  /** Two-letter country from the edge, or null. */
  country?: string | null;
  /** The random id in the first-party device cookie. Never logged, never stored. */
  deviceId: string;
  /** The browser's trait digest, untrusted; ignored while the check is off. */
  deviceTraits?: unknown;
  /** The version of the consent text the person ticked, untrusted. */
  consentVersion?: unknown;
  /** The request's user agent, read for the operating-system family only. */
  userAgent?: string | null;
  now?: Date;
}

/** Failures that count as guessing, by the answer they produce (§7.3). */
const FAILURE_KIND: Partial<Record<SampleRedeemErrorCode, RedeemFailureKind>> =
  {
    CODE_INVALID: 'INVALID',
    CODE_UNAVAILABLE: 'UNAVAILABLE',
    CODE_ALREADY_REDEEMED: 'ALREADY_REDEEMED',
  };

function refuse(
  code: SampleRedeemErrorCode,
  extra: { retryAfterSeconds?: number } = {}
): SampleRedeemResult {
  return { ok: false, code, status: SAMPLE_REDEEM_STATUS[code], ...extra };
}

/** What the link check needs; there is none while it is switched off. */
interface LinkCheck {
  /** Null when the browser sent no usable digest. */
  fpHash: string | null;
  osFamily: OsFamily;
  ipPrefixHash: string | null;
  /** On the Admin's override list: stored, but not compared. */
  exempt: boolean;
  enforce: boolean;
}

/** An earlier sample that this redemption is strongly linked to. */
interface SampleLink {
  sequenceLabel: string;
  linkedSequenceLabel: string;
  network: 'same IP address' | 'same IP network';
}

/** Thrown inside the transaction so it rolls back. */
class SampleRefused extends Error {
  constructor(
    readonly code: SampleRedeemErrorCode,
    /** Set when the link check refused: recorded after the rollback. */
    readonly link: SampleLink | null = null
  ) {
    super(`sample redemption refused: ${code}`);
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// KEYED HASHES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * One form of an address per mailbox: trimmed and lower-cased, without the
 * `+tag`, and for Gmail without dots and always `@gmail.com`.
 */
export function canonicalSampleEmail(email: string): string {
  const text = email.trim().toLowerCase();
  const at = text.lastIndexOf('@');
  if (at <= 0) return text;
  let local = text.slice(0, at);
  let domain = text.slice(at + 1);
  const plus = local.indexOf('+');
  if (plus > 0) local = local.slice(0, plus);
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replace(/\./g, '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}

/** The `VerifiedIdentity.subjectHash` of an address. */
export function sampleEmailHash(email: string, key: string): string {
  return hashIdentity('SAMPLE_EMAIL', canonicalSampleEmail(email), key);
}

/**
 * The stored hash of a client address (IPv6: its /64, as the throttle keys it),
 * or null when it is not an address. The `sample_ip:` prefix keeps it apart from
 * every identity hash made with the same key.
 */
export function sampleIpHash(
  ip: string | null | undefined,
  key: string
): string | null {
  const normalized = ipThrottleKey(ip);
  if (!normalized) return null;
  return createHmac('sha256', key)
    .update(`sample_ip:${normalized}`)
    .digest('hex');
}

/** The stored hash of the device cookie's random id. */
export function sampleDeviceHash(deviceId: string, key: string): string {
  return createHmac('sha256', key)
    .update(`sample_device:${deviceId}`)
    .digest('hex');
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// REDEEM
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** What the transaction hands back besides the answer. */
interface TransactionOutcome {
  result: SampleRedeemResult;
  /** Set when this redemption reached the per-address alert threshold. */
  alert: { redemptions: number; sequenceLabel: string } | null;
  /** Set when it was allowed although linked (the check does not enforce). */
  link: SampleLink | null;
}

interface TransactionInput {
  userId: string;
  codeId: string;
  country: string | null;
  now: Date;
  key: string;
  ipHash: string | null;
  deviceHash: string;
  link: LinkCheck | null;
  settings: ResolvedSampleCodeSettings['settings'];
}

function linkCheckOf(
  settings: ResolvedSampleCodeSettings['settings'],
  input: SampleRedeemInput,
  key: string
): LinkCheck | null {
  if (settings.linkCheckEnabled.value !== true) return null;
  const digest = readDeviceTraits(input.deviceTraits);
  return {
    fpHash: digest ? sampleFpHash(digest, key) : null,
    osFamily: osFamilyOf(input.userAgent),
    ipPrefixHash: sampleIpPrefixHash(input.ip, key),
    exempt: settings.linkCheckExemptUserIds.value
      .split(',')
      .includes(input.userId),
    enforce: settings.linkCheckEnforce.value === true,
  };
}

export async function redeemSampleCode(
  input: SampleRedeemInput
): Promise<SampleRedeemResult> {
  const now = input.now ?? new Date();

  // 1. Program switch and hashing key, fail closed.
  const key = process.env['TRIAL_IDENTITY_HMAC_KEY'];
  if (!key || key.length < MIN_HMAC_KEY_LENGTH) {
    return refuse('SAMPLE_PROGRAM_DISABLED');
  }
  let settings: ResolvedSampleCodeSettings;
  try {
    settings = await getSampleCodeSettings();
  } catch {
    return refuse('SAMPLE_PROGRAM_DISABLED');
  }
  if (!settings.effectiveEnabled) return refuse('SAMPLE_PROGRAM_DISABLED');

  // No agreement to the collection, no collection and no redemption.
  if (input.consentVersion !== SAMPLE_CONSENT_VERSION) {
    return refuse('CONSENT_REQUIRED');
  }

  // 2. The account must still be usable (a session can outlive a deletion).
  const account = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, isActive: true, deletedAt: true },
  });
  if (!account || account.isActive !== true || account.deletedAt !== null) {
    return refuse('ACCOUNT_INACTIVE');
  }

  // 3. Normalise, then count the attempt (reserve-first) before any lookup.
  const normalized = normalizeSampleCode(input.rawCode);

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

  const finish = async (
    result: SampleRedeemResult
  ): Promise<SampleRedeemResult> => {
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
      await releaseRedeemAttempt(reservation);
    }
    return result;
  };

  if (!normalized) return finish(refuse('CODE_INVALID'));

  // 4. Look the code up outside the transaction.
  let found: { id: string; status: string; expiresAt: Date } | null;
  try {
    found = await prisma.sampleCode.findUnique({
      where: { code: normalized },
      select: { id: true, status: true, expiresAt: true },
    });
  } catch (error) {
    await releaseRedeemAttempt(reservation);
    throw error;
  }
  if (!found) return finish(refuse('CODE_INVALID'));
  const unredeemable = refusalForCode(found, now);
  if (unredeemable) return finish(refuse(unredeemable));

  const transactionInput: TransactionInput = {
    userId: input.userId,
    codeId: found.id,
    country: input.country ?? null,
    now,
    key,
    ipHash: sampleIpHash(input.ip, key),
    deviceHash: sampleDeviceHash(input.deviceId, key),
    link: linkCheckOf(settings.settings, input, key),
    settings: settings.settings,
  };

  let outcome: TransactionOutcome;
  try {
    outcome = await prisma.$transaction(
      (tx) => redeemInTransaction(tx, transactionInput),
      { timeout: SAMPLE_REDEEM_TRANSACTION_TIMEOUT_MS }
    );
  } catch (error) {
    if (error instanceof SampleRefused) {
      if (error.link) {
        await raiseLinkAlert(input.userId, error.link, 'REFUSED', now);
      }
      return finish(refuse(error.code));
    }
    await releaseRedeemAttempt(reservation);
    throw error;
  }

  if (outcome.alert) await raiseVelocityAlert(input.userId, outcome.alert);
  if (outcome.link) {
    await raiseLinkAlert(input.userId, outcome.link, 'WOULD_REFUSE', now);
  }
  return finish(outcome.result);
}

/** Why a code cannot be redeemed, or null when it can. */
function refusalForCode(
  code: { status: string; expiresAt: Date },
  now: Date
): SampleRedeemErrorCode | null {
  if (code.status === 'REDEEMED') return 'CODE_ALREADY_REDEEMED';
  if (code.status !== 'ACTIVE') return 'CODE_UNAVAILABLE';
  if (code.expiresAt.getTime() <= now.getTime()) return 'CODE_UNAVAILABLE';
  return null;
}

/**
 * Best effort and after the commit: the alert never blocks or undoes a
 * redemption. It holds no address and no hash (the hashes are purged after 90
 * days; an alert is not).
 */
async function raiseVelocityAlert(
  userId: string,
  alert: { redemptions: number; sequenceLabel: string }
): Promise<void> {
  try {
    await prisma.fraudAlert.create({
      data: {
        userId,
        pattern: SAMPLE_FRAUD_PATTERN,
        severity: 'MEDIUM',
        description: `${alert.redemptions} free sample redemptions from one address in 24 hours`,
        additionalData: {
          redemptionCount: alert.redemptions,
          windowHours: 24,
          sequenceLabel: alert.sequenceLabel,
        },
      },
    });
  } catch (error) {
    console.warn(
      '[SampleCode] Could not raise the velocity alert:',
      error instanceof Error ? error.name : 'unknown error'
    );
  }
}

/**
 * Best effort like the velocity alert, and outside the transaction: a refusal
 * rolls that back. At most one a day for an account, which may press the button
 * often. It names the two codes by their labels and holds no address, trait or
 * hash.
 */
async function raiseLinkAlert(
  userId: string,
  link: SampleLink,
  outcome: 'REFUSED' | 'WOULD_REFUSE',
  now: Date
): Promise<void> {
  const matched = ['device characteristics', 'operating system', link.network];
  const decision =
    outcome === 'REFUSED' ? 'refused' : 'allowed (check not enforced)';
  try {
    const recent = await prisma.fraudAlert.findFirst({
      where: {
        userId,
        pattern: SAMPLE_LINK_PATTERN,
        createdAt: { gte: new Date(now.getTime() - DAY_MS) },
      },
      select: { id: true },
    });
    if (recent) return;
    await prisma.fraudAlert.create({
      data: {
        userId,
        pattern: SAMPLE_LINK_PATTERN,
        severity: 'MEDIUM',
        description: `Free sample ${decision}: linked to another account's sample ${link.linkedSequenceLabel} (${matched.join(', ')})`,
        additionalData: {
          outcome,
          matched,
          sequenceLabel: link.sequenceLabel,
          linkedSequenceLabel: link.linkedSequenceLabel,
          windowDays: SAMPLE_LINK_WINDOW_DAYS,
        },
      },
    });
  } catch (error) {
    console.warn(
      '[SampleCode] Could not raise the link alert:',
      error instanceof Error ? error.name : 'unknown error'
    );
  }
}

type Tx = Prisma.TransactionClient;

async function redeemInTransaction(
  tx: Tx,
  input: TransactionInput
): Promise<TransactionOutcome> {
  const { userId, now, settings } = input;

  // 5. The row lock that serialises this user's redemptions (and holds back the
  // LINE trial's flip of the same row), then everything is re-read under it.
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;

  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      emailVerified: true,
      isActive: true,
      deletedAt: true,
      role: true,
      tier: true,
      accountStatus: true,
      hasUsedFreeTrial: true,
      hasUsedStripeTrial: true,
      trialStatus: true,
      trialEndDate: true,
    },
  });
  if (!user || user.isActive !== true || user.deletedAt !== null) {
    throw new SampleRefused('ACCOUNT_INACTIVE');
  }

  const subscription = await tx.subscription.findUnique({
    where: { userId },
    select: {
      status: true,
      stripeSubscriptionId: true,
      dLocalPaymentId: true,
      billingProvider: true,
      expiresAt: true,
    },
  });
  const trial = await tx.trialGrant.findUnique({
    where: { userId },
    select: { id: true },
  });

  const code = await tx.sampleCode.findUnique({
    where: { id: input.codeId },
    select: {
      id: true,
      code: true,
      sequenceLabel: true,
      batchId: true,
      status: true,
      expiresAt: true,
      trialDays: true,
      holderType: true,
      holderUserId: true,
      holderResellerId: true,
    },
  });
  if (!code) throw new SampleRefused('CODE_INVALID');
  // Taken or withdrawn between the look-up and the lock.
  const unredeemable = refusalForCode(code, now);
  if (unredeemable) throw new SampleRefused(unredeemable);

  // 6. Holder guards: a reseller's code dies with their profile or contract.
  if (code.holderType === 'RESELLER') {
    const profile = code.holderResellerId
      ? await tx.resellerProfile.findUnique({
          where: { id: code.holderResellerId },
          select: { userId: true, status: true },
        })
      : null;
    if (code.holderUserId === userId || profile?.userId === userId) {
      throw new SampleRefused('SELF_REDEMPTION_FORBIDDEN');
    }
    const contract =
      profile?.status === 'ACTIVE'
        ? await tx.resellerContract.findFirst({
            where: {
              resellerId: code.holderResellerId as string,
              status: 'ACTIVE',
              endDate: { gt: now },
            },
            select: { id: true },
          })
        : null;
    if (!contract) throw new SampleRefused('CODE_UNAVAILABLE');
  }

  // 7. Already holding PRO, by the guardrails' own rule.
  const trialRunning = runningTrialEndOf(user, now.getTime()) !== null;
  if (
    heldPlanKindOf(subscription, now.getTime()) !== null ||
    (user.tier === 'PRO' && !trialRunning)
  ) {
    throw new SampleRefused('ALREADY_PRO');
  }

  // 8. A free trial of any kind was already had.
  const emailHash = sampleEmailHash(user.email, input.key);
  const identity = await tx.verifiedIdentity.findUnique({
    where: { subjectHash: emailHash },
    select: { id: true },
  });
  if (trial || user.hasUsedFreeTrial || user.hasUsedStripeTrial || identity) {
    throw new SampleRefused('FREE_TRIAL_ALREADY_USED');
  }

  // 9. A sample is for an account that never had PRO. Any Subscription row
  // refuses, dead ones included: the expiry job skips accounts that have one.
  // The address must stand for a lasting mailbox (`email-gate.ts`).
  if (
    user.role !== 'USER' ||
    user.tier !== 'FREE' ||
    user.accountStatus !== 'ACTIVE' ||
    !user.emailVerified ||
    !isSampleEligibleEmail(user.email) ||
    subscription
  ) {
    throw new SampleRefused('ACCOUNT_NOT_ELIGIBLE');
  }

  // 10. Device, link and address limits. Their locks, always taken in that
  // order, make a parallel burst from one device, computer or address queue, so
  // each request counts the ones before it.
  const maxPerDevice = settings.maxRedemptionsPerDevice.value;
  if (maxPerDevice > 0) {
    await lockHash(tx, input.deviceHash);
    const fromDevice = await tx.sampleCode.count({
      where: {
        redeemerDeviceHash: input.deviceHash,
        redeemedAt: {
          gte: new Date(now.getTime() - SAMPLE_DEVICE_WINDOW_DAYS * DAY_MS),
        },
      },
    });
    if (fromDevice >= maxPerDevice) {
      throw new SampleRefused('SAMPLE_LIMIT_REACHED');
    }
  }

  let link: SampleLink | null = null;
  if (input.link?.fpHash) {
    await lockHash(tx, input.link.fpHash);
    if (!input.link.exempt) {
      link = await findStrongLink(
        tx,
        input,
        { ...input.link, fpHash: input.link.fpHash },
        code.sequenceLabel
      );
    }
    if (link && input.link.enforce) {
      throw new SampleRefused('SAMPLE_LIMIT_REACHED', link);
    }
  }

  let alert: TransactionOutcome['alert'] = null;
  const blockAt = settings.ipBlockThreshold24h.value;
  const alertAt = settings.ipAlertThreshold24h.value;
  if (input.ipHash && (blockAt > 0 || alertAt > 0)) {
    await lockHash(tx, input.ipHash);
    const fromAddress = await tx.sampleCode.count({
      where: {
        redeemerIpHash: input.ipHash,
        redeemedAt: { gte: new Date(now.getTime() - DAY_MS) },
      },
    });
    // The block threshold is the most one address may redeem in 24 hours.
    if (blockAt > 0 && fromAddress >= blockAt) {
      throw new SampleRefused('SAMPLE_LIMIT_REACHED');
    }
    // The alert threshold is met by the redemption that makes that many.
    if (alertAt > 0 && fromAddress + 1 >= alertAt) {
      alert = {
        redemptions: fromAddress + 1,
        sequenceLabel: code.sequenceLabel,
      };
    }
  }

  const endsAt = new Date(now.getTime() + code.trialDays * DAY_MS);

  // 11. The atomic claim: two accounts on one code, or a revoke at the same
  // time, leave exactly one winner.
  try {
    const claimed = await tx.sampleCode.updateMany({
      where: { id: code.id, status: 'ACTIVE', expiresAt: { gt: now } },
      data: {
        status: 'REDEEMED',
        redeemedByUserId: userId,
        redeemedAt: now,
        redeemerCountry: input.country,
        redeemerIpHash: input.ipHash,
        redeemerDeviceHash: input.deviceHash,
        // left out entirely while the check is off
        ...(input.link && {
          redeemerFpHash: input.link.fpHash,
          redeemerOsFamily: input.link.osFamily,
          redeemerIpPrefixHash: input.link.ipPrefixHash,
        }),
      },
    });
    if (claimed.count !== 1) {
      throw new SampleRefused('CODE_ALREADY_REDEEMED');
    }
  } catch (error) {
    // `SampleCode_one_per_user`: this account redeemed a sample before.
    if (isUniqueViolation(error)) {
      throw new SampleRefused('FREE_TRIAL_ALREADY_USED');
    }
    throw error;
  }

  // 12. Every eligibility rule is in this `where` (as in `startNoCardTrial`), so
  // this cannot race the LINE trial or a checkout into a second trial.
  const flipped = await tx.user.updateMany({
    where: {
      id: userId,
      role: 'USER',
      tier: 'FREE',
      accountStatus: 'ACTIVE',
      isActive: true,
      deletedAt: null,
      emailVerified: { not: null },
      hasUsedFreeTrial: false,
      hasUsedStripeTrial: false,
    },
    data: {
      tier: 'PRO',
      hasUsedFreeTrial: true,
      trialStatus: 'ACTIVE',
      trialStartDate: now,
      trialEndDate: endsAt,
    },
  });
  if (flipped.count !== 1) throw new SampleRefused('ACCOUNT_NOT_ELIGIBLE');

  // 13. The identity and the grant (both unique).
  try {
    await tx.verifiedIdentity.create({
      data: { provider: 'SAMPLE_EMAIL', subjectHash: emailHash, userId },
    });
    await tx.trialGrant.create({
      data: {
        userId,
        path: 'sample_code',
        startedAt: now,
        endsAt,
        country: input.country,
      },
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new SampleRefused('FREE_TRIAL_ALREADY_USED');
    }
    throw error;
  }

  // 14. English in-app notice (no code), audit row (never the whole code) and
  // the outbox event for the welcome e-mail.
  await tx.notification.create({
    data: {
      userId,
      type: 'SUBSCRIPTION',
      title: 'Free PRO sample activated',
      body: `Your free PRO sample is active until ${endsAt.toISOString().slice(0, 10)}. No card is needed.`,
      priority: 'HIGH',
      link: '/settings/billing',
    },
  });

  const codeLast4 = code.code.slice(-4);
  await writeResellerAudit(tx, {
    resellerId: code.holderResellerId,
    actorId: userId,
    actorRole: 'USER',
    action: RESELLER_ADMIN_ACTION.SAMPLE_CODE_REDEEMED,
    entityType: 'SampleCode',
    entityId: code.id,
    metadata: {
      codeLast4,
      sequenceLabel: code.sequenceLabel,
      batchId: code.batchId,
      holderType: code.holderType,
      redeemerCountry: input.country,
      // only this version of the text gets this far
      consentVersion: SAMPLE_CONSENT_VERSION,
      consentedAt: now.toISOString(),
    },
  });

  // DEPLOY ORDER: operation-service must be live with the SAMPLE_TRIAL_STARTED
  // consumer (Milestone 3) before any such row exists in production; until then
  // `sample_code_program_enabled` stays false, so none is produced. An older
  // consumer skips unknown event types for good.
  await tx.outboxEvent.create({
    data: {
      aggregateType: 'User',
      aggregateId: userId,
      eventType: 'SAMPLE_TRIAL_STARTED',
      payload: {
        expiresAt: endsAt.toISOString(),
        durationDays: code.trialDays,
        codeLast4,
      },
    },
  });

  return {
    result: {
      ok: true,
      tier: 'PRO',
      expiresAt: endsAt,
      durationDays: code.trialDays,
      stacked: false,
      kind: 'FREE_SAMPLE',
    },
    alert,
    link,
  };
}

/**
 * The strong link of the design: the latest sample of another account in the
 * window that meets every condition of this query, or null.
 */
async function findStrongLink(
  tx: Tx,
  input: TransactionInput,
  check: LinkCheck & { fpHash: string },
  sequenceLabel: string
): Promise<SampleLink | null> {
  const sameNetwork: Prisma.SampleCodeWhereInput[] = [];
  if (input.ipHash) sameNetwork.push({ redeemerIpHash: input.ipHash });
  if (check.ipPrefixHash) {
    sameNetwork.push({ redeemerIpPrefixHash: check.ipPrefixHash });
  }
  if (sameNetwork.length === 0) return null;

  const since = input.now.getTime() - SAMPLE_LINK_WINDOW_DAYS * DAY_MS;
  const earlier = await tx.sampleCode.findFirst({
    where: {
      redeemerFpHash: check.fpHash,
      redeemerOsFamily: check.osFamily,
      redeemedByUserId: { not: input.userId },
      redeemedAt: { gte: new Date(since) },
      OR: sameNetwork,
    },
    select: { sequenceLabel: true, redeemerIpHash: true },
    orderBy: { redeemedAt: 'desc' },
  });
  if (!earlier) return null;
  return {
    sequenceLabel,
    linkedSequenceLabel: earlier.sequenceLabel,
    network:
      input.ipHash !== null && earlier.redeemerIpHash === input.ipHash
        ? 'same IP address'
        : 'same IP network',
  };
}

/** A transaction-scoped advisory lock (safe under PgBouncer transaction pooling). */
async function lockHash(tx: Tx, hash: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${hash}))`;
}
