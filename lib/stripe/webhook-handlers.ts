/**
 * Stripe Webhook Event Handlers
 *
 * Handles Stripe webhook events for subscription lifecycle:
 * - checkout.session.completed - User completed payment
 * - customer.subscription.updated - Subscription details changed
 * - customer.subscription.deleted - Subscription cancelled
 * - invoice.payment_failed - Payment failed
 * - invoice.payment_succeeded - Payment successful
 *
 * @module lib/stripe/webhook-handlers
 */

import 'server-only';

import type Stripe from 'stripe';

import { prisma } from '@/lib/db/prisma';
import {
  RESELLER_WHOLESALE_KIND,
  applyStripeReversal,
  handleWholesaleCheckoutCompleted,
} from '@/lib/reseller/stripe-wholesale';
import {
  getInvoiceMonthsById,
  getStripeClient,
  releaseSubscriptionSchedule,
} from '@/lib/stripe/stripe';
import {
  sendPaymentFailedEmail,
  sendPaymentReceiptEmail,
  sendSubscriptionCanceledEmail,
  sendAffiliateCommissionEmail,
} from '@/lib/email/subscription-emails';
import { sendSubscriptionConfirmationEmail } from '@/lib/email/email';
import { calculateFullBreakdown } from '@/lib/affiliate/commission-calculator';
import {
  commissionMonthsBefore,
  commissionWindow,
  type CommissionBillingInterval,
} from '@/lib/affiliate/constants';
import {
  getAffiliateConfigFromDB,
  getAnnualPriceUsd,
  getBasePriceUsd,
  getFourMonthPriceUsd,
} from '@/lib/affiliate/db';
import {
  addCalendarMonths,
  cadenceForPeriod,
  cadenceForPlanType,
  type PlanCadence,
} from '@/lib/billing/plan-cadence';
import { cardCheckoutConflictOf } from '@/lib/billing/held-plan';
import { releaseUnpaidOrdersQuietly } from '@/lib/remittance/release-unpaid';
import {
  clearedPrepaidFields,
  isNonStripePrepaidRow,
} from '@/lib/billing/prepaid';
import { enforceOneTrialPerCard } from '@/lib/stripe/card-trial-guard';
import { parkDuplicateCardPayment } from '@/lib/stripe/duplicate-card-payment';
import { effectiveRate } from '@/lib/affiliate/effective-rate';
import { invoicePlan } from '@/lib/stripe/invoice-plan';
import {
  isResellerSubscriptionProvider,
  providerOf,
  scheduleIdOf,
} from '@/lib/stripe/subscription-actions';
import { isPricingV2Enabled } from '@/lib/billing/pricing-flag';
import { tierForStripeStatus } from '@/lib/stripe/tier-rule';
import { getPlanTerms } from '@/lib/billing/plan-terms';

/**
 * Subscription/AffiliateProfile no longer carry a `user` relation (Session
 * 2-3 FK audit dropped it) — look the contact fields up separately by
 * `userId` instead of a relation include.
 */
async function getUserContact(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, name: true },
  });
}

/**
 * When the period just paid ends: a year out, four calendar months out, or 30
 * days for monthly (and for anything unknown). The renewal webhooks that follow
 * overwrite it with Stripe's own `current_period_end`.
 */
function nextBillingDateFor(cadence: PlanCadence | null): Date {
  const now = new Date();
  if (cadence?.months === 12) {
    now.setFullYear(now.getFullYear() + 1);
    return now;
  }
  if (cadence && cadence.months > 1) {
    return addCalendarMonths(now, cadence.months);
  }
  now.setDate(now.getDate() + 30);
  return now;
}

