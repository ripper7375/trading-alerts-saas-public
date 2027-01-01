/**
 * Checkout API Route
 *
 * POST /api/checkout
 * Creates a Stripe Checkout session for PRO tier upgrade.
 *
 * @module app/api/checkout/route
 */

import {
  PRICE_UNAVAILABLE_BODY,
  PriceUnavailableError,
} from '@/lib/billing/price-unavailable';
import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { effectiveRate } from '@/lib/affiliate/effective-rate';
import {
  heldPlanKindOf,
  runningTrialEndOf,
  trialEndForCheckout,
} from '@/lib/billing/held-plan';
import {
  getAnnualPriceUsd,
  getBasePriceUsd,
  getDiscountPercent,
  getFourMonthPriceUsd,
} from '@/lib/affiliate/db';
import { authOptions } from '@/lib/auth/auth-options';
import { syncAccountLocaleFromRequest } from '@/lib/email/recipient-locale';
import { resolveCheckoutPeriod } from '@/lib/billing/plan-cadence';
import { isPricingV2Enabled } from '@/lib/billing/pricing-flag';
import {
  reportCodeGuess,
  reportForwardedCodeGuess,
} from '@/lib/security/user-ban/guess-signal';
import {
  type BillingPeriod,
  buildCheckoutIdempotencyKey,
  createCheckoutSession,
} from '@/lib/stripe/stripe';
import { prisma } from '@/lib/db/prisma';
import { shouldUseMoneyServiceForStripeWrite } from '@/lib/money-service/flags';
import {
  forwardWriteRequestToMoneyService,
  MoneyServiceError,
} from '@/lib/money-service/write-routes';
import { isPrivateOfferEnabled } from '@/lib/offers/offer-flag';
import {
  findValidOffer,
  type OfferDb,
  type ValidOffer,
} from '@/lib/offers/offer-rules';

/** The trailing `offerId` argument of the checkout helpers: present only for an offer. */
function offerArgument(offer: ValidOffer | null): [string] | [] {
  return offer ? [offer.id] : [];
}

