/**
 * Subscription API Route
 *
 * GET /api/subscription - Get user's current subscription
 * POST /api/subscription - Create/upgrade to PRO subscription (redirects to checkout)
 *
 * @module app/api/subscription/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import {
  VIEW_AS_DENIED_BODY,
  resolveViewAsSubject,
} from '@/lib/admin/user-view-as';
import { authOptions } from '@/lib/auth/auth-options';
import { prisma } from '@/lib/db/prisma';
import {
  getSubscription,
  getCustomerPaymentMethods,
  getOpenInvoiceUrl,
} from '@/lib/stripe/stripe';
import {
  allowedActionsOf,
  displayStateOf,
  effectivePendingPlan,
  isPaymentProblem,
  isResellerSubscriptionProvider,
  liveIntervalCountOf,
  liveIntervalOf,
  planTypeForInterval,
  providerOf,
  renewsAutomatically,
  scheduleIdOf,
  showsSubscription,
  type SubscriptionAction,
  type SubscriptionDisplayState,
  type SubscriptionProvider,
} from '@/lib/stripe/subscription-actions';
import { isPricingV2Enabled } from '@/lib/billing/pricing-flag';
import {
  DIRECTORY_PROFILE_SELECT,
  buildDirectoryItem,
} from '@/lib/reseller/directory';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Unified subscription response supporting both Stripe and dLocal
 */
interface SubscriptionResponse {
  tier: 'FREE' | 'PRO';
  status: string;
  /**
   * What the billing page may offer, decided here (plan §6): the server
   * refuses any action that is not in this list. Empty in admin view-as.
   */
  allowedActions: SubscriptionAction[];
  displayState: SubscriptionDisplayState;
  subscription: {
    id: string;
    status: string;
    provider: SubscriptionProvider; // Payment provider (prepaid ones: DLOCAL, BANK_TRANSFER, SKRILL, RESELLER_CODE, RESELLER_COMP)
    planType: string | null; // MONTHLY, YEARLY, THREE_DAY
    /** This subscriber's own price per billing period (USD), as charged */
    amountUsd: number | null;
    currentPeriodEnd: string | null; // For Stripe
    expiresAt: string | null; // NEW: For dLocal explicit expiry
    /**
     * Whether the plan renews by itself: a Stripe subscription does until its
     * cancellation is scheduled; a dLocal plan is prepaid and never does
     * (S4, W6).
     */
    renewsAutomatically: boolean;
    cancelAtPeriodEnd: boolean;
    trialEnd: string | null;
    paymentMethod: {
      brand: string;
      last4: string;
      expiryMonth: number;
      expiryYear: number;
    } | null;
    // NEW: dLocal-specific fields
    dLocalPaymentMethod: string | null;
    dLocalCountry: string | null;
    /**
     * Hosted invoice page of the latest open invoice ("Pay now"); only set
     * for a Stripe subscription whose renewal failed (PAST_DUE or UNPAID).
     */
    openInvoiceUrl: string | null;
    /**
     * A monthly Stripe plan while monthly is not on public sale: once it ends it
     * may not be possible to take it up again, so the cancel page says so first.
     */
    monthlyNotOnSale: boolean;
    /**
     * A switch to monthly billing waiting for the renewal date (W5b), else
     * null. `effectiveAt` is that date.
     */
    pendingPlanChange: {
      planType: 'MONTHLY';
      effectiveAt: string | null;
    } | null;
  } | null;
  // NEW (Session 6-1b): trial state, read from the User model. Additive
  // only — every existing consumer of this response is unaffected.
  trial: {
    status: string;
    convertedAt: string | null;
    cancelledAt: string | null;
    hasUsedFreeTrial: boolean;
    /** WP-B1b: when a trial ends (a no-card trial has no Subscription row to say). */
    endsAt: string | null;
    /**
     * Whether a card checkout started now would carry the single-use 7-day
     * trial: the account never used a trial and never subscribed. The same rule
     * as POST /api/checkout, so the pricing page promises only what checkout does.
     */
    eligibleForCardTrial: boolean;
    /** How the trial started (`TrialGrant.path`), null when there was none. */
    path: string | null;
    /**
     * Only for a free sample trial whose reseller the public directory shows
     * with contact details (verified, running contract, listing published):
     * what that card already says, so the customer can ask them for a pass.
     * Never a legal name, id, e-mail or contract.
     */
    resellerContact?: ResellerContact;
  };
}

