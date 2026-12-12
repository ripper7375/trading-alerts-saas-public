/**
 * Who may hold and buy the private monthly offer, and how an offer is checked at the door.
 *
 * The offer is a one-month PRO plan at a price set by the admin, meant for people who started the
 * 7-day card trial and cancelled it before it ended (they did not want to pay the 4-month or yearly
 * price). It is never public: the server checks the owner, the status, the expiry and the account
 * every time, so a copied link is useless to anyone else.
 *
 * Import-free, so the same file serves the web app and the money-service (a byte-copy test keeps
 * money-service/src/stripe/offer-rules.ts identical). The database is passed in; callers cast their
 * Prisma client to `OfferDb` once.
 *
 * @module lib/offers/offer-rules
 */

/** SystemConfig key of the offer price in USD, edited by the admin (never a public price). */
export const OFFER_PRICE_KEY = 'private_monthly_offer_price';

/** Used only when the key is missing or unreadable. */
export const DEFAULT_OFFER_PRICE_USD = 20;

/** How long an offer stays open once sent, in days: the default and the bounds an admin may pick. */
export const DEFAULT_OFFER_VALID_DAYS = 7;
export const MIN_OFFER_VALID_DAYS = 1;
export const MAX_OFFER_VALID_DAYS = 30;

/**
 * Who an admin send is aimed at. `TRIAL_CANCELLED`: card trial started and cancelled before it
 * ended. `EMAILS`: the admin names the accounts (a goodwill offer or a test); the account rules
 * below still apply.
 */
export type OfferSegment = 'TRIAL_CANCELLED' | 'EMAILS';

export interface OfferUserRow {
  role: string;
  tier: string;
  isActive: boolean;
  deletedAt: Date | null;
}

export interface OfferSubscriptionRow {
  status: string;
  cancelRequestedAt: Date | null;
}

export interface OfferTrialRow {
  path: string;
  startedAt: Date;
  endsAt: Date;
  excluded: string | null;
}

export interface OfferRow {
  id: string;
  priceUsd: unknown;
  expiresAt: Date;
}

/** The slice of the Prisma client these rules read. Methods, so Prisma's delegates fit. */
export interface OfferDb {
  user: {
    findUnique(args: {
      where: { id: string };
      select: Record<string, boolean>;
    }): Promise<OfferUserRow | null>;
  };
  subscription: {
    findUnique(args: {
      where: { userId: string };
      select: Record<string, boolean>;
    }): Promise<OfferSubscriptionRow | null>;
  };
  trialGrant: {
    findUnique(args: {
      where: { userId: string };
      select: Record<string, boolean>;
    }): Promise<OfferTrialRow | null>;
  };
  invoice: {
    count(args: { where: Record<string, unknown> }): Promise<number>;
  };
  payment: {
    count(args: { where: Record<string, unknown> }): Promise<number>;
  };
  privateOffer: {
    count(args: { where: Record<string, unknown> }): Promise<number>;
    findFirst(args: {
      where: Record<string, unknown>;
      orderBy?: Record<string, string>;
      select: Record<string, boolean>;
    }): Promise<OfferRow | null>;
  };
}

/** A price as a number of USD, or null when it is not a positive finite amount. */
export function offerPriceOf(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Has this account ever paid for PRO (a card invoice above zero, or a completed payment)? */
export async function hasEverPaid(
  db: OfferDb,
  userId: string
): Promise<boolean> {
  const invoices = await db.invoice.count({
    where: { userId, paidAt: { not: null }, amountTotal: { gt: 0 } },
  });
  if (invoices > 0) return true;
  const payments = await db.payment.count({
    where: { userId, status: 'COMPLETED', amountUSD: { gt: 0 } },
  });
  return payments > 0;
}

/**
 * The account rules every offer holder meets, whatever the segment: an ordinary active FREE
 * account, no offer redeemed before, and nothing ever paid.
 */
export async function meetsAccountRules(
  db: OfferDb,
  userId: string
): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true, tier: true, isActive: true, deletedAt: true },
  });
  if (
    !user ||
    user.role !== 'USER' ||
    user.tier !== 'FREE' ||
    !user.isActive ||
    user.deletedAt !== null
  ) {
    return false;
  }
  const redeemed = await db.privateOffer.count({
    where: { userId, status: 'REDEEMED' },
  });
  if (redeemed > 0) return false;
  return !(await hasEverPaid(db, userId));
}

/**
 * Segment `TRIAL_CANCELLED`: the card trial was real (not a duplicate or an excluded account) and
 * the cancellation was requested while it was still running. A trial left to lapse without a
 * cancellation, and a subscriber who cancelled after paying, are not in it.
 */
export async function cancelledDuringTrial(
  db: OfferDb,
  userId: string
): Promise<boolean> {
  const subscription = await db.subscription.findUnique({
    where: { userId },
    select: { status: true, cancelRequestedAt: true },
  });
  if (
    !subscription ||
    subscription.status !== 'CANCELED' ||
    subscription.cancelRequestedAt === null
  ) {
    return false;
  }
  const grant = await db.trialGrant.findUnique({
    where: { userId },
    select: { path: true, startedAt: true, endsAt: true, excluded: true },
  });
  if (!grant || grant.path !== 'card' || grant.excluded !== null) return false;
  const at = subscription.cancelRequestedAt.getTime();
  return at >= grant.startedAt.getTime() && at <= grant.endsAt.getTime();
}

/** May an admin send this user an offer now? Account rules, no live offer, and the segment. */
export async function canBeSentOffer(
  db: OfferDb,
  userId: string,
  segment: OfferSegment,
  now: Date
): Promise<boolean> {
  if (!(await meetsAccountRules(db, userId))) return false;
  const live = await db.privateOffer.count({
    where: { userId, status: 'ACTIVE', expiresAt: { gt: now } },
  });
  if (live > 0) return false;
  return segment === 'EMAILS' ? true : cancelledDuringTrial(db, userId);
}

export interface ValidOffer {
  id: string;
  priceUsd: number;
  expiresAt: Date;
}

/**
 * The offer `offerId` as `userId` may use it now, or null. Owner, ACTIVE and unexpired, a sound
 * price, and the account rules again (the user may have paid or redeemed since it was sent).
 */
export async function findValidOffer(
  db: OfferDb,
  userId: string,
  offerId: string,
  now: Date
): Promise<ValidOffer | null> {
  const offer = await db.privateOffer.findFirst({
    where: { id: offerId, userId, status: 'ACTIVE', expiresAt: { gt: now } },
    select: { id: true, priceUsd: true, expiresAt: true },
  });
  return offer ? validated(db, userId, offer) : null;
}

/** The offer this user currently holds, if any (for the banner on /free). */
export async function findActiveOffer(
  db: OfferDb,
  userId: string,
  now: Date
): Promise<ValidOffer | null> {
  const offer = await db.privateOffer.findFirst({
    where: { userId, status: 'ACTIVE', expiresAt: { gt: now } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, priceUsd: true, expiresAt: true },
  });
  return offer ? validated(db, userId, offer) : null;
}

async function validated(
  db: OfferDb,
  userId: string,
  offer: OfferRow
): Promise<ValidOffer | null> {
  const price = offerPriceOf(offer.priceUsd);
  if (price === null) return null;
  if (!(await meetsAccountRules(db, userId))) return null;
  return { id: offer.id, priceUsd: price, expiresAt: offer.expiresAt };
}
