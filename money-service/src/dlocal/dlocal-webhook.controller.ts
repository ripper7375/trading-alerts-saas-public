/**
 * dLocal Webhook Controller (Session 4A-4, File 2/4)
 *
 * Maps app/api/webhooks/dlocal/route.ts to a NestJS controller. Route path
 * is `/v1/webhooks/dlocal` (main.ts's global `/v1` prefix, F16) — a unique
 * path the dLocal provider dashboard isn't pointed at yet (Safety Gate,
 * this order's own scope note); no live traffic until Session 4A-5 flips
 * the dashboard URL.
 *
 * Handles dLocal payment webhooks with full subscription lifecycle:
 * - Creates subscriptions on successful payment
 * - Upgrades user to PRO tier
 * - Marks 3-day plan as used (anti-abuse)
 * - Creates notifications
 *
 * Headers (per docs.dlocal.com/docs/receive-notifications):
 * - authorization: "V2-HMAC-SHA256, Signature: <hex>" — the HMAC signature
 * - x-date / x-login: inputs to the signature comparison string, alongside
 *   the raw body (see verifyWebhookSignature in dlocal-payment.service.ts)
 */

import { Controller, Post, Req, Res } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import { ConversionProcessorService } from '../affiliate/conversion-processor.service';
import { logger } from '../common/logger.util';
import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';

import {
  verifyWebhookSignature,
  mapDLocalStatus,
} from './dlocal-payment.service';
import { PLAN_DURATION } from './dlocal.constants';
import type { DLocalWebhookPayload } from './dlocal.types';
import { currentExpiryOf, stackedExpiry } from './stacked-expiry';
import { ThreeDayValidatorService } from './three-day-validator.service';

interface PaymentRecord {
  id: string;
  userId: string;
  planType: string | null;
  amount: unknown;
  amountUSD?: unknown;
  currency: string;
  country: string | null;
  paymentMethod: string | null;
  providerPaymentId: string;
  discountCode?: string | null;
  status: string;
}

