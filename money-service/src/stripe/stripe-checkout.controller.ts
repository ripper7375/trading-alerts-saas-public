/**
 * Stripe Checkout Controller (Session 4A-9, File 2/10)
 *
 * Ports app/api/checkout/route.ts. JwtAuthGuard's 401 replaces
 * getServerSession's own unauthenticated branch. The SOURCE's separate
 * "email required" 400 branch is dropped -- JwtAuthGuard's own contract
 * already requires `email` on any authenticated token
 * (jwt-auth.guard.ts: `if (!claims.id || !claims.email) throw
 * UnauthorizedException`), so that branch can no longer be reached here.
 */

import {
  BadRequestException,
  Body,
  Controller,
  HttpException,
  InternalServerErrorException,
  ServiceUnavailableException,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import { effectiveRate } from '../affiliate/effective-rate';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';
import { PrismaService } from '../prisma/prisma.service';

import {
  heldPlanKindOf,
  runningTrialEndOf,
  trialEndForCheckout,
} from './held-plan';
import { isPrivateOfferEnabled } from './offer-flag';
import { findValidOffer, type OfferDb, type ValidOffer } from './offer-rules';
import { resolveCheckoutPeriod } from './plan-cadence';
import { isPricingV2Enabled } from './pricing-flag';
import { type BillingPeriod, StripeService } from './stripe.service';

interface CheckoutRequestBody {
  affiliateCode?: string;
  /** 'yearly', 'four_month' (flag on) or monthly; see resolveCheckoutPeriod */
  billingPeriod?: string;
  /** A private monthly offer to redeem; see findValidOffer. */
  offerId?: unknown;
}

@Controller('stripe/checkout')
@UseGuards(JwtAuthGuard)
export class StripeCheckoutController {
  constructor(
    private readonly stripeService: StripeService,
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly affiliateConfig: AffiliateConfigService
  ) {}

  private offerNotAvailable(): BadRequestException {
    return new BadRequestException({
      error: 'Offer not available',
      message: 'This offer is not available.',
      code: 'OFFER_NOT_AVAILABLE',
    });
  }

  @Post()
  @UseInterceptors(IdempotencyInterceptor)
  async createCheckout(
    @Req() request: AuthenticatedRequest,
    @Body() body: CheckoutRequestBody | undefined
  ): Promise<{ sessionId: string | undefined; url: string | null }> {
    try {
      const { id: userId, email, tier } = request.user;
      const nowMs = Date.now();

      // Reuse an existing Stripe customer (e.g. re-subscribing after a
      // prior cancellation) so checkout can attach `customer_update` --
      // mirrors app/api/checkout/route.ts (davintrade-vat-stack). Also
      // doubles as the "has this account ever subscribed before" check
      // below (Subscription.userId is unique), and says which plan the
      // account holds (`heldPlanKindOf`).
      const existingSubscription = await this.prisma.subscription.findUnique({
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

      // TA-X1 / D12: the 7-day free trial is single-use -- mirrors
      // app/api/checkout/route.ts. Eligible only when the account has never
      // used a trial (`hasUsedFreeTrial`) and has no Subscription row.
      // Fail-closed: a missing user row means no trial. (money-service's
      // User model has no `hasUsedStripeTrial` column; nothing ever sets it
      // to true in the monolith either, so it adds no signal.)
      const trialHistory = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          hasUsedFreeTrial: true,
          trialStatus: true,
          trialEndDate: true,
        },
      });

      // A PRO account cannot buy a second plan. The one exception is an
      // account that is only in a running trial (no plan held): it may subscribe
      // before the trial ends, and the days left are not paid for twice.
      const runningTrialEnd = runningTrialEndOf(trialHistory, nowMs);
      if (
        tier === 'PRO' &&
        (runningTrialEnd === null ||
          heldPlanKindOf(existingSubscription, nowMs))
      ) {
        throw new BadRequestException({
          error: 'Already subscribed',
          message: 'You are already on the PRO tier',
          code: 'ALREADY_PRO',
        });
      }
      // Billing starts the day the running trial ends (null: charge at once).
      const trialCarryEnd = trialEndForCheckout(runningTrialEnd, nowMs);

      const affiliateCode = body?.affiliateCode;

      // A private monthly offer is a different purchase: monthly, at the offer's
      // own price, with no trial, no affiliate code and no promotion code. The
      // server finds the offer for THIS user; every way it can be unusable gets
      // the same answer -- mirrors app/api/checkout/route.ts.
      let offer: ValidOffer | null = null;
      if (body?.offerId !== undefined && body.offerId !== null) {
        if (
          !isPrivateOfferEnabled({
            PRIVATE_OFFER_ENABLED: this.configService.get<string>(
              'PRIVATE_OFFER_ENABLED'
            ),
          }) ||
          typeof body.offerId !== 'string' ||
          affiliateCode
        ) {
          throw this.offerNotAvailable();
        }
        offer = await findValidOffer(
          this.prisma as unknown as OfferDb,
          userId,
          body.offerId,
          new Date()
        );
        if (!offer) throw this.offerNotAvailable();
      }

      // PRICING_V2_ENABLED off: today's rule (yearly, else monthly). On: the
      // public plans are four-month and yearly only -- mirrors
      // app/api/checkout/route.ts.
      const billingPeriod: BillingPeriod | null = offer
        ? 'monthly'
        : resolveCheckoutPeriod(
            body?.billingPeriod,
            isPricingV2Enabled({
              PRICING_V2_ENABLED:
                this.configService.get<string>('PRICING_V2_ENABLED'),
            })
          );
      if (billingPeriod === null) {
        throw new BadRequestException({
          error: 'Plan not available',
          message: 'This plan is not available. Please choose another plan.',
          code: 'PLAN_NOT_AVAILABLE',
        });
      }

      // A running trial is never given a second one on top.
      const eligibleForTrial =
        !offer &&
        !!trialHistory &&
        !trialHistory.hasUsedFreeTrial &&
        !existingSubscription &&
        runningTrialEnd === null;

      // Recurring-commission follow-up: the one-time welcome discount (and
      // the commission it unlocks for the referring affiliate) is a
      // first-time benefit only -- mirrors app/api/checkout/route.ts.
      if (affiliateCode && existingSubscription) {
        throw new BadRequestException({
          error: 'Not eligible',
          message:
            'Affiliate discount codes only apply to your first subscription',
          code: 'AFFILIATE_CODE_FIRST_TIME_ONLY',
        });
      }

      let discountPercent = 0;
      let normalizedAffiliateCode: string | undefined;

      if (affiliateCode) {
        normalizedAffiliateCode = String(affiliateCode).trim().toUpperCase();

        const codeRecord = await this.prisma.affiliateCode.findFirst({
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
          throw new BadRequestException({
            error: 'Invalid code',
            message: 'This affiliate code is invalid or expired',
            code: 'INVALID_AFFILIATE_CODE',
          });
        }

        // The code keeps the discount it was issued with, up to the current
        // SystemConfig discount: at 0 the code is still accepted and
        // attributed, and the price does not change.
        discountPercent = effectiveRate(
          codeRecord.discountPercent,
          await this.affiliateConfig.getDiscountPercent()
        );
      }

      // Remediation Tier 2 §6.5: no localhost fallback. These URLs are where
      // Stripe sends the customer back after paying; a missing NEXTAUTH_URL used
      // to send paying customers to http://localhost:3000. The check is made
      // before the Stripe session exists, so nothing is created or charged.
      const baseUrl = this.configService.get<string>('NEXTAUTH_URL');
      if (!baseUrl) {
        console.error(
          '[Checkout] NEXTAUTH_URL is not set; refusing to create a checkout session'
        );
        throw new ServiceUnavailableException({
          error: 'Configuration error',
          message:
            'Checkout is temporarily unavailable. Please try again later.',
          code: 'CHECKOUT_NOT_CONFIGURED',
        });
      }
      const successUrl = `${baseUrl}/upgrade/success?upgrade=success`;
      const cancelUrl = `${baseUrl}/pricing?upgrade=cancelled`;

      const idempotencyKey = this.stripeService.buildCheckoutIdempotencyKey(
        userId,
        normalizedAffiliateCode,
        billingPeriod,
        // only an offer adds an argument, so a public checkout is called as before
        ...(offer ? [offer.id] : [])
      );

      // The admin's PRO price (SystemConfig), not a fixed Stripe amount.
      const unitAmountUsd = offer
        ? offer.priceUsd
        : billingPeriod === 'yearly'
          ? await this.affiliateConfig.getAnnualPriceUsd()
          : billingPeriod === 'four_month'
            ? await this.affiliateConfig.getFourMonthPriceUsd()
            : await this.affiliateConfig.getBasePriceUsd();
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
        ? await this.stripeService.createCheckoutSession(
            ...sessionArgs,
            offer?.id,
            trialCarryEnd
          )
        : offer
          ? await this.stripeService.createCheckoutSession(
              ...sessionArgs,
              offer.id
            )
          : await this.stripeService.createCheckoutSession(...sessionArgs);

      return {
        sessionId: checkoutSession.id,
        url: checkoutSession.url,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;

      console.error('[Checkout] Error creating checkout session:', error);

      if (
        error instanceof Error &&
        error.message.includes('STRIPE_PRO_PRICE_ID')
      ) {
        throw new InternalServerErrorException({
          error: 'Configuration error',
          message: 'Stripe is not properly configured',
          code: 'STRIPE_CONFIG_ERROR',
        });
      }

      throw new InternalServerErrorException({
        error: 'Checkout failed',
        message: 'Failed to create checkout session. Please try again.',
        code: 'CHECKOUT_ERROR',
      });
    }
  }
}