/** The commission interval of an invoice that covers `months` months of PRO. */
function commissionIntervalForMonths(
  months: number
): CommissionBillingInterval {
  if (months >= 12) return 'year';
  return months === 4 ? 'four_month' : 'month';
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CHECKOUT COMPLETED
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Handle checkout.session.completed event
 *
 * Called when user successfully completes Stripe Checkout.
 * Creates subscription record and upgrades user to PRO tier.
 *
 * @param session - Stripe Checkout Session object
 */
export async function handleCheckoutCompleted(
  session: Stripe.Checkout.Session
): Promise<void> {
  // A reseller's wholesale payment carries no userId: route it BEFORE the userId guard (H-18).
  if (session.metadata?.['kind'] === RESELLER_WHOLESALE_KIND) {
    await handleWholesaleCheckoutCompleted(session);
    return;
  }

  const userId = session.metadata?.['userId'];

  if (!userId) {
    console.error('[Webhook] No userId in checkout session metadata');
    return;
  }

  const customerId = session.customer as string;
  const subscriptionId = session.subscription as string;

  if (!customerId || !subscriptionId) {
    console.error('[Webhook] Missing customer or subscription ID');
    return;
  }

  try {
    // A payment that arrives while the account already holds another PRO plan
    // would erase it (the write below clears its prepaid columns and replaces
    // the row) or leave two card subscriptions billing. The account is left as
    // it was and the new subscription is parked for an admin to refund.
    const heldPlan = await prisma.subscription.findUnique({
      where: { userId },
      select: {
        status: true,
        stripeSubscriptionId: true,
        dLocalPaymentId: true,
        billingProvider: true,
        expiresAt: true,
      },
    });
    const conflict = cardCheckoutConflictOf(heldPlan, subscriptionId);
    if (conflict) {
      await parkDuplicateCardPayment({
        userId,
        sessionId: session.id,
        subscriptionId,
        customerId,
        held: conflict,
      });
      return;
    }

    // Determine billing period from session metadata or line items
    const metadataPeriod = session.metadata?.['billingPeriod'];
    const billingPeriod: 'monthly' | 'four_month' | 'yearly' =
      metadataPeriod === 'yearly' || metadataPeriod === 'four_month'
        ? metadataPeriod
        : 'monthly';
    // A private monthly offer (checkout metadata `offerId`) was bought at the
    // price copied onto the offer when it was sent, not at the public monthly
    // price. Only an offer of THIS user counts; anything else is ignored and
    // the session is treated as an ordinary purchase.
    const offerId = session.metadata?.['offerId'];
    const offer = offerId
      ? await prisma.privateOffer.findFirst({
          where: { id: offerId, userId },
          select: { id: true, priceUsd: true },
        })
      : null;
    // The PRO price checkout charged: the admin's SystemConfig price.
    const amountUsd = offer
      ? Number(offer.priceUsd)
      : billingPeriod === 'yearly'
        ? await getAnnualPriceUsd()
        : billingPeriod === 'four_month'
          ? await getFourMonthPriceUsd()
          : await getBasePriceUsd();

    // Update user tier to PRO
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        tier: 'PRO',
        hasUsedFreeTrial: true,
        trialStatus: 'CONVERTED',
        trialConvertedAt: new Date(),
      },
    });

    // Calculate next billing date based on billing period
    const cadence = cadenceForPeriod(billingPeriod);
    const nextBillingDate = nextBillingDateFor(cadence);

    // Map billing period to plan type
    const planType = cadence?.planType ?? 'MONTHLY';

    // Reserve the affiliate code (if any) BEFORE writing the subscription so
    // its id can be stamped in the same write -- and so a stale id from a
    // prior, abandoned signup (this user re-subscribing without a code this
    // time) is explicitly cleared rather than left dangling to wrongly
    // attribute a later renewal to the old affiliate. Reserving (marking
    // the code USED) still happens now, at checkout completion -- that's
    // what stops the SAME code being redeemed twice; only the commission
    // itself is deferred (see processAffiliateCommission, called from
    // handleInvoiceSucceeded once real money is actually collected).
    const affiliateCodeInput = session.metadata?.['affiliateCode'];
    const reservedAffiliateCode = affiliateCodeInput
      ? await reserveAffiliateCode(affiliateCodeInput, userId, subscriptionId)
      : null;

    // Create or update subscription record
    await prisma.subscription.upsert({
      where: { userId },
      update: {
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscriptionId,
        status: 'ACTIVE',
        amountUsd,
        planType,
        stripeCurrentPeriodEnd: nextBillingDate,
        expiresAt: nextBillingDate,
        affiliateCodeId: reservedAffiliateCode?.id ?? null,
        // A user who cancelled and subscribes again reuses this row: the new
        // subscription is not scheduled to end (S2).
        cancelAtPeriodEnd: false,
        cancelRequestedAt: null,
        cancellationReason: null,
        // ...and has no switch to monthly waiting on the old subscription (S3).
        pendingPlanType: null,
        pendingPlanEffectiveAt: null,
        stripeScheduleId: null,
        // ...and is no longer a prepaid plan (WP-P1): a bank-transfer or dLocal
        // marker left on the row would have the daily prepaid cron downgrade a
        // paying card subscriber.
        ...clearedPrepaidFields(),
      },
      create: {
        userId,
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscriptionId,
        status: 'ACTIVE',
        amountUsd,
        planType,
        stripeCurrentPeriodEnd: nextBillingDate,
        expiresAt: nextBillingDate,
        affiliateCodeId: reservedAffiliateCode?.id ?? null,
      },
    });

    // The offer is spent only now, when Stripe confirms the checkout: a customer
    // who abandons the payment page keeps it. An offer that expired while the
    // customer was paying is still honoured (the price was locked at checkout).
    // Replaying the webhook finds no ACTIVE or EXPIRED row and changes nothing.
    if (offer) {
      await prisma.privateOffer.updateMany({
        where: { id: offer.id, userId, status: { in: ['ACTIVE', 'EXPIRED'] } },
        data: {
          status: 'REDEEMED',
          redeemedAt: new Date(),
          stripeSessionId: session.id,
        },
      });
    }

    // A card plan now exists, so an unpaid bank-transfer order must not be paid
    // as well. One already in review stays for the admin, whose approval
    // refuses a live card subscription. Unpaid remittance orders end the same
    // way, with their float reserve and queue charge given back.
    await prisma.transferOrder.updateMany({
      where: { userId, status: 'AWAITING_SLIP' },
      data: { status: 'EXPIRED' },
    });
    await releaseUnpaidOrdersQuietly(userId, 'CARD_CHECKOUT');

    // WP-B1: a checkout that attached the 7-day trial records the grant. The
    // upsert's empty `update` means a replayed webhook never moves the dates.
    // One free trial per card: a card that already had a trial on another
    // account has this one ended now (the first payment is taken at once), and
    // the grant is kept as a `duplicate` that began and ended together.
    // D-5: the confirmation below promises a free trial only when this checkout
    // attached one that still stands.
    let newTrial = false;
    if (session.metadata?.['trial'] === '1') {
      const startedAt = new Date();
      const card = await enforceOneTrialPerCard({
        userId,
        subscriptionId,
        customerId,
      });
      const { trialDays } = await getPlanTerms();
      // The guard answers for this delivery only: on a retry, a trial it ended
      // the first time can look untouched. Stripe says whether it still runs.
      newTrial = card.trialStands && (await isStillTrialing(subscriptionId));
      await prisma.trialGrant.upsert({
        where: { userId },
        create: {
          userId,
          path: 'card',
          startedAt,
          endsAt: card.trialStands
            ? new Date(startedAt.getTime() + trialDays * 24 * 60 * 60 * 1000)
            : startedAt,
          ...(card.trialStands ? {} : { excluded: 'duplicate' }),
        },
        update: {},
      });
    }

    // Send subscription confirmation email with correct tier features
    if (user.email) {
      await sendSubscriptionConfirmationEmail(
        user.email,
        user.name || 'User',
        'PRO',
        billingPeriod,
        amountUsd,
        undefined,
        { showTrial: newTrial }
      );
    }

    console.log(
      `[Webhook] User ${userId} upgraded to PRO (${billingPeriod} billing)`
    );
  } catch (error) {
    console.error('[Webhook] Error handling checkout completed:', error);
    throw error;
  }
}

/**
 * D-5: whether Stripe still has the subscription in its trial. When Stripe
 * cannot be asked, the answer is yes (the card guard's answer then stands):
 * reading this must never fail the webhook.
 */