@Controller('webhooks/dlocal')
export class DlocalWebhookController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly threeDayValidator: ThreeDayValidatorService,
    private readonly conversionProcessor: ConversionProcessorService,
    private readonly outboxService: OutboxService,
    private readonly affiliateConfig: AffiliateConfigService
  ) {}

  // Session 4A-W4 (Defect 2, plan §13 CC-D): the app-wide ThrottlerGuard
  // default (app.module.ts, { ttl: 60000, limit: 100 }) has no per-route
  // override here, so a legitimate dLocal retry burst can get 429'd and
  // read by dLocal as a permanent delivery failure. This raises the
  // ceiling for this route only; the global default is unchanged for
  // every other route. Standing policy for all future payment-provider
  // webhooks (Stripe, dLocal, Wise): explicit route-level @Throttle(),
  // never the bare global default.
  @Throttle({ default: { ttl: 60_000, limit: 300 } })
  @Post()
  async handleWebhook(
    @Req() request: RawBodyRequest<Request>,
    @Res() response: Response
  ): Promise<void> {
    try {
      // Get raw payload for signature verification
      const payload = request.rawBody?.toString('utf-8') ?? '';

      // dLocal sends the webhook signature in the Authorization header, not a
      // custom x-signature header, formatted as: "V2-HMAC-SHA256, Signature: <hex>"
      // (see docs.dlocal.com/docs/receive-notifications). X-Date and X-Login are
      // also required inputs to the signature comparison string.
      const authHeader = (request.headers['authorization'] as string) || '';
      const signatureMatch = authHeader.match(/Signature:\s*([a-f0-9]+)/i);
      const signature = signatureMatch ? signatureMatch[1] : '';
      const xDate = (request.headers['x-date'] as string) || '';
      const xLogin = (request.headers['x-login'] as string) || '';

      // Verify webhook signature
      if (!verifyWebhookSignature(payload, signature ?? '', xDate, xLogin)) {
        logger.warn('Invalid webhook signature', {
          signaturePrefix: (signature ?? '').substring(0, 10),
          hasAuthHeader: Boolean(authHeader),
          hasXDate: Boolean(xDate),
          hasXLogin: Boolean(xLogin),
        });
        response.status(400).json({ error: 'Invalid signature' });
        return;
      }

      // Parse webhook payload
      let webhookData: DLocalWebhookPayload;
      try {
        webhookData = JSON.parse(payload);
      } catch {
        logger.error('Invalid webhook payload', {
          payload: payload.substring(0, 100),
        });
        response.status(400).json({ error: 'Invalid JSON payload' });
        return;
      }

      logger.info('dLocal webhook received', {
        paymentId: webhookData.id,
        status: webhookData.status,
        orderId: webhookData.order_id,
      });

      // Map dLocal status to our internal status
      const internalStatus = mapDLocalStatus(webhookData.status);

      // Find the payment record
      const payment = await this.prisma.payment.findFirst({
        where: {
          OR: [
            { providerPaymentId: webhookData.id },
            // Also try matching by order_id pattern for backup
          ],
          provider: 'DLOCAL',
        },
      });

      if (!payment) {
        logger.error('Payment record not found for webhook', {
          paymentId: webhookData.id,
          orderId: webhookData.order_id,
        });
        // Return 200 to prevent retries for unknown payments
        response
          .status(200)
          .json({ received: true, warning: 'Payment not found' });
        return;
      }

      // Process based on status
      if (internalStatus === 'COMPLETED') {
        await this.handlePaymentCompleted(payment, webhookData);
      } else if (internalStatus === 'FAILED') {
        await this.handlePaymentFailed(payment, webhookData);
      } else if (internalStatus === 'CANCELLED') {
        await this.handlePaymentCancelled(payment, webhookData);
      }

      logger.info('Webhook processed successfully', {
        paymentId: webhookData.id,
        status: internalStatus,
      });

      response.status(200).json({ received: true });
    } catch (error) {
      logger.error('Webhook processing error', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });

      // Return 500 to trigger retry
      response.status(500).json({ error: 'Webhook processing failed' });
    }
  }

  /**
   * Handles successful payment completion
   */
  private async handlePaymentCompleted(
    payment: PaymentRecord,
    webhookData: DLocalWebhookPayload
  ): Promise<void> {
    logger.info('Processing payment completion', {
      paymentId: payment.id,
      userId: payment.userId,
      planType: payment.planType,
    });

    // Plan length in days (3, 30 or 365). The expiry itself is worked out
    // inside the transaction, from the subscription row as it stands (B10, D6).
    const durationDays =
      PLAN_DURATION[
        payment.planType === 'THREE_DAY' || payment.planType === 'YEARLY'
          ? payment.planType
          : 'MONTHLY'
      ];

    // USD amount recorded at payment creation; a row without one falls back
    // to the current SystemConfig price for its plan.
    const planAmountUsd =
      Number(payment.amountUSD) ||
      (payment.planType === 'THREE_DAY'
        ? await this.affiliateConfig.getThreeDayPriceUsd()
        : payment.planType === 'YEARLY'
          ? await this.affiliateConfig.getAnnualPriceUsd()
          : await this.affiliateConfig.getBasePriceUsd());

    // Use a transaction to ensure all updates succeed or fail together
    // Resolves to the new expiry, or null when this delivery was a replay.
    const appliedExpiresAt = await this.prisma.$transaction(async (tx) => {
      // 1. Claim the completion. Remediation Tier 2 §6.3: `payment` was read
      // before this transaction, so two concurrent deliveries of the same
      // webhook both saw it not-COMPLETED, and a flag taken from that read
      // let both run the one-time effects below (a second outbox event, a
      // second affiliate conversion, a second notification). The claim is a
      // conditional update inside the transaction: only the delivery that
      // still finds the payment not COMPLETED flips it (count 1) and goes on;
      // a replay, or the loser of the race, matches nothing (count 0) and
      // changes nothing -- not even the subscription's expiry.
      const claimed = await tx.payment.updateMany({
        where: { id: payment.id, status: { not: 'COMPLETED' } },
        data: {
          status: 'COMPLETED',
          providerStatus: webhookData.status,
          paidAt: new Date(),
          updatedAt: new Date(),
        },
      });
      if (claimed.count === 0) return null;

      // 2. Upgrade user to PRO tier
      await tx.user.update({
        where: { id: payment.userId },
        data: { tier: 'PRO' },
      });

      // 3. Create or update subscription
      const existingSubscription = await tx.subscription.findUnique({
        where: { userId: payment.userId },
      });

      // D6 (Manage Subscription S4): a customer who pays before the plan ends
      // keeps the days they have left, `max(now, current expiry) + duration`.
      // Only a live dLocal plan counts as "current" (a Stripe row's date is
      // not a dLocal expiry). The claim above is what makes this safe to
      // stack: a replay never reaches this line.
      const expiresAt = stackedExpiry(
        currentExpiryOf(existingSubscription),
        durationDays
      );

      if (existingSubscription) {
        // Update existing subscription
        await tx.subscription.update({
          where: { userId: payment.userId },
          data: {
            status: 'ACTIVE',
            planType: payment.planType,
            dLocalPaymentId: payment.providerPaymentId,
            dLocalPaymentMethod: payment.paymentMethod,
            dLocalCountry: payment.country,
            dLocalCurrency: payment.currency,
            expiresAt,
            renewalReminderSent: false,
            amountUsd: planAmountUsd,
          },
        });
      } else {
        // Create new subscription
        await tx.subscription.create({
          data: {
            userId: payment.userId,
            status: 'ACTIVE',
            planType: payment.planType,
            dLocalPaymentId: payment.providerPaymentId,
            dLocalPaymentMethod: payment.paymentMethod,
            dLocalCountry: payment.country,
            dLocalCurrency: payment.currency,
            expiresAt,
            renewalReminderSent: false,
            amountUsd: planAmountUsd,
          },
        });
      }

      // 4. Link payment to subscription
      const subscription = await tx.subscription.findUnique({
        where: { userId: payment.userId },
      });

      if (subscription) {
        await tx.payment.update({
          where: { id: payment.id },
          data: { subscriptionId: subscription.id },
        });
      }

      // 5. Outbox event for the tier change (4A-8, F14) -- same transaction
      // as the tier write itself, so the two can never diverge. Only the
      // delivery that won the claim above reaches this point, so a webhook
      // replay of an already-COMPLETED payment can't emit a second event for a
      // tier change that already happened.
      await this.outboxService.recordInTransaction(tx, {
        aggregateType: 'User',
        aggregateId: payment.userId,
        eventType: 'TIER_UPGRADED',
        payload: {
          tier: 'PRO',
          paymentId: payment.id,
          provider: 'DLOCAL',
          // Same fields as the Stripe event: the plan's billing period and
          // the USD price of this payment, for the confirmation e-mail.
          billingPeriod:
            payment.planType === 'THREE_DAY'
              ? 'three_day'
              : payment.planType === 'YEARLY'
                ? 'yearly'
                : 'monthly',
          priceUsd: planAmountUsd,
        },
      });

      return expiresAt;
    });

    if (appliedExpiresAt !== null) {
      // 5. Mark 3-day plan as used if applicable (outside transaction for isolation)
      if (payment.planType === 'THREE_DAY') {
        await this.threeDayValidator.markThreeDayPlanUsed(payment.userId);
        logger.info('3-day plan marked as used', { userId: payment.userId });
      }

      // 5b. Process affiliate conversion if a discount code was used (Part 17 seam)
      // Mirrors the Stripe webhook path; idempotent on webhook retries.
      if (payment.discountCode && payment.planType !== 'THREE_DAY') {
        try {
          const linkedSubscription = await this.prisma.subscription.findUnique({
            where: { userId: payment.userId },
            select: { id: true },
          });

          const conversion =
            await this.conversionProcessor.processAffiliateConversion({
              code: payment.discountCode,
              userId: payment.userId,
              subscriptionId: linkedSubscription?.id ?? null,
              grossRevenueUsd: planAmountUsd,
              provider: 'DLOCAL',
            });

          if (conversion.processed) {
            logger.info('Affiliate commission created for dLocal payment', {
              paymentId: payment.id,
              commissionId: conversion.commissionId,
              commissionAmount: conversion.commissionAmount,
            });
          } else {
            logger.warn('Affiliate conversion not processed', {
              paymentId: payment.id,
              reason: conversion.reason,
            });
          }
        } catch (conversionError) {
          // Never fail the payment webhook because of commission bookkeeping
          logger.error('Affiliate conversion processing failed', {
            paymentId: payment.id,
            error:
              conversionError instanceof Error
                ? conversionError.message
                : 'Unknown error',
          });
        }
      }

      // 6. Create success notification
      await this.prisma.notification.create({
        data: {
          userId: payment.userId,
          type: 'SUBSCRIPTION',
          title: 'Welcome to PRO!',
          body: `Your ${payment.planType === 'THREE_DAY' ? '3-day' : payment.planType === 'YEARLY' ? 'annual' : 'monthly'} subscription is now active. Enjoy all PRO features!`,
          priority: 'HIGH',
        },
      });
    } else {
      logger.info(
        'Payment was already COMPLETED — nothing to apply (subscription, tier, 3-day-plan mark, affiliate conversion, notification) on replay',
        { paymentId: payment.id, userId: payment.userId }
      );
      return;
    }

    logger.info('Payment completed and subscription created', {
      paymentId: payment.id,
      userId: payment.userId,
      planType: payment.planType,
      expiresAt: appliedExpiresAt?.toISOString() ?? null,
    });
  }

  /**
   * Handles payment failure
   */
  private async handlePaymentFailed(
    payment: { id: string; userId: string },
    webhookData: DLocalWebhookPayload
  ): Promise<void> {
    logger.warn('Processing payment failure', {
      paymentId: payment.id,
      userId: payment.userId,
      reason: webhookData.failure_reason,
    });

    // Update payment status
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: 'FAILED',
        providerStatus: webhookData.status,
        failureReason: webhookData.failure_reason || 'Payment was rejected',
        updatedAt: new Date(),
      },
    });

    // Create notification for user
    await this.prisma.notification.create({
      data: {
        userId: payment.userId,
        type: 'PAYMENT',
        title: 'Payment Failed',
        body: webhookData.failure_reason
          ? `Your payment failed: ${webhookData.failure_reason}. Please try again.`
          : 'Your payment failed. Please try again with a different payment method.',
        priority: 'HIGH',
      },
    });

    logger.info('Payment marked as failed', { paymentId: payment.id });
  }

  /**
   * Handles payment cancellation
   */
  private async handlePaymentCancelled(
    payment: { id: string; userId: string },
    webhookData: DLocalWebhookPayload
  ): Promise<void> {
    logger.info('Processing payment cancellation', {
      paymentId: payment.id,
      userId: payment.userId,
    });

    // Update payment status
    await this.prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: 'CANCELLED',
        providerStatus: webhookData.status,
        updatedAt: new Date(),
      },
    });

    // Create notification for user
    await this.prisma.notification.create({
      data: {
        userId: payment.userId,
        type: 'PAYMENT',
        title: 'Payment Cancelled',
        body: "Your payment was cancelled. You can try again whenever you're ready.",
        priority: 'MEDIUM',
      },
    });

    logger.info('Payment marked as cancelled', { paymentId: payment.id });
  }
}