interface ResellerContact {
  displayName: string;
  channel: string | null;
  handle: string | null;
}

/**
 * The public contact of the reseller whose free sample this account redeemed,
 * or undefined. What may be shown is decided by the public directory's own
 * builder, so a suspended reseller, an ended contract or a chat channel the
 * directory does not allow is hidden here too. A failed read only leaves the
 * contact out: it never costs the customer their billing page.
 */
async function publishedResellerContact(
  userId: string
): Promise<ResellerContact | undefined> {
  try {
    const sample = await prisma.sampleCode.findFirst({
      where: { redeemedByUserId: userId },
      select: { holderResellerId: true },
    });
    if (!sample?.holderResellerId) return undefined;
    // Through the profile's relation, as the public directory reads it: only the
    // admin operations touch the listing table itself.
    const profile = await prisma.resellerProfile.findUnique({
      where: { id: sample.holderResellerId },
      select: DIRECTORY_PROFILE_SELECT,
    });
    const card = profile ? buildDirectoryItem(profile, new Date()) : null;
    // Only a verified, published partner's card carries a name.
    if (!card?.displayName) return undefined;
    return {
      displayName: card.displayName,
      channel: card.publicContactChannel ?? null,
      handle: card.publicContactHandle ?? null,
    };
  } catch (error) {
    console.error(
      '[Subscription] Reseller contact unavailable:',
      error instanceof Error ? error.name : 'unknown error'
    );
    return undefined;
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// GET /api/subscription
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Get user's current subscription details
 *
 * @returns JSON response with subscription status and details
 *
 * @example Response (FREE tier):
 * {
 *   "tier": "FREE",
 *   "status": "none",
 *   "allowedActions": [],
 *   "displayState": "FREE",
 *   "subscription": null
 * }
 *
 * @example Response (PRO tier):
 * {
 *   "tier": "PRO",
 *   "status": "active",
 *   "allowedActions": ["update_card", "cancel"],
 *   "displayState": "ACTIVE",
 *   "subscription": {
 *     "id": "sub_xxx",
 *     "status": "active",
 *     "currentPeriodEnd": "2024-01-15T00:00:00.000Z",
 *     "cancelAtPeriodEnd": false,
 *     "trialEnd": null,
 *     "paymentMethod": {
 *       "brand": "visa",
 *       "last4": "4242",
 *       "expiryMonth": 12,
 *       "expiryYear": 2025
 *     }
 *   }
 * }
 */
export async function GET(
  request: NextRequest
): Promise<NextResponse<SubscriptionResponse | { error: string }>> {
  try {
    // Authenticate user
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Admin read-only "view as user": ?view_as=user reads the viewed user.
    const subject = await resolveViewAsSubject(request, session.user);
    if (subject.kind === 'denied') {
      return NextResponse.json(VIEW_AS_DENIED_BODY, { status: 403 });
    }
    const userId = subject.userId;

    // Get user with subscription from database
    // Explicit select: only the tier and trial fields this route returns
    // (never `password`, `twoFactorSecret`, tokens, ...).
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        tier: true,
        trialStatus: true,
        trialConvertedAt: true,
        trialCancelledAt: true,
        trialEndDate: true,
        hasUsedFreeTrial: true,
        hasUsedStripeTrial: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // User no longer carries a `subscription` relation (Session 2-3 FK
    // audit) — look it up separately by userId.
    // Explicit select (F21): a full-row read breaks the moment a column is
    // added and this code is deployed before its migration. Only what the
    // response below uses.
    const userSubscription = await prisma.subscription.findUnique({
      where: { userId },
      select: {
        id: true,
        status: true,
        planType: true,
        amountUsd: true,
        expiresAt: true,
        stripeCustomerId: true,
        stripeSubscriptionId: true,
        stripeCurrentPeriodEnd: true,
        dLocalPaymentId: true,
        billingProvider: true,
        dLocalPaymentMethod: true,
        dLocalCountry: true,
        cancelAtPeriodEnd: true,
        pendingPlanType: true,
        pendingPlanEffectiveAt: true,
      },
    });

    const grant = await prisma.trialGrant.findUnique({
      where: { userId },
      select: { path: true },
    });
    const resellerContact =
      grant?.path === 'sample_code'
        ? await publishedResellerContact(userId)
        : undefined;

    const trial = {
      status: user.trialStatus,
      convertedAt: user.trialConvertedAt?.toISOString() || null,
      cancelledAt: user.trialCancelledAt?.toISOString() || null,
      hasUsedFreeTrial: user.hasUsedFreeTrial,
      endsAt: user.trialEndDate?.toISOString() ?? null,
      eligibleForCardTrial:
        !user.hasUsedFreeTrial && !user.hasUsedStripeTrial && !userSubscription,
      path: grant?.path ?? null,
      ...(resellerContact && { resellerContact }),
    };

    // No subscription block for a FREE user, unless a failed payment is
    // waiting to be resolved: after UNPAID (or a PAST_DUE row downgraded before
    // the grace fix) the user must still see "Pay now" and "Update card" (B2).
    if (
      !userSubscription ||
      !showsSubscription(user.tier, userSubscription.status)
    ) {
      return NextResponse.json({
        tier: user.tier,
        status: 'none',
        allowedActions: [],
        displayState: 'FREE',
        subscription: null,
        trial,
      });
    }

    // Get Stripe subscription details if available
    let stripeSubscription = null;
    let paymentMethod = null;
    // True when this Stripe account does not have the stored subscription (for
    // example a test-mode id read with the live key). Nothing on it can be
    // charged, cancelled or updated, so the page must not offer to. Read only:
    // a wrong key would answer the same for every subscriber.
    let missingInStripe = false;

    if (userSubscription.stripeSubscriptionId) {
      try {
        stripeSubscription = await getSubscription(
          userSubscription.stripeSubscriptionId
        );

        // Get payment method if customer exists
        if (userSubscription.stripeCustomerId) {
          const paymentMethods = await getCustomerPaymentMethods(
            userSubscription.stripeCustomerId
          );

          const firstPaymentMethod = paymentMethods[0];
          if (firstPaymentMethod?.card) {
            const card = firstPaymentMethod.card;
            paymentMethod = {
              brand: card.brand,
              last4: card.last4,
              expiryMonth: card.exp_month,
              expiryYear: card.exp_year,
            };
          }
        }
      } catch (error) {
        // Only the subscription lookup counts, not the payment methods after it.
        missingInStripe =
          stripeSubscription === null &&
          (error as { code?: unknown } | null)?.code === 'resource_missing';
        console.error('[Subscription] Error fetching Stripe data:', error);
        // Continue without Stripe data - use database data
      }
    }

    // Determine payment provider
    const provider = providerOf(userSubscription);

    // W2: the page for paying the failed renewal. Looked up only for a Stripe
    // subscription in a failed-payment state, and not in admin view-as (the
    // admin cannot act on it; its absence also hides "Pay now").
    let openInvoiceUrl: string | null = null;
    if (
      !missingInStripe &&
      subject.kind === 'self' &&
      provider === 'STRIPE' &&
      userSubscription.stripeSubscriptionId &&
      isPaymentProblem(userSubscription.status)
    ) {
      try {
        openInvoiceUrl = await getOpenInvoiceUrl(
          userSubscription.stripeSubscriptionId
        );
      } catch (error) {
        console.error('[Subscription] Error fetching open invoice:', error);
        // "Update card" still works; only "Pay now" is missing.
      }
    }

    // Stripe's own answer wins when it was read (a cancellation can also be
    // scheduled or undone outside this app, and the webhook may lag); the
    // stored columns are the fallback. The period end matters twice: it is the
    // date the page promises ("PRO until ..."), and during a trial the stored
    // value is only an estimate until the first webhook corrects it.
    const cancelAtPeriodEnd =
      typeof stripeSubscription?.cancel_at_period_end === 'boolean'
        ? stripeSubscription.cancel_at_period_end
        : userSubscription.cancelAtPeriodEnd;
    const currentPeriodEnd =
      typeof stripeSubscription?.current_period_end === 'number'
        ? new Date(stripeSubscription.current_period_end * 1000)
        : userSubscription.stripeCurrentPeriodEnd;

    // The billing period the subscription runs on, and the switch to monthly
    // that is really waiting, both by Stripe's word when it was read (a schedule
    // released in its dashboard, or a renewal whose webhook is late, must not
    // leave a switch on the page).
    const liveInterval = stripeSubscription
      ? liveIntervalOf(stripeSubscription)
      : null;
    const planType =
      planTypeForInterval(
        liveInterval,
        liveIntervalCountOf(stripeSubscription)
      ) ?? userSubscription.planType;
    const pendingPlan = effectivePendingPlan(
      userSubscription,
      stripeSubscription
        ? {
            hasSchedule: scheduleIdOf(stripeSubscription.schedule) !== null,
            interval: liveInterval,
          }
        : null
    );
    // The row can say ACTIVE for a while after a trial checkout; Stripe's word
    // decides, so the trial-only wording and actions are right.
    const status =
      userSubscription.status === 'ACTIVE' &&
      stripeSubscription?.status === 'trialing'
        ? 'TRIALING'
        : userSubscription.status;

    // The date the switch takes effect: the one stored with it, else the end of
    // the paid period (the renewal).
    const pendingEffectiveAt = pendingPlan
      ? (pendingPlan.effectiveAt ?? currentPeriodEnd)
      : null;

    const actionFacts = {
      tier: user.tier,
      status,
      provider,
      openInvoiceUrl,
      viewing: subject.kind !== 'self',
      cancelAtPeriodEnd,
      currentPeriodEnd,
      planType,
      pendingPlanType: pendingPlan?.planType ?? null,
      expiresAt: userSubscription.expiresAt,
    };

    // Build unified response
    const response: SubscriptionResponse = {
      tier: user.tier,
      status: userSubscription.status,
      allowedActions: missingInStripe ? [] : allowedActionsOf(actionFacts),
      displayState: displayStateOf(actionFacts),
      subscription: {
        id: userSubscription.id,
        status: userSubscription.status,
        provider,
        planType,
        // A reseller plan never exposes a price (Clause 8.2): masked here even
        // though its stored amountUsd is already 0.
        amountUsd:
          isResellerSubscriptionProvider(provider) ||
          !(userSubscription.amountUsd > 0)
            ? null
            : userSubscription.amountUsd,
        currentPeriodEnd: missingInStripe
          ? null
          : currentPeriodEnd?.toISOString() || null,
        expiresAt: userSubscription.expiresAt?.toISOString() || null,
        renewsAutomatically:
          !missingInStripe && renewsAutomatically(actionFacts),
        cancelAtPeriodEnd,
        trialEnd: stripeSubscription?.trial_end
          ? new Date(stripeSubscription.trial_end * 1000).toISOString()
          : null,
        paymentMethod,
        dLocalPaymentMethod: userSubscription.dLocalPaymentMethod,
        dLocalCountry: userSubscription.dLocalCountry,
        openInvoiceUrl,
        monthlyNotOnSale:
          provider === 'STRIPE' &&
          planType === 'MONTHLY' &&
          isPricingV2Enabled(),
        pendingPlanChange: pendingPlan
          ? {
              planType: pendingPlan.planType,
              effectiveAt: pendingEffectiveAt?.toISOString() ?? null,
            }
          : null,
      },
      trial,
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error('[Subscription] Error fetching subscription:', error);
    return NextResponse.json(
      { error: 'Failed to fetch subscription' },
      { status: 500 }
    );
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// POST /api/subscription
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Create/upgrade to PRO subscription
 *
 * This endpoint redirects to the checkout endpoint since
 * all subscription creation goes through Stripe Checkout.
 *
 * @param request - Next.js request object
 * @returns JSON response redirecting to checkout
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  // Redirect to checkout endpoint
  // All subscription creation goes through Stripe Checkout
  const baseUrl = process.env['NEXTAUTH_URL'] || 'http://localhost:3000';

  try {
    // Forward the request to checkout endpoint
    const checkoutResponse = await fetch(`${baseUrl}/api/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        cookie: request.headers.get('cookie') || '',
      },
      body: JSON.stringify(await request.json().catch(() => ({}))),
    });

    const data = await checkoutResponse.json();

    if (!checkoutResponse.ok) {
      return NextResponse.json(data, { status: checkoutResponse.status });
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error('[Subscription] Error creating subscription:', error);
    return NextResponse.json(
      { error: 'Failed to create subscription' },
      { status: 500 }
    );
  }
}
