/**
 * Monthly recurring revenue from the subscribers who PAY, at what each of them pays.
 *
 * Two things the old count by tier got wrong once trials and the private offer existed:
 *
 *  - A PRO tier is not a payment. A card trial, a no-card trial and a subscription still inside its
 *    free week all hold the PRO tier and pay nothing; counting them put a price into MRR for every
 *    person who only tried the product. Here only a subscription that is paying counts: ACTIVE or
 *    PAST_DUE (still PRO while Stripe retries), not in the trial window, and, for a prepaid plan
 *    (bank transfer, dLocal), not past its expiry. A no-card trial has no subscription at all.
 *  - A subscription row is only revenue when a payment system stands behind it: a Stripe
 *    subscription, a dLocal payment or a prepaid provider. A row with none of them was made by hand
 *    or by a seed script (test accounts), took no payment and is left out.
 *  - A card plan renews itself and every renewal moves `expiresAt` to the next period end (the invoice
 *    and subscription webhooks both write it). A row still ACTIVE whose period ended more than a week
 *    ago was never renewed or closed: its webhooks stopped (test-mode leftovers, a lost event), so it
 *    is not paying. Production showed three such rows with Stripe ids, months past their period.
 *  - A subscriber's price is the one stored on the subscription (`amountUsd`, the list price of the
 *    period they bought: the card webhook sets it from each paid invoice and a transfer approval
 *    from the order), not today's public price. A private-offer subscriber pays the offer's
 *    price, and a later change to any price does not rewrite what existing subscribers pay.
 *
 * A period price is divided by the months of its plan: MONTHLY 1, FOUR_MONTH 4, YEARLY 12. Staff
 * (any role but USER) and accounts marked `staff` or `tester` on their trial record are left out.
 *
 * Import-free, so the same file serves the web app and the money-service (a byte-copy test keeps
 * money-service/src/admin/paying-mrr.ts identical). The database is passed in.
 *
 * @module lib/admin/analytics/paying-mrr
 */

/** Months in one billing period of each card or prepaid plan. */
export const PLAN_MONTHS: Readonly<Record<string, number>> = {
  MONTHLY: 1,
  FOUR_MONTH: 4,
  YEARLY: 12,
};

/** Subscription states that are, or will shortly again be, paying. A trial is TRIALING. */
const COUNTED_STATUSES = ['ACTIVE', 'PAST_DUE', 'TRIALING'];

/**
 * How long past its period end a card subscription may still count: a renewal webhook that is late,
 * or a failed payment Stripe is still retrying, must not drop a real subscriber from MRR.
 */
const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/** Trial-record marks that keep an account out of the business figures. */
const EXCLUDED_MARKS = ['staff', 'tester'];

export interface PayingSubscriptionRow {
  userId: string;
  planType: string | null;
  amountUsd: number;
  status: string;
  expiresAt: Date | null;
  billingProvider: string | null;
  dLocalPaymentId: string | null;
  stripeSubscriptionId: string | null;
}

export interface PayingTrialRow {
  userId: string;
  path: string;
  endsAt: Date;
  excluded: string | null;
}

/** The slice of the Prisma client this reads. Methods, so Prisma's delegates fit. */
export interface PayingMrrDb {
  subscription: {
    findMany(args: {
      where: Record<string, unknown>;
      select: Record<string, boolean>;
    }): Promise<PayingSubscriptionRow[]>;
  };
  user: {
    findMany(args: {
      where: Record<string, unknown>;
      select: Record<string, boolean>;
    }): Promise<{ id: string }[]>;
  };
  trialGrant: {
    findMany(args: {
      where: Record<string, unknown>;
      select: Record<string, boolean>;
    }): Promise<PayingTrialRow[]>;
  };
}

export interface PayingMrr {
  mrr: number;
  arr: number;
  /** Subscribers who pay: the base of ARPPU. */
  payingUsers: number;
  monthlyUsers: number;
  fourMonthUsers: number;
  annualUsers: number;
  /** PRO accounts on a subscription still inside the free trial: no revenue yet. */
  trialingUsers: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function computePayingMrr(
  db: PayingMrrDb,
  now: Date = new Date()
): Promise<PayingMrr> {
  const empty: PayingMrr = {
    mrr: 0,
    arr: 0,
    payingUsers: 0,
    monthlyUsers: 0,
    fourMonthUsers: 0,
    annualUsers: 0,
    trialingUsers: 0,
  };

  const subscriptions = await db.subscription.findMany({
    where: {
      status: { in: COUNTED_STATUSES },
      planType: { in: Object.keys(PLAN_MONTHS) },
    },
    select: {
      userId: true,
      planType: true,
      amountUsd: true,
      status: true,
      expiresAt: true,
      billingProvider: true,
      dLocalPaymentId: true,
      stripeSubscriptionId: true,
    },
  });
  if (subscriptions.length === 0) return empty;

  const ids = Array.from(new Set(subscriptions.map((s) => s.userId)));
  const [users, grants] = await Promise.all([
    // Subscription has no relation to User: only PRO accounts of ordinary users count.
    db.user.findMany({
      where: { id: { in: ids }, tier: 'PRO', role: 'USER' },
      select: { id: true },
    }),
    db.trialGrant.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, path: true, endsAt: true, excluded: true },
    }),
  ]);
  const proUsers = new Set(users.map((u) => u.id));
  const grantOf = new Map(grants.map((g) => [g.userId, g]));

  const result = { ...empty };
  let mrr = 0;
  for (const sub of subscriptions) {
    if (!proUsers.has(sub.userId)) continue;
    const grant = grantOf.get(sub.userId);
    if (grant?.excluded && EXCLUDED_MARKS.includes(grant.excluded)) continue;

    // No payment system behind the row: nobody paid for it (see the header).
    if (
      !sub.stripeSubscriptionId &&
      !sub.dLocalPaymentId &&
      !sub.billingProvider
    ) {
      continue;
    }

    // Its period ended long ago and nothing renewed or closed it: stale (see the header).
    if (
      sub.expiresAt &&
      sub.expiresAt.getTime() + STALE_AFTER_MS <= now.getTime()
    ) {
      continue;
    }

    // The checkout marks the subscription ACTIVE before Stripe reports the trial, so the trial
    // record's window counts as well as the TRIALING status.
    const inTrial =
      sub.status === 'TRIALING' ||
      (grant?.path === 'card' && grant.endsAt.getTime() > now.getTime());
    if (inTrial) {
      result.trialingUsers += 1;
      continue;
    }

    // A prepaid plan ends at its expiry and nothing renews it.
    const prepaid =
      sub.billingProvider !== null || sub.dLocalPaymentId !== null;
    if (
      prepaid &&
      (!sub.expiresAt || sub.expiresAt.getTime() <= now.getTime())
    ) {
      continue;
    }

    const months = sub.planType ? PLAN_MONTHS[sub.planType] : undefined;
    const amount = Number(sub.amountUsd);
    if (!months || !(amount > 0)) continue;

    mrr += amount / months;
    result.payingUsers += 1;
    if (months === 1) result.monthlyUsers += 1;
    else if (months === 4) result.fourMonthUsers += 1;
    else result.annualUsers += 1;
  }

  result.mrr = round2(mrr);
  result.arr = round2(mrr * 12);
  return result;
}