/** One answer for every way an offer can be unusable, so it cannot be probed. */
function offerNotAvailable(): NextResponse {
  return NextResponse.json(
    {
      error: 'Offer not available',
      message: 'This offer is not available.',
      code: 'OFFER_NOT_AVAILABLE',
    },
    { status: 400 }
  );
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// POST /api/checkout
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Create Stripe Checkout session for PRO upgrade
 *
 * @param request - Next.js request object
 * @returns JSON response with checkout session URL or error
 *
 * @example Response (success):
 * {
 *   "sessionId": "cs_xxx",
 *   "url": "https://checkout.stripe.com/pay/cs_xxx"
 * }
 *
 * @example Response (error):
 * {
 *   "error": "Already subscribed",
 *   "message": "You are already on the PRO tier",
 *   "code": "ALREADY_PRO"
 * }
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    // Authenticate user
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json(
        {
          error: 'Unauthorized',
          message: 'You must be logged in to upgrade',
          code: 'UNAUTHORIZED',
        },
        { status: 401 }
      );
    }

    // The language the user is using now is what the mail this action causes
    // (a receipt, a renewal notice) is written in, including the ones sent later
    // without a request: put it on the account first.
    await syncAccountLocaleFromRequest(session.user.id, request);

    // Session 4A-10a: when the flag is on, money-service's StripeCheckoutController
    // (Session 4A-9 PORT) already re-implements every check below (already-PRO,
    // affiliate code validation, Stripe session creation) against the same schema --
    // forward the raw request there instead of running this logic twice.
    if (shouldUseMoneyServiceForStripeWrite()) {
      try {
        const data = await forwardWriteRequestToMoneyService(
          request,
          '/v1/stripe/checkout'
        );
        return NextResponse.json(data);
      } catch (error) {
        // Detection only: it never changes what is answered.
        reportForwardedCodeGuess({ user: session.user, request }, error);
        throw error;
      }
    }

    const { id: userId, email, tier } = session.user;
    const nowMs = Date.now();

    // Validate email exists
    if (!email) {
      return NextResponse.json(
        {
          error: 'Email required',
          message: 'Your account must have an email address to upgrade',
          code: 'EMAIL_REQUIRED',
        },
        { status: 400 }
      );
    }

    // Look up first: `Subscription.userId` is unique, so a returning row
    // here (any status -- ACTIVE, CANCELED, etc.) means this account has
    // subscribed before. Also reused below to attach `customer_update` for
    // an existing Stripe customer -- see createCheckoutSession's
    // davintrade-vat-stack doc comment -- and says which plan the account
    // holds (`heldPlanKindOf`).
    const existingSubscription = await prisma.subscription.findUnique({
      where: { userId },
      select: {
        stripeCustomerId: true,
        status: true,
        stripeSubscriptionId: true,
        dLocalPaymentId: true,
        billingProvider: true,
        expiresAt: true,
      },
    });

    // TA-X1 / D12: the 7-day free trial is single-use. Eligible only when the
    // account has never used a trial (`hasUsedFreeTrial`, `hasUsedStripeTrial`)
    // and has no Subscription row. Fail-closed: a missing user row means no
    // trial.
    const trialHistory = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        hasUsedFreeTrial: true,
        hasUsedStripeTrial: true,
        trialStatus: true,
        trialEndDate: true,
      },
    });

    // A PRO account cannot buy a second plan. The one exception is an account
    // that is only in a running trial (no plan held): it may subscribe before
    // the trial ends, and the days left are not paid for twice.
    const runningTrialEnd = runningTrialEndOf(trialHistory, nowMs);
    if (
      tier === 'PRO' &&
      (runningTrialEnd === null || heldPlanKindOf(existingSubscription, nowMs))
    ) {
      return NextResponse.json(
        {
          error: 'Already subscribed',
          message: 'You are already on the PRO tier',
          code: 'ALREADY_PRO',
        },
        { status: 400 }
      );
    }
    // Billing starts the day the running trial ends (null: charge at once).
    const trialCarryEnd = trialEndForCheckout(runningTrialEnd, nowMs);

    // Parse optional affiliate code and billing period from request body
    let affiliateCode: string | undefined;
    let requestedPeriod: unknown;
    let requestedOfferId: unknown;
    try {
      const body = await request.json();
      affiliateCode = body.affiliateCode;
      requestedPeriod = body.billingPeriod;
      requestedOfferId = body.offerId;
    } catch {
      // No body or invalid JSON - that's fine, both are optional
    }

    // PRICING_V2_ENABLED off: today's rule (yearly, else monthly). On: the
    // public plans are four-month and yearly only; anything else, including no
    // period at all, is refused.
    // A private monthly offer is a different purchase: monthly, at the offer's
    // own price, with no trial, no affiliate code and no promotion code. The
    // server finds the offer for THIS user; anything else is refused.
    let offer: ValidOffer | null = null;
    if (requestedOfferId !== undefined && requestedOfferId !== null) {
      if (
        !isPrivateOfferEnabled() ||
        typeof requestedOfferId !== 'string' ||
        affiliateCode
      ) {
        return offerNotAvailable();
      }
      offer = await findValidOffer(
        prisma as unknown as OfferDb,
        userId,
        requestedOfferId,
        new Date()
      );
      if (!offer) return offerNotAvailable();
    }

    const billingPeriod: BillingPeriod | null = offer
      ? 'monthly'
      : resolveCheckoutPeriod(requestedPeriod, isPricingV2Enabled());
    if (billingPeriod === null) {
      return NextResponse.json(
        {
          error: 'Plan not available',
          message: 'This plan is not available. Please choose another plan.',
          code: 'PLAN_NOT_AVAILABLE',
        },
        { status: 400 }
      );
    }

    // A running trial is never given a second one on top.
    const eligibleForTrial =
      !offer &&
      !!trialHistory &&
      !trialHistory.hasUsedFreeTrial &&
      !trialHistory.hasUsedStripeTrial &&
      !existingSubscription &&
      runningTrialEnd === null;

    // Recurring-commission follow-up: the one-time welcome discount (and
    // the commission it unlocks for the referring affiliate) is a first-time
    // benefit only. A resuming/returning account never gets a fresh
    // discount code applied, regardless of which unused code it submits --
    // this is what stops "cancel, then resubscribe with a new code" from
    // re-opening either the discount or a new affiliate attribution.
    if (affiliateCode && existingSubscription) {
      return NextResponse.json(
        {
          error: 'Not eligible',
          message:
            'Affiliate discount codes only apply to your first subscription',
          code: 'AFFILIATE_CODE_FIRST_TIME_ONLY',
        },
        { status: 400 }
      );
    }

    // Validate the affiliate code and resolve its discount BEFORE creating
    // the Stripe session, so the customer is actually charged the
    // discounted price (and invalid codes are rejected up front).
    let discountPercent = 0;
    let normalizedAffiliateCode: string | undefined;

    if (affiliateCode) {
      normalizedAffiliateCode = String(affiliateCode).trim().toUpperCase();

      const codeRecord = await prisma.affiliateCode.findFirst({
        where: {
          code: normalizedAffiliateCode,
          status: 'ACTIVE',
          expiresAt: { gt: new Date() },
        },
        include: {
          affiliateProfile: { select: { status: true } },
        },
      });

      if (!codeRecord || codeRecord.affiliateProfile?.status !== 'ACTIVE') {
        // Detection only: it never changes what is answered.
        reportCodeGuess({ user: session.user, request, status: 400 });
        return NextResponse.json(
          {
            error: 'Invalid code',
            message: 'This affiliate code is invalid or expired',
            code: 'INVALID_AFFILIATE_CODE',
          },
          { status: 400 }
        );
      }

      // The code keeps the discount it was issued with, up to the current
      // SystemConfig discount: at 0 the code is still accepted and attributed,
      // and the price does not change.
      discountPercent = effectiveRate(
        codeRecord.discountPercent,
        await getDiscountPercent()
      );
    }

    // Build success and cancel URLs
    const baseUrl = process.env['NEXTAUTH_URL'] || 'http://localhost:3000';
    const successUrl = `${baseUrl}/upgrade/success?upgrade=success`;
    const cancelUrl = `${baseUrl}/pricing?upgrade=cancelled`;

    // Create Stripe Checkout session
    const idempotencyKey = buildCheckoutIdempotencyKey(
      userId,
      normalizedAffiliateCode,
      billingPeriod,
      // only an offer adds an argument, so a public checkout is called as before
      ...offerArgument(offer)
    );
    // The admin's PRO price for the period (SystemConfig), not a fixed Stripe
    // amount.
    const unitAmountUsd = offer
      ? offer.priceUsd
      : billingPeriod === 'yearly'
        ? await getAnnualPriceUsd()
        : billingPeriod === 'four_month'
          ? await getFourMonthPriceUsd()
          : await getBasePriceUsd();
    const sessionArgs = [
      userId,
      email,
      successUrl,
      cancelUrl,
      normalizedAffiliateCode,
      discountPercent,
      idempotencyKey,
      existingSubscription?.stripeCustomerId || undefined,
      unitAmountUsd,
      billingPeriod,
      eligibleForTrial,
    ] as const;
    // Only an offer or a running trial adds trailing arguments, so a plain
    // checkout is called as before.
    const checkoutSession = trialCarryEnd
      ? await createCheckoutSession(...sessionArgs, offer?.id, trialCarryEnd)
      : offer
        ? await createCheckoutSession(...sessionArgs, offer.id)
        : await createCheckoutSession(...sessionArgs);

    // Return session details
    return NextResponse.json({
      sessionId: checkoutSession.id,
      url: checkoutSession.url,
    });
  } catch (error) {
    if (error instanceof PriceUnavailableError) {
      return NextResponse.json(PRICE_UNAVAILABLE_BODY, { status: 503 });
    }
    if (error instanceof MoneyServiceError) {
      return NextResponse.json(error.body, { status: error.status });
    }

    console.error('[Checkout] Error creating checkout session:', error);

    // Handle specific Stripe errors
    if (error instanceof Error) {
      if (error.message.includes('STRIPE_PRO_PRICE_ID')) {
        return NextResponse.json(
          {
            error: 'Configuration error',
            message: 'Stripe is not properly configured',
            code: 'STRIPE_CONFIG_ERROR',
          },
          { status: 500 }
        );
      }
    }

    return NextResponse.json(
      {
        error: 'Checkout failed',
        message: 'Failed to create checkout session. Please try again.',
        code: 'CHECKOUT_ERROR',
      },
      { status: 500 }
    );
  }
}