async function isStillTrialing(subscriptionId: string): Promise<boolean> {
  try {
    const subscription =
      await getStripeClient().subscriptions.retrieve(subscriptionId);
    return subscription.status === 'trialing';
  } catch (error) {
    console.warn('[Webhook] Could not read the trial state:', error);
    return true;
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SUBSCRIPTION UPDATED
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Handle customer.subscription.updated event
 *
 * Called when subscription details change (payment method, status, etc.).
 * Syncs subscription status with database.
 *
 * @param subscription - Stripe Subscription object
 */
export async function handleSubscriptionUpdated(
  subscription: Stripe.Subscription
): Promise<void> {
  const subscriptionId = subscription.id;

  try {
    // Find subscription by Stripe subscription ID
    const dbSubscription = await prisma.subscription.findFirst({
      where: { stripeSubscriptionId: subscriptionId },
    });

    if (!dbSubscription) {
      console.error('[Webhook] Subscription not found:', subscriptionId);
      return;
    }

    // Map Stripe status to our SubscriptionStatus enum
    const status = mapStripeStatus(subscription.status);

    // Update subscription details. `cancelAtPeriodEnd` follows Stripe (B9), so
    // a cancellation scheduled or undone outside the cancel and resume routes
    // (Stripe's dashboard, a repair) is mirrored; when it is off, the "when"
    // and "why" of an earlier request go with it.
    const cancelAtPeriodEnd = subscription.cancel_at_period_end === true;

    // B9, the switch part (W5b): a scheduled switch to monthly has taken effect
    // when the subscription now bills monthly while the row still holds the
    // pending switch. That is phase 2 of the schedule starting at the renewal
    // date (observed in test mode: this event carries the item moving from the
    // yearly to the monthly price). The pending fields are cleared, and the
    // schedule, which stays attached to the subscription through phase 2 and
    // makes Stripe refuse `cancel_at_period_end`, is released.
    // Monthly means one month: a four-month item also bills per 'month' (with
    // an interval_count of 4) and must not end a pending switch to monthly.
    const recurring = subscription.items?.data?.[0]?.price?.recurring;
    const billsMonthly =
      recurring?.interval === 'month' && (recurring.interval_count ?? 1) === 1;
    const switchTookEffect =
      dbSubscription.pendingPlanType === 'MONTHLY' && billsMonthly;

    await prisma.subscription.update({
      where: { id: dbSubscription.id },
      data: {
        status,
        stripeCurrentPeriodEnd: new Date(
          subscription.current_period_end * 1000
        ),
        expiresAt: new Date(subscription.current_period_end * 1000),
        cancelAtPeriodEnd,
        ...(!cancelAtPeriodEnd && {
          cancelRequestedAt: null,
          cancellationReason: null,
        }),
        ...(switchTookEffect && {
          pendingPlanType: null,
          pendingPlanEffectiveAt: null,
          stripeScheduleId: null,
        }),
      },
    });

    if (switchTookEffect) {
      const scheduleId =
        scheduleIdOf(subscription.schedule) ?? dbSubscription.stripeScheduleId;
      if (scheduleId) {
        try {
          await releaseSubscriptionSchedule(scheduleId);
        } catch (releaseError) {
          // Not fatal: the cancel route releases any schedule it finds before
          // cancelling, so the user is never stuck. Logged to be seen.
          console.error(
            '[Webhook] Could not release the finished switch schedule:',
            releaseError
          );
        }
      }
      console.log(
        `[Webhook] Subscription ${subscriptionId} switched to monthly billing`
      );
    }

    // Remove PRO only when the tier rule says FREE (canceled, unpaid, ...).
    // `past_due` keeps PRO through Stripe's retry window (B1, decision E1).
    // PRO is never granted here: invoice.payment_succeeded restores it, and a
    // late `past_due` event must not undo customer.subscription.deleted.
    if (tierForStripeStatus(subscription.status) === 'FREE') {
      await prisma.user.update({
        where: { id: dbSubscription.userId },
        data: { tier: 'FREE' },
      });

      console.log(
        `[Webhook] User ${dbSubscription.userId} downgraded due to subscription status: ${subscription.status}`
      );
    }

    console.log(
      `[Webhook] Subscription ${subscriptionId} updated to status: ${status}`
    );
  } catch (error) {
    console.error('[Webhook] Error handling subscription updated:', error);
    throw error;
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SUBSCRIPTION DELETED
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Handle customer.subscription.deleted event
 *
 * Called when subscription is cancelled or expires.
 * Downgrades user to FREE tier and sends cancellation email.
 *
 * @param subscription - Stripe Subscription object
 */
export async function handleSubscriptionDeleted(
  subscription: Stripe.Subscription
): Promise<void> {
  const subscriptionId = subscription.id;

  try {
    // Find subscription by Stripe subscription ID
    const dbSubscription = await prisma.subscription.findFirst({
      where: { stripeSubscriptionId: subscriptionId },
    });

    if (!dbSubscription) {
      console.error('[Webhook] Subscription not found:', subscriptionId);
      return;
    }

    // Get the cancel_at date from Stripe subscription (when access ends)
    const cancelAt = subscription.cancel_at
      ? new Date(subscription.cancel_at * 1000)
      : new Date(); // If no cancel_at, access ends immediately

    // Update user tier to FREE
    await prisma.user.update({
      where: { id: dbSubscription.userId },
      data: {
        tier: 'FREE',
        trialStatus: 'CANCELLED',
        trialCancelledAt: new Date(),
      },
    });

    // Update subscription status to CANCELLED. Recurring-commission
    // follow-up: also clears affiliateCodeId explicitly -- renewals stop
    // credit naturally once Stripe sends no further invoices, but clearing
    // this here makes "commission stops on cancellation" an explicit,
    // testable guarantee rather than relying only on that implicit absence.
    await prisma.subscription.update({
      where: { id: dbSubscription.id },
      data: { status: 'CANCELED', affiliateCodeId: null },
    });

    // Send subscription canceled email with access end date
    const cancelUser = await getUserContact(dbSubscription.userId);
    if (cancelUser?.email) {
      await sendSubscriptionCanceledEmail(
        cancelUser.email,
        cancelUser.name || 'User',
        'PRO',
        cancelAt
      );
    }

    console.log(
      `[Webhook] User ${dbSubscription.userId} subscription deleted, downgraded to FREE`
    );
  } catch (error) {
    console.error('[Webhook] Error handling subscription deleted:', error);
    throw error;
  }
}

/**
 * The subscription row an invoice belongs to (H-12). An invoice that names its
 * Stripe subscription resolves by that id first, so a stale `stripeCustomerId`
 * on another row cannot be picked; otherwise, and when no row holds that id
 * (a redeemed reseller code clears it), by Stripe customer id. A prepaid pass
 * is never returned that way (D-2), and the provider guard in the caller then
 * skips a closed reseller row.
 */
async function findSubscriptionForInvoice(
  invoice: Stripe.Invoice,
  customerId: string
) {
  const stripeSubscriptionId =
    typeof invoice.subscription === 'string'
      ? invoice.subscription
      : (invoice.subscription?.id ?? null);
  if (stripeSubscriptionId) {
    const bySubscription = await prisma.subscription.findFirst({
      where: { stripeSubscriptionId },
    });
    if (bySubscription) return bySubscription;
  }
  const byCustomer = await prisma.subscription.findFirst({
    where: { stripeCustomerId: customerId },
  });
  // The invoice of another subscription must not be applied to a row that
  // holds a live plan of its own: a parked duplicate checkout (see
  // parkDuplicateCardPayment) is still invoiced on the same Stripe customer. A
  // dead row still matches, so the first invoice of a returning customer can
  // arrive before the checkout event.
  if (
    stripeSubscriptionId &&
    cardCheckoutConflictOf(byCustomer, stripeSubscriptionId)
  ) {
    console.warn(
      '[Webhook] Ignoring the invoice of a subscription the account does not hold:',
      stripeSubscriptionId
    );
    return null;
  }
  if (isNonStripePrepaidRow(byCustomer, stripeSubscriptionId)) {
    console.warn(
      '[Webhook] Ignoring a Stripe invoice for a prepaid pass:',
      byCustomer?.userId
    );
    return null;
  }
  return byCustomer;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// INVOICE PAYMENT FAILED
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Handle invoice.payment_failed event
 *
 * Called when payment fails (expired card, insufficient funds, etc.).
 * Sends payment failure email. User keeps PRO for 3-day grace period.
 *
 * @param invoice - Stripe Invoice object
 */
export async function handleInvoiceFailed(
  invoice: Stripe.Invoice
): Promise<void> {
  const customerId = invoice.customer as string;

  if (!customerId) {
    console.error('[Webhook] No customer ID in invoice');
    return;
  }

  try {
    // Find the subscription by the invoice's own Stripe subscription id when
    // it has one, else by Stripe customer ID (H-12).
    const dbSubscription = await findSubscriptionForInvoice(
      invoice,
      customerId
    );

    if (!dbSubscription) {
      console.error(
        '[Webhook] Subscription not found for customer:',
        customerId
      );
      return;
    }

    // A reseller plan is never billed by Stripe: a leftover stripeCustomerId on
    // a RESELLER_* row must not receive a payment-failed e-mail (which would
    // carry a price) or be moved to PAST_DUE (H-12).
    if (isResellerSubscriptionProvider(providerOf(dbSubscription))) {
      console.warn(
        '[Webhook] Ignoring a Stripe invoice for a reseller plan:',
        dbSubscription.userId
      );
      return;
    }

    // Get failure reason
    const failureReason =
      invoice.last_finalization_error?.message || 'Payment method declined';

    // Send payment failed email
    const failedUser = await getUserContact(dbSubscription.userId);
    if (failedUser?.email) {
      await sendPaymentFailedEmail(
        failedUser.email,
        failedUser.name || 'User',
        failureReason,
        // This subscriber's own price and period (existing subscribers
        // keep theirs)
        Number(dbSubscription.amountUsd) ||
          (dbSubscription.planType === 'YEARLY'
            ? await getAnnualPriceUsd()
            : dbSubscription.planType === 'FOUR_MONTH'
              ? await getFourMonthPriceUsd()
              : await getBasePriceUsd()),
        dbSubscription.planType === 'YEARLY'
          ? 'yearly'
          : dbSubscription.planType === 'FOUR_MONTH'
            ? 'four_month'
            : 'monthly',
        undefined,
        // A monthly plan that is no longer on sale: the billing page's rule
        dbSubscription.planType === 'MONTHLY' &&
          providerOf(dbSubscription) === 'STRIPE' &&
          isPricingV2Enabled()
      );
    }

    // Update subscription status to PAST_DUE
    await prisma.subscription.update({
      where: { id: dbSubscription.id },
      data: { status: 'PAST_DUE' },
    });

    // Note: We don't immediately downgrade - Stripe will handle retries
    // and eventually send customer.subscription.deleted if all retries fail

    console.log(
      `[Webhook] Payment failed for user ${dbSubscription.userId}: ${failureReason}`
    );
  } catch (error) {
    console.error('[Webhook] Error handling invoice failed:', error);
    throw error;
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// INVOICE PAYMENT SUCCEEDED
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Handle invoice.payment_succeeded event
 *
 * Called when monthly payment is successful.
 * Updates billing date and sends receipt email.
 *
 * @param invoice - Stripe Invoice object
 */
export async function handleInvoiceSucceeded(
  invoice: Stripe.Invoice
): Promise<void> {
  const customerId = invoice.customer as string;

  if (!customerId) {
    console.error('[Webhook] No customer ID in invoice');
    return;
  }

  // Skip if this is a $0 invoice (trial period)
  if ((invoice.amount_paid || 0) === 0) {
    console.log('[Webhook] Skipping $0 invoice (trial period)');
    return;
  }

  try {
    // Find the subscription by the invoice's own Stripe subscription id when
    // it has one, else by Stripe customer ID (H-12).
    const dbSubscription = await findSubscriptionForInvoice(
      invoice,
      customerId
    );

    if (!dbSubscription) {
      console.error(
        '[Webhook] Subscription not found for customer:',
        customerId
      );
      return;
    }

    // A reseller plan is never billed by Stripe: never overwrite its expiry,
    // price or status from a Stripe invoice (H-12).
    if (isResellerSubscriptionProvider(providerOf(dbSubscription))) {
      console.warn(
        '[Webhook] Ignoring a Stripe invoice for a reseller plan:',
        dbSubscription.userId
      );
      return;
    }

    // Billing period and list price from the invoice's own price line (not
    // from the amount paid: the PRO price is admin-editable)
    const amountPaid = invoice.amount_paid || 0;
    const {
      planType: invoicePlanType,
      months,
      listPriceUsd,
    } = invoicePlan(invoice);
    // An invoice line that is not a PRO cadence leaves the stored plan as it is
    // (monthly for a row that never had one) instead of guessing.
    const planType = invoicePlanType ?? dbSubscription.planType ?? 'MONTHLY';

    // Calculate next billing date based on the plan the invoice bills
    const nextBillingDate = nextBillingDateFor(cadenceForPlanType(planType));

    // Update subscription with new billing period
    await prisma.subscription.update({
      where: { id: dbSubscription.id },
      data: {
        status: 'ACTIVE',
        stripeCurrentPeriodEnd: nextBillingDate,
        expiresAt: nextBillingDate,
        renewalReminderSent: false,
        planType,
        ...(listPriceUsd !== null && { amountUsd: listPriceUsd }),
      },
    });

    // Ensure user is PRO (in case they were past_due)
    await prisma.user.update({
      where: { id: dbSubscription.userId },
      data: { tier: 'PRO' },
    });

    // Credit the referring affiliate's commission now that real money has
    // actually been collected -- deferred from checkout.session.completed
    // (davintrade-vat-stack follow-up fix) because the 7-day trial means no
    // charge happens there yet; crediting it that early paid affiliates on
    // signups that later failed to pay or were cancelled during the trial.
    // Recurring-commission follow-up: fires on EVERY qualifying invoice (not
    // just the first) up to MAX_RECURRING_COMMISSION_MONTHS of lifetime,
    // counted in months covered (decision E4) -- see
    // processAffiliateCommission's own doc comment. `dbSubscription` is the
    // row as it was before this invoice, so its planType is the plan the
    // earlier invoices were billed on.
    if (dbSubscription.affiliateCodeId) {
      await processAffiliateCommission(
        dbSubscription.id,
        dbSubscription.affiliateCodeId,
        dbSubscription.userId,
        dbSubscription.stripeSubscriptionId,
        amountPaid / 100,
        invoice.id,
        commissionIntervalForMonths(months),
        cadenceForPlanType(dbSubscription.planType)?.months ?? 1
      );
    }

    // Persist the tax breakdown for OSS filing / threshold monitoring
    // (davintrade-vat-stack, Nuance 1: invoice_pdf/hosted_invoice_url and
    // the finalized tax_rate only exist on this event, never on
    // checkout.session.completed). Upserted on stripeInvoiceId so Stripe's
    // at-least-once webhook delivery stays idempotent.
    const taxRecord = extractInvoiceTaxRecord(invoice);
    await prisma.invoice.upsert({
      where: { stripeInvoiceId: invoice.id },
      update: {
        invoicePdf: taxRecord.invoicePdf,
        hostedInvoiceUrl: taxRecord.hostedInvoiceUrl,
        amountTotal: taxRecord.amountTotal,
        taxAmount: taxRecord.taxAmount,
        taxRate: taxRecord.taxRate,
        taxCountry: taxRecord.taxCountry,
        customerTaxId: taxRecord.customerTaxId,
        reverseCharge: taxRecord.reverseCharge,
        paidAt: taxRecord.paidAt,
      },
      create: {
        userId: dbSubscription.userId,
        subscriptionId: dbSubscription.id,
        stripeInvoiceId: invoice.id,
        stripeCustomerId: customerId,
        ...taxRecord,
      },
    });

    // Send payment receipt email
    const receiptUser = await getUserContact(dbSubscription.userId);
    if (receiptUser?.email) {
      await sendPaymentReceiptEmail(
        receiptUser.email,
        receiptUser.name || 'User',
        amountPaid / 100, // Convert cents to dollars
        nextBillingDate,
        invoice.invoice_pdf || undefined
      );
    }

    console.log(
      `[Webhook] Payment succeeded for user ${dbSubscription.userId}, amount: $${amountPaid / 100} (${planType})`
    );
  } catch (error) {
    console.error('[Webhook] Error handling invoice succeeded:', error);
    throw error;
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CHARGE REFUNDED / DISPUTED (affiliate commission clawback)
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Reseller wholesale payments (design 5.3.E, H-18): true when `paymentIntent` belongs to a wholesale
 * settlement and the refund / dispute was applied to it. A failed lookup is logged and answers
 * false, so a customer's refund clawback never depends on the reseller tables.
 */
async function applyResellerReversal(
  kind: 'REFUND' | 'DISPUTE',
  paymentIntent: string | { id: string } | null | undefined,
  fullRefund: boolean,
  eventObjectId: string
): Promise<boolean> {
  const paymentIntentId =
    typeof paymentIntent === 'string' ? paymentIntent : paymentIntent?.id;
  if (!paymentIntentId) return false;
  try {
    return await applyStripeReversal({
      paymentIntentId,
      kind,
      fullRefund,
      eventObjectId,
    });
  } catch (error) {
    console.error('[Webhook] Reseller settlement reversal failed:', error);
    return false;
  }
}

/**
 * Handle charge.refunded event
 *
 * Cancels the affiliate commission tied to this customer's subscription
 * if it hasn't been paid out yet. Completes the commission-hold design
 * (davintrade-vat-stack follow-up): the hold window
 * (SystemConfig.affiliate_commission_approval_days) only delays payout --
 * this is what actually acts on a refund arriving during that window,
 * instead of letting a refunded sale's commission auto-approve regardless.
 *
 * @param charge - Stripe Charge object (refunded, full or partial)
 */
export async function handleChargeRefunded(
  charge: Stripe.Charge
): Promise<void> {
  if (
    await applyResellerReversal(
      'REFUND',
      charge.payment_intent,
      charge.refunded === true,
      charge.id
    )
  ) {
    return;
  }
  const customerId =
    typeof charge.customer === 'string' ? charge.customer : charge.customer?.id;
  const invoiceId =
    typeof charge.invoice === 'string' ? charge.invoice : charge.invoice?.id;
  await cancelCommissionForRefundOrDispute(
    customerId ?? null,
    invoiceId ?? null,
    'refund'
  );
}

/**
 * Handle charge.dispute.created event
 *
 * Same clawback as handleChargeRefunded, but for a cardholder dispute
 * (chargeback) rather than a merchant-initiated refund. The dispute
 * payload only carries the charge id, not the customer, so the charge is
 * fetched to resolve it.
 *
 * @param dispute - Stripe Dispute object
 */
export async function handleChargeDisputeCreated(
  dispute: Stripe.Dispute
): Promise<void> {
  try {
    const chargeId =
      typeof dispute.charge === 'string' ? dispute.charge : dispute.charge.id;
    const charge = await getStripeClient().charges.retrieve(chargeId);
    if (
      await applyResellerReversal(
        'DISPUTE',
        dispute.payment_intent ?? charge.payment_intent,
        false,
        dispute.id
      )
    ) {
      return;
    }
    const customerId =
      typeof charge.customer === 'string'
        ? charge.customer
        : charge.customer?.id;
    const invoiceId =
      typeof charge.invoice === 'string' ? charge.invoice : charge.invoice?.id;
    await cancelCommissionForRefundOrDispute(
      customerId ?? null,
      invoiceId ?? null,
      'dispute'
    );
  } catch (error) {
    console.error('[Webhook] Error resolving disputed charge:', error);
  }
}

/**
 * Shared clawback logic for both events above.
 *
 * - PENDING or APPROVED (not yet disbursed): cancelled, and both the
 *   affiliate's pendingCommissions and totalEarnings are reversed --
 *   symmetric with how they were incremented when the commission was
 *   created.
 * - Already PAID: cannot be silently reversed (the money already left for
 *   the affiliate) -- logged prominently for manual recovery instead of
 *   attempted automatically.
 * - Already CANCELLED, or no commission at all for this customer: no-op
 *   (idempotent against webhook redelivery, and the common case of a
 *   refund with no affiliate code involved at all).
 *
 * Recurring-commission follow-up: a subscription can now have up to
 * getMaxCommissionCycles() separate Commission rows (one per billing
 * cycle), so this must claw back the ONE row tied to the specific invoice
 * that was actually refunded/disputed -- not just whichever commission for
 * the subscription happens to be found first. Falls back to the
 * subscription-wide lookup only when the invoice id can't be resolved.
 */
async function cancelCommissionForRefundOrDispute(
  customerId: string | null,
  invoiceId: string | null,
  reason: 'refund' | 'dispute'
): Promise<void> {
  if (!customerId) {
    console.error(`[Webhook] No customer ID on ${reason} event`);
    return;
  }

  try {
    const dbSubscription = await prisma.subscription.findFirst({
      where: { stripeCustomerId: customerId },
    });

    if (!dbSubscription?.stripeSubscriptionId) {
      console.log(
        `[Webhook] No subscription found for ${reason} event customer:`,
        customerId
      );
      return;
    }

    const commission = invoiceId
      ? await prisma.commission.findFirst({
          where: {
            subscriptionId: dbSubscription.stripeSubscriptionId,
            stripeInvoiceId: invoiceId,
          },
        })
      : await prisma.commission.findFirst({
          where: { subscriptionId: dbSubscription.stripeSubscriptionId },
        });

    if (!commission) {
      // The common case: most refunds/disputes involve no affiliate code at all.
      return;
    }

    if (commission.status === 'CANCELLED') {
      return;
    }

    if (commission.status === 'PAID') {
      // Money already left for the affiliate -- can't silently reverse a
      // disbursement that already happened. Instead, net it against their
      // NEXT payout: create a negative-amount Commission row referencing
      // the original, immediately APPROVED (this is a correction, not a
      // new earning, so it doesn't need the trial-safety hold). No changes
      // needed to CommissionAggregator/buildCommissionSummary -- both
      // already just sum commissionAmount across rows, so a negative row
      // nets out automatically wherever it's read.
      try {
        await prisma.commission.create({
          data: {
            affiliateProfileId: commission.affiliateProfileId,
            affiliateCodeId: commission.affiliateCodeId,
            userId: commission.userId,
            subscriptionId: commission.subscriptionId,
            grossRevenue: Number(commission.grossRevenue) * -1,
            discountAmount: Number(commission.discountAmount) * -1,
            netRevenue: Number(commission.netRevenue) * -1,
            commissionAmount: Number(commission.commissionAmount) * -1,
            status: 'APPROVED',
            approvedAt: new Date(),
            clawbackOfCommissionId: commission.id,
          },
        });
      } catch (createError) {
        // Remediation Tier 2 §6.1: clawbackOfCommissionId is unique in the
        // database, so a redelivered refund / dispute (or the same event at
        // money-service's endpoint too) cannot deduct a second time. The insert
        // comes first, so no counter below has moved yet.
        if (isUniqueViolation(createError)) {
          console.log(
            `[Webhook] Clawback already recorded for this commission -- skipping duplicate ${reason}`,
            { commissionId: commission.id }
          );
          return;
        }
        throw createError;
      }

      await prisma.affiliateProfile.update({
        where: { id: commission.affiliateProfileId },
        data: {
          totalEarnings: { decrement: Number(commission.commissionAmount) },
          pendingCommissions: {
            decrement: Number(commission.commissionAmount),
          },
        },
      });

      console.log(
        `[Webhook] Commission already PAID -- created a $${Number(commission.commissionAmount).toFixed(2)} clawback deduction for the next payout due to ${reason}`,
        {
          commissionId: commission.id,
          affiliateProfileId: commission.affiliateProfileId,
        }
      );
      return;
    }

    // PENDING or APPROVED -- cancel before it's ever (or further) disbursed.
    // The status change is a conditional update in the SAME transaction as the
    // counter reversal (mirrors money-service). The read above holds no lock,
    // so two deliveries of one refund both saw PENDING; with an unconditional
    // update both cancelled it and both reversed the affiliate's counters. Now
    // exactly one delivery changes the row (count 1) and reverses the counters;
    // the other finds it no longer PENDING/APPROVED (count 0). If the counter
    // update fails, the status change rolls back with it.
    const cancelled = await prisma.$transaction(async (tx) => {
      const changed = await tx.commission.updateMany({
        where: { id: commission.id, status: { in: ['PENDING', 'APPROVED'] } },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      if (changed.count === 0) return false;

      await tx.affiliateProfile.update({
        where: { id: commission.affiliateProfileId },
        data: {
          totalCodesUsed: { decrement: 1 },
          totalEarnings: { decrement: Number(commission.commissionAmount) },
          pendingCommissions: {
            decrement: Number(commission.commissionAmount),
          },
        },
      });
      return true;
    });

    if (!cancelled) {
      // Either a concurrent delivery cancelled it (fine), or it was paid out
      // between the read above and now (the clawback row for a PAID
      // commission was not written). Say so; a human can tell which.
      console.warn(
        `[Webhook] Commission was no longer PENDING/APPROVED when the ${reason} arrived -- not cancelled again`,
        { commissionId: commission.id }
      );
      return;
    }

    console.log(`[Webhook] Commission cancelled due to ${reason}:`, {
      commissionId: commission.id,
      amount: Number(commission.commissionAmount),
    });
  } catch (error) {
    console.error(
      `[Webhook] Error cancelling commission for ${reason}:`,
      error
    );
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// HELPER FUNCTIONS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * True for Prisma's unique-constraint violation (P2002). Duck-typed on `code`
 * (not `instanceof`), like the other stores in lib/platform: the error crosses
 * the driver-adapter boundary and module registries.
 */
function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

/**
 * Extract the multi-jurisdiction tax breakdown from a finalized Stripe
 * invoice (davintrade-vat-stack, Section 4.1 "Nuance 1"). Pure/no I/O so
 * both the upsert `update` and `create` branches in handleInvoiceSucceeded
 * can share one source of truth for the field values.
 *
 * `reverseCharge` is a derived reporting flag (true when 0% tax was
 * applied to a customer with a validated VAT/tax ID on file) -- it does
 * not itself alter the Stripe-rendered invoice PDF, which is annotated via
 * the Stripe Dashboard invoice template memo (Section 6.2), not this code.
 */
function extractInvoiceTaxRecord(invoice: Stripe.Invoice): {
  amountTotal: number;
  taxAmount: number;
  taxRate: number;
  currency: string;
  taxCountry: string;
  customerTaxId: string | null;
  reverseCharge: boolean;
  invoicePdf: string | null;
  hostedInvoiceUrl: string | null;
  paidAt: Date | null;
} {
  const taxAmount = (invoice.tax ?? 0) / 100;
  const amountTotal = invoice.total / 100;

  const firstLineTaxRate = invoice.lines?.data?.[0]?.tax_rates?.[0];
  const taxRate = (firstLineTaxRate?.percentage ?? 0) / 100;

  const customerTaxId = invoice.customer_tax_ids?.[0]?.value || null;
  const paidAtEpoch = invoice.status_transitions?.paid_at;

  return {
    amountTotal,
    taxAmount,
    taxRate,
    currency: invoice.currency.toUpperCase(),
    taxCountry: invoice.customer_address?.country || 'UNKNOWN',
    customerTaxId,
    reverseCharge: taxRate === 0 && customerTaxId !== null,
    invoicePdf: invoice.invoice_pdf || null,
    hostedInvoiceUrl: invoice.hosted_invoice_url || null,
    paidAt: paidAtEpoch ? new Date(paidAtEpoch * 1000) : new Date(),
  };
}

/**
 * Map Stripe subscription status to our SubscriptionStatus enum
 *
 * @param stripeStatus - Stripe subscription status string
 * @returns SubscriptionStatus enum value
 */
function mapStripeStatus(
  stripeStatus: Stripe.Subscription.Status
): 'ACTIVE' | 'INACTIVE' | 'CANCELED' | 'PAST_DUE' | 'UNPAID' | 'TRIALING' {
  const statusMap: Record<
    Stripe.Subscription.Status,
    'ACTIVE' | 'INACTIVE' | 'CANCELED' | 'PAST_DUE' | 'UNPAID' | 'TRIALING'
  > = {
    active: 'ACTIVE',
    trialing: 'TRIALING',
    past_due: 'PAST_DUE',
    canceled: 'CANCELED',
    unpaid: 'UNPAID',
    incomplete: 'INACTIVE',
    incomplete_expired: 'INACTIVE',
    paused: 'INACTIVE',
  };

  return statusMap[stripeStatus] || 'INACTIVE';
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// AFFILIATE COMMISSION PROCESSING
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Reserve an affiliate code at checkout time (davintrade commission-timing
 * fix). Validates the code, then marks it USED so the SAME code can never
 * be redeemed twice -- this is a reservation, not a payout: no Commission
 * is created here. That's deliberate: at checkout.session.completed, a
 * 7-day trial means no money has actually been charged yet, so paying the
 * affiliate here would credit them before knowing whether the signup ever
 * converts. See processAffiliateCommission, called from
 * handleInvoiceSucceeded once the first real charge actually succeeds.
 *
 * @param code - Affiliate code string
 * @param userId - User who is redeeming the code
 * @param subscriptionId - Stripe subscription id created by this checkout
 * @returns The reserved AffiliateCode row, or null if not reservable
 */
async function reserveAffiliateCode(
  code: string,
  userId: string,
  subscriptionId: string
): Promise<{ id: string } | null> {
  try {
    const affiliateCode = await prisma.affiliateCode.findUnique({
      where: { code },
      include: { affiliateProfile: { select: { status: true } } },
    });

    if (!affiliateCode) {
      console.error('[Webhook] Affiliate code not found:', code);
      return null;
    }

    if (affiliateCode.status !== 'ACTIVE') {
      console.log(
        `[Webhook] Affiliate code ${code} is not active, skipping attribution`
      );
      return null;
    }

    // Same rule as money-service: a held affiliate takes no new attribution
    if (affiliateCode.affiliateProfile?.status !== 'ACTIVE') {
      console.log(
        `[Webhook] Affiliate of code ${code} is not active, skipping attribution`
      );
      return null;
    }

    // The ACTIVE check above is a plain read, so two checkouts redeeming one
    // code both pass it. The reservation itself is a conditional update (same
    // fix as money-service's processAffiliateConversion): only the call that
    // still finds the code ACTIVE flips it (count 1); the other matches nothing
    // (count 0) and the code is not reservable for it.
    const claimed = await prisma.affiliateCode.updateMany({
      where: { id: affiliateCode.id, status: 'ACTIVE' },
      data: {
        status: 'USED',
        usedAt: new Date(),
        usedBy: userId,
        subscriptionId,
      },
    });

    if (claimed.count === 0) {
      console.log(
        `[Webhook] Affiliate code ${code} was claimed by another checkout first, skipping attribution`
      );
      return null;
    }

    return { id: affiliateCode.id };
  } catch (error) {
    // Log but don't throw - we don't want to fail the checkout for affiliate issues
    console.error('[Webhook] Error reserving affiliate code:', error);
    return null;
  }
}

/**
 * Credit the referring affiliate's commission for a code reserved earlier
 * at checkout (davintrade commission-timing fix). Called from
 * handleInvoiceSucceeded on EVERY qualifying invoice -- not just the first
 * (recurring-commission follow-up) -- for as long as the subscription stays
 * active and the cycle cap below hasn't been reached.
 *
 * Cycle 1 (the original discounted signup) applies the code's
 * discountPercent, since that's the invoice the discount actually landed
 * on. Later invoices pay commission on the FULL, undiscounted price
 * (discountPercent 0) -- the Stripe coupon itself is `duration: 'once'`, so
 * the customer really is paying full price on every renewal; only the
 * affiliate's commission recurs, not the customer's discount.
 *
 * The cap is counted in MONTHS OF LIFETIME COVERED, not invoices (decision
 * E4): a monthly invoice covers 1 month, a yearly invoice 12, and the prorated
 * invoice of a monthly to yearly upgrade 12 (it starts the yearly period); the
 * commission is on the amount actually collected on that invoice. An invoice
 * earns commission when fewer than MAX_RECURRING_COMMISSION_MONTHS (24) months
 * came before it; one that crosses month 24 is paid in full and the next is
 * not. A subscription that never switches gets exactly the old result (24
 * monthly invoices, or 2 yearly ones). Once the cap is reached, or the
 * subscription is cancelled (handleSubscriptionDeleted clears
 * affiliateCodeId), no further commission is credited even though the
 * customer keeps paying.
 *
 * Idempotent per invoice (not per code): a redelivered invoice.payment_succeeded
 * (Stripe is at-least-once) must never pay the SAME invoice's commission
 * twice, but a genuinely later invoice (the next renewal) must still create
 * its own row.
 *
 * @param dbSubscriptionId - DB Subscription row id (to clear affiliateCodeId)
 * @param affiliateCodeId - The AffiliateCode reserved at checkout
 * @param userId - User who made the purchase
 * @param subscriptionId - Stripe subscription id (nullable to match the
 *   Subscription model's own stripeSubscriptionId type)
 * @param grossRevenueUsd - Actual amount collected on this invoice, in USD
 * @param stripeInvoiceId - The Stripe invoice this cycle's commission is for
 * @param interval - Billing interval of this invoice; the months it covers
 * @param fallbackPriorMonths - Months an earlier invoice counts for when
 *   Stripe cannot say (an older commission row with no invoice id, or no
 *   answer): the months of the plan the subscription had before this invoice
 */
async function processAffiliateCommission(
  dbSubscriptionId: string,
  affiliateCodeId: string,
  userId: string,
  subscriptionId: string | null,
  grossRevenueUsd: number,
  stripeInvoiceId: string,
  interval: CommissionBillingInterval,
  fallbackPriorMonths: number
): Promise<void> {
  try {
    const affiliateCode = await prisma.affiliateCode.findUnique({
      where: { id: affiliateCodeId },
    });

    if (!affiliateCode) {
      console.error(
        '[Webhook] Reserved affiliate code no longer exists:',
        affiliateCodeId
      );
      return;
    }

    // Prior cycles for this code, oldest last isn't needed -- just the
    // count and whether this exact invoice was already credited (webhook
    // redelivery guard).
    const priorCommissions = await prisma.commission.findMany({
      where: {
        affiliateCodeId: affiliateCode.id,
        clawbackOfCommissionId: null,
      },
      select: { stripeInvoiceId: true },
    });

    if (priorCommissions.some((c) => c.stripeInvoiceId === stripeInvoiceId)) {
      console.log(
        '[Webhook] Commission already credited for this invoice, skipping duplicate:',
        { code: affiliateCode.code, stripeInvoiceId }
      );
      return;
    }

    // E4: months of lifetime covered by the invoices that already earned a
    // commission. Stripe is asked only when there is one, and only for the
    // subscription's own invoices.
    let monthsByInvoiceId: Record<string, number> | null = null;
    if (priorCommissions.length > 0 && subscriptionId) {
      try {
        monthsByInvoiceId = await getInvoiceMonthsById(subscriptionId);
      } catch (error) {
        console.error(
          '[Webhook] Could not read the months of the earlier invoices; counting them as the previous plan:',
          error
        );
      }
    }
    const monthsBefore = commissionMonthsBefore(
      priorCommissions.map((c) => c.stripeInvoiceId),
      monthsByInvoiceId,
      fallbackPriorMonths
    );
    const window = commissionWindow(monthsBefore, interval);

    if (!window.payable) {
      // Cap was already reached on a prior cycle -- clear the attribution
      // defensively so future invoices skip this lookup entirely.
      await prisma.subscription.update({
        where: { id: dbSubscriptionId },
        data: { affiliateCodeId: null },
      });
      return;
    }

    const cycleNumber = priorCommissions.length + 1;
    const isFirstCycle = cycleNumber === 1;
    // A code keeps the percentages it was issued with, up to the current
    // SystemConfig ones: at 0 the program has no effect on any amount.
    const config = await getAffiliateConfigFromDB();
    const breakdown = calculateFullBreakdown(
      grossRevenueUsd,
      isFirstCycle
        ? effectiveRate(affiliateCode.discountPercent, config.discountPercent)
        : 0,
      effectiveRate(affiliateCode.commissionPercent, config.commissionPercent)
    );

    // Create commission record for this billing cycle.
    // Remediation Tier 2 §6.1: (affiliateCodeId, stripeInvoiceId) is unique in
    // the database. The priorCommissions read above holds no lock, so a
    // concurrent delivery of this same invoice (money-service's endpoint also
    // receives it, 4A-13) can pass that check too; the loser's insert is
    // refused here, before any counter below is touched.
    try {
      await prisma.commission.create({
        data: {
          affiliateProfileId: affiliateCode.affiliateProfileId,
          affiliateCodeId: affiliateCode.id,
          userId,
          subscriptionId,
          stripeInvoiceId,
          grossRevenue: breakdown.grossRevenue,
          discountAmount: breakdown.discountAmount,
          netRevenue: breakdown.netRevenue,
          commissionAmount: breakdown.commissionAmount,
          status: 'PENDING',
          earnedAt: new Date(),
        },
      });
    } catch (createError) {
      if (isUniqueViolation(createError)) {
        console.log(
          '[Webhook] Commission already credited by a concurrent delivery, skipping duplicate:',
          { code: affiliateCode.code, stripeInvoiceId }
        );
        return;
      }
      throw createError;
    }

    // Only clear the attribution once the cap is reached on THIS invoice --
    // otherwise leave it in place so the next renewal keeps crediting.
    if (window.capReached) {
      await prisma.subscription.update({
        where: { id: dbSubscriptionId },
        data: { affiliateCodeId: null },
      });
    }

    // Update affiliate profile stats
    const updatedProfile = await prisma.affiliateProfile.update({
      where: { id: affiliateCode.affiliateProfileId },
      data: {
        totalCodesUsed: { increment: 1 },
        totalEarnings: { increment: breakdown.commissionAmount },
        pendingCommissions: { increment: breakdown.commissionAmount },
      },
    });

    console.log(
      `[Webhook] Affiliate commission created (invoice ${cycleNumber}, months ${monthsBefore + 1}-${monthsBefore + window.months} of lifetime): $${breakdown.commissionAmount} for code ${affiliateCode.code}`
    );

    // Send commission notification email to affiliate
    const affiliateUser = await getUserContact(updatedProfile.userId);
    if (affiliateUser?.email) {
      await sendAffiliateCommissionEmail(
        affiliateUser.email,
        affiliateUser.name || 'Affiliate',
        affiliateCode.code,
        breakdown.commissionAmount,
        Number(updatedProfile.totalEarnings),
        undefined,
        // The rate this commission was computed with, not a fixed 20%
        breakdown.commissionPercent
      );
    }
  } catch (error) {
    // Log but don't throw - we don't want to fail invoice processing for
    // affiliate issues (the subscription/tax/receipt work above already
    // succeeded and must not be rolled back over this).
    console.error('[Webhook] Error processing affiliate commission:', error);
  }
}
