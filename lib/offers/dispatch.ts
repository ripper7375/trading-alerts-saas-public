/**
 * The admin side of the private monthly offer: who would receive it, sending it, and the history.
 *
 * Sending is two steps on purpose. The preview computes the recipients on the server and returns
 * their count; the send must echo that count back, and refuses when the live count has changed, so
 * an admin never sends to a list they did not see. Offers are created in one insert; the partial
 * unique index (one ACTIVE offer per user) makes a repeated send deliver nothing twice.
 *
 * @module lib/offers/dispatch
 */

import { randomUUID } from 'crypto';

import { prisma } from '@/lib/db/prisma';

import { getAutoValidDays, getOfferPriceUsd } from './offer-config';
import {
  canBeSentOffer,
  DEFAULT_OFFER_VALID_DAYS,
  MAX_OFFER_VALID_DAYS,
  MIN_OFFER_VALID_DAYS,
  type OfferDb,
  type OfferSegment,
} from './offer-rules';

const db = prisma as unknown as OfferDb;

/** Upper bound on one send, so a mistake cannot mail a whole user table. */
export const MAX_RECIPIENTS_PER_SEND = 500;

export class OfferCountMismatchError extends Error {
  constructor(
    readonly expected: number,
    readonly actual: number
  ) {
    super(`Expected ${expected} recipients but ${actual} are eligible now`);
    this.name = 'OfferCountMismatchError';
  }
}

export interface RecipientInput {
  segment: OfferSegment;
  /** Required for `EMAILS`; ignored for `TRIAL_CANCELLED`. */
  emails?: string[];
}

export function clampValidDays(value: unknown): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_OFFER_VALID_DAYS;
  return Math.min(MAX_OFFER_VALID_DAYS, Math.max(MIN_OFFER_VALID_DAYS, n));
}

/** Offers past their expiry are marked so the one-ACTIVE-per-user index does not block a new one. */
export async function expireStaleOffers(now: Date): Promise<number> {
  const result = await prisma.privateOffer.updateMany({
    where: { status: 'ACTIVE', expiresAt: { lte: now } },
    data: { status: 'EXPIRED' },
  });
  return result.count;
}

async function candidateUserIds(input: RecipientInput): Promise<string[]> {
  if (input.segment === 'EMAILS') {
    const emails = Array.from(
      new Set(
        (input.emails ?? [])
          .map((email) => email.trim().toLowerCase())
          .filter((email) => email !== '')
      )
    );
    if (emails.length === 0) return [];
    const users = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true },
    });
    return users.map((user) => user.id);
  }
  const subscriptions = await prisma.subscription.findMany({
    where: { status: 'CANCELED', cancelRequestedAt: { not: null } },
    select: { userId: true },
    take: 5000,
  });
  return subscriptions.map((subscription) => subscription.userId);
}

/**
 * A banned or terminated account gets no marketing message (user ban, design §9.3). Checked here
 * and not in `offer-rules.ts`, which money-service keeps a byte copy of for checkout.
 */
async function isBarredAccount(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { accountStatus: true },
  });
  return (
    user?.accountStatus === 'BANNED' || user?.accountStatus === 'TERMINATED'
  );
}

/** The users who would get the offer if it were sent now. Read-only. */
export async function findRecipients(
  input: RecipientInput,
  now: Date = new Date()
): Promise<string[]> {
  const candidates = await candidateUserIds(input);
  const eligible: string[] = [];
  for (const userId of candidates) {
    if (
      (await canBeSentOffer(db, userId, input.segment, now)) &&
      !(await isBarredAccount(userId))
    ) {
      eligible.push(userId);
    }
  }
  return eligible;
}

export interface DispatchInput extends RecipientInput {
  adminId: string;
  expectedCount: number;
  validDays?: number;
}

export interface DispatchResult {
  batchId: string;
  sent: number;
  priceUsd: number;
  expiresAt: Date;
}

export async function dispatchOffers(
  input: DispatchInput,
  now: Date = new Date()
): Promise<DispatchResult> {
  await expireStaleOffers(now);
  const recipients = await findRecipients(input, now);
  if (recipients.length !== input.expectedCount) {
    throw new OfferCountMismatchError(input.expectedCount, recipients.length);
  }
  if (recipients.length === 0) {
    throw new OfferCountMismatchError(input.expectedCount, 0);
  }
  if (recipients.length > MAX_RECIPIENTS_PER_SEND) {
    throw new Error(
      `A single send is limited to ${MAX_RECIPIENTS_PER_SEND} recipients`
    );
  }

  return createOffers(
    recipients,
    input.adminId,
    clampValidDays(input.validDays),
    now
  );
}

/** One insert: the price is copied from SystemConfig onto each offer, and a repeat creates none. */
async function createOffers(
  userIds: string[],
  createdBy: string,
  validDays: number,
  now: Date
): Promise<DispatchResult> {
  const priceUsd = await getOfferPriceUsd();
  const expiresAt = new Date(now.getTime() + validDays * 24 * 60 * 60 * 1000);
  const batchId = randomUUID();
  const created = await prisma.privateOffer.createMany({
    data: userIds.map((userId) => ({
      userId,
      batchId,
      priceUsd,
      status: 'ACTIVE',
      expiresAt,
      createdBy,
    })),
    skipDuplicates: true,
  });
  return { batchId, sent: created.count, priceUsd, expiresAt };
}

/** Recorded as the sender of every automatic send, in place of an admin's id. */
export const AUTO_SENDER = 'auto';

export type AutoDispatchResult =
  | { status: 'NOBODY' }
  | ({ status: 'SENT' } & DispatchResult);

/**
 * The automatic send (the 2nd and the 17th): everyone who cancelled the trial in time and has
 * never been sent an offer. Nobody is offered twice automatically: someone who let an offer
 * lapse is left alone (an admin can still send again by hand). A run that finds more than
 * MAX_RECIPIENTS_PER_SEND people sends the first of them and leaves the rest for the next run.
 * A repeated run (a retry, a second scheduler hit) finds nobody new, so it sends nothing.
 */
export async function dispatchAutoOffers(
  now: Date = new Date()
): Promise<AutoDispatchResult> {
  await expireStaleOffers(now);
  const candidates = await findRecipients({ segment: 'TRIAL_CANCELLED' }, now);
  if (candidates.length === 0) return { status: 'NOBODY' };

  const earlier = await prisma.privateOffer.findMany({
    where: { userId: { in: candidates } },
    select: { userId: true },
  });
  const alreadyOffered = new Set(earlier.map((offer) => offer.userId));
  const recipients = candidates
    .filter((userId) => !alreadyOffered.has(userId))
    .slice(0, MAX_RECIPIENTS_PER_SEND);
  if (recipients.length === 0) return { status: 'NOBODY' };

  const result = await createOffers(
    recipients,
    AUTO_SENDER,
    await getAutoValidDays(),
    now
  );
  return { status: 'SENT', ...result };
}

export interface BatchSummary {
  batchId: string;
  sent: number;
  redeemed: number;
  active: number;
  expired: number;
  priceUsd: number;
  createdAt: string;
  createdBy: string;
}

/** Sends, newest first: how many went out, are still open, were bought, and who sent them. */
export async function listBatches(limit = 50): Promise<BatchSummary[]> {
  const offers = await prisma.privateOffer.findMany({
    orderBy: { createdAt: 'desc' },
    take: 5000,
    select: {
      batchId: true,
      status: true,
      priceUsd: true,
      createdAt: true,
      createdBy: true,
      expiresAt: true,
    },
  });
  const now = Date.now();
  const batches = new Map<string, BatchSummary>();
  for (const offer of offers) {
    let batch = batches.get(offer.batchId);
    if (!batch) {
      batch = {
        batchId: offer.batchId,
        sent: 0,
        redeemed: 0,
        active: 0,
        expired: 0,
        priceUsd: Number(offer.priceUsd),
        createdAt: offer.createdAt.toISOString(),
        createdBy: offer.createdBy,
      };
      batches.set(offer.batchId, batch);
    }
    batch.sent += 1;
    if (offer.status === 'REDEEMED') batch.redeemed += 1;
    else if (offer.status === 'ACTIVE' && offer.expiresAt.getTime() > now)
      batch.active += 1;
    else batch.expired += 1;
  }
  return Array.from(batches.values()).slice(0, limit);
}
