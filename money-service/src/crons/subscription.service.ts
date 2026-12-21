/**
 * Subscription Cron Service
 *
 * Ported from lib/cron/check-expiring-subscriptions.ts and
 * lib/cron/downgrade-expired-subscriptions.ts (Session 4A-2, File 2/6).
 * Query logic and status-mutation logic are byte-identical to source;
 * only the Prisma client access (module singleton -> injected
 * PrismaService) changed, per the order's port steps.
 *
 * @module crons/subscription.service
 */

import { Injectable } from '@nestjs/common';

import { logger } from '../common/logger.util';
import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { customerPrepaidRowsWhere, prepaidRowsWhere } from '../stripe/prepaid';

/**
 * Result of check expiring subscriptions job
 */
export interface CheckExpiringResult {
  reminders: Array<{
    userId: string;
    email: string;
    name: string | null;
    expiresAt: Date;
    subscriptionId: string;
    planType: string | null;
  }>;
  processed: number;
  errors: string[];
}

/**
 * Options for the check expiring subscriptions job
 */
export interface CheckExpiringOptions {
  /** Days before expiry to send reminder (default: 3) */
  daysBeforeExpiry?: number;
  /** Dry run - don't update database (default: false) */
  dryRun?: boolean;
}

/**
 * Result of downgrade expired subscriptions job
 */
export interface DowngradeExpiredResult {
  downgrades: Array<{
    userId: string;
    email: string;
    name: string | null;
    subscriptionId: string;
    expiredAt: Date;
  }>;
  processed: number;
  errors: string[];
}

/**
 * Options for the downgrade expired subscriptions job
 */
export interface DowngradeExpiredOptions {
  /** Dry run - don't update database (default: false) */
  dryRun?: boolean;
  /**
   * Only withdraw Reseller-code plans (`prepaidProviderOf(row) ===
   * 'RESELLER_CODE'`: no Stripe subscription, no dLocal payment). Used by the
   * hourly entry (OD-1, OD-8 option Y); the 01:00 and 04:00 runs leave it
   * unset and cover every prepaid plan (default: false).
   */
  resellerCodeOnly?: boolean;
}

/**
 * Result of the no-card trial expiry job (WP-B1)
 */
export interface ExpireNoCardTrialsResult {
  expired: Array<{
    userId: string;
    email: string;
    name: string | null;
  }>;
  processed: number;
  errors: string[];
}

/**
 * Options for the no-card trial expiry job
 */
export interface ExpireNoCardTrialsOptions {
  /** Dry run - don't update database (default: false) */
  dryRun?: boolean;
}

/** D11: how long a submitted slip waiting for review keeps access. */
const PENDING_SLIP_GRACE_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class SubscriptionCronService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxService: OutboxService
  ) {}

  /**
   * Check for expiring dLocal subscriptions and mark them for reminders
   *
   * Identifies dLocal subscriptions expiring in 3 days and marks them for
   * renewal reminders. Only checks dLocal subscriptions (Stripe
   * auto-renews). Sends reminder 3 days before expiry. Marks reminder as
   * sent to prevent duplicates.
   *
   * @param options - Configuration options
   * @returns Result with reminders to send and any errors
   */
  async checkExpiringSubscriptions(
    options: CheckExpiringOptions = {}
  ): Promise<CheckExpiringResult> {
    const { daysBeforeExpiry = 3, dryRun = false } = options;

    const result: CheckExpiringResult = {
      reminders: [],
      processed: 0,
      errors: [],
    };

    try {
      const now = new Date();
      const targetDate = new Date(
        now.getTime() + daysBeforeExpiry * 24 * 60 * 60 * 1000
      );
      const windowStart = new Date(targetDate.getTime() - 12 * 60 * 60 * 1000); // 12 hours before target
      const windowEnd = new Date(targetDate.getTime() + 12 * 60 * 60 * 1000); // 12 hours after target

      logger.info('Checking for expiring subscriptions', {
        targetDate: targetDate.toISOString(),
        windowStart: windowStart.toISOString(),
        windowEnd: windowEnd.toISOString(),
        dryRun,
      });

      // Find dLocal subscriptions expiring within the window
      // that haven't had a reminder sent yet
      const expiringSubscriptionRows = await this.prisma.subscription.findMany({
        where: {
          status: 'ACTIVE',
          renewalReminderSent: false,
          // Only prepaid subscriptions a customer is reminded about - dLocal,
          // or bank transfer/Skrill/reseller code with no Stripe subscription
          // (WP-P1). A partner's RESELLER_COMP plan is never reminded.
          ...customerPrepaidRowsWhere(),
          expiresAt: {
            gte: windowStart,
            lte: windowEnd,
          },
        },
      });

      // Subscription no longer carries a `user` relation (Session 2-3 FK
      // audit) — batch-fetch contact users separately by userId.
      const expiringUsers = await this.prisma.user.findMany({
        where: { id: { in: expiringSubscriptionRows.map((s) => s.userId) } },
        select: { id: true, email: true, name: true },
      });
      const expiringUserById = new Map(expiringUsers.map((u) => [u.id, u]));
      const expiringSubscriptions = expiringSubscriptionRows.map((sub) => ({
        ...sub,
        user: expiringUserById.get(sub.userId),
      }));

      logger.info(
        `Found ${expiringSubscriptions.length} expiring subscriptions`
      );
      result.processed = expiringSubscriptions.length;

      for (const subscription of expiringSubscriptions) {
        try {
          if (
            !subscription.user ||
            !subscription.user.email ||
            !subscription.expiresAt
          ) {
            logger.warn(
              'Skipping subscription - missing user, email or expiry',
              {
                subscriptionId: subscription.id,
              }
            );
            continue;
          }

          // Mark reminder as sent (unless dry run)
          if (!dryRun) {
            await this.prisma.subscription.update({
              where: { id: subscription.id },
              data: { renewalReminderSent: true },
            });
          }

          // Add to reminders list for email sending
          result.reminders.push({
            userId: subscription.user.id,
            email: subscription.user.email,
            name: subscription.user.name,
            expiresAt: subscription.expiresAt,
            subscriptionId: subscription.id,
            planType: subscription.planType,
          });

          logger.info('Renewal reminder marked for sending', {
            userId: subscription.user.id,
            subscriptionId: subscription.id,
            expiresAt: subscription.expiresAt,
            dryRun,
          });
        } catch (error) {
          const errorMessage = `Failed to process subscription ${subscription.id}: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`;
          result.errors.push(errorMessage);
          logger.error('Error processing subscription', {
            subscriptionId: subscription.id,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        }
      }

      logger.info('Check expiring subscriptions completed', {
        processed: result.processed,
        remindersSent: result.reminders.length,
        errors: result.errors.length,
      });

      return result;
    } catch (error) {
      logger.error('Failed to check expiring subscriptions', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw error;
    }
  }

  /**
   * Downgrade users with expired dLocal subscriptions
   *
   * Identifies expired dLocal subscriptions and downgrades users to FREE
   * tier. Only processes dLocal subscriptions (Stripe manages its own
   * lifecycle). Sets user tier to FREE, subscription status to CANCELED,
   * and creates a notification for the user.
   *
   * @param options - Configuration options
   * @returns Result with downgrades performed and any errors
   */
  async downgradeExpiredSubscriptions(
    options: DowngradeExpiredOptions = {}
  ): Promise<DowngradeExpiredResult> {
    const { dryRun = false, resellerCodeOnly = false } = options;

    const result: DowngradeExpiredResult = {
      downgrades: [],
      processed: 0,
      errors: [],
    };

    try {
      const now = new Date();

      logger.info('Checking for expired subscriptions', {
        currentTime: now.toISOString(),
        dryRun,
      });

      // Find expired dLocal subscriptions that are still active
      const expiredSubscriptionRows = await this.prisma.subscription.findMany({
        where: {
          status: 'ACTIVE',
          // Only prepaid subscriptions - dLocal, or bank transfer/Skrill with no
          // Stripe subscription (WP-P1)
          ...prepaidRowsWhere(),
          // Top-level keys are ANDed with the OR above: no other provider matches.
          ...(resellerCodeOnly && {
            billingProvider: 'RESELLER_CODE',
            dLocalPaymentId: null,
            stripeSubscriptionId: null,
          }),
          expiresAt: {
            lt: now,
          },
        },
      });

      // Subscription no longer carries a `user` relation (Session 2-3 FK
      // audit) — batch-fetch contact users separately by userId.
      const expiredUsers = await this.prisma.user.findMany({
        where: { id: { in: expiredSubscriptionRows.map((s) => s.userId) } },
        select: { id: true, email: true, name: true, tier: true },
      });
      const expiredUserById = new Map(expiredUsers.map((u) => [u.id, u]));
      const expiredSubscriptions = expiredSubscriptionRows.map((sub) => ({
        ...sub,
        user: expiredUserById.get(sub.userId),
      }));

      logger.info(`Found ${expiredSubscriptions.length} expired subscriptions`);
      result.processed = expiredSubscriptions.length;

      for (const subscription of expiredSubscriptions) {
        try {
          if (!subscription.expiresAt) {
            logger.warn('Skipping subscription - missing expiry date', {
              subscriptionId: subscription.id,
            });
            continue;
          }

          if (!dryRun) {
            // Same transaction as the tier write itself (4A-8, F14) -- the
            // outbox event can never diverge from the domain-state change.
            await this.prisma.$transaction(async (tx) => {
              // Downgrade user to FREE tier
              await tx.user.update({
                where: { id: subscription.userId },
                data: { tier: 'FREE' },
              });

              // Mark subscription as expired/canceled
              await tx.subscription.update({
                where: { id: subscription.id },
                data: { status: 'CANCELED' },
              });

              // Create notification for user
              await tx.notification.create({
                data: {
                  userId: subscription.userId,
                  type: 'SUBSCRIPTION',
                  title: 'Subscription Expired',
                  body: 'Your PRO subscription has expired. You have been downgraded to the FREE tier. Renew anytime to regain PRO access.',
                  priority: 'HIGH',
                },
              });

              await this.outboxService.recordInTransaction(tx, {
                aggregateType: 'User',
                aggregateId: subscription.userId,
                eventType: 'TIER_DOWNGRADED',
                payload: {
                  tier: 'FREE',
                  subscriptionId: subscription.id,
                  reason: 'EXPIRED',
                },
              });
            });
          }

          if (subscription.user) {
            result.downgrades.push({
              userId: subscription.user.id,
              email: subscription.user.email,
              name: subscription.user.name,
              subscriptionId: subscription.id,
              expiredAt: subscription.expiresAt,
            });
          }

          logger.info('User downgraded due to expired subscription', {
            userId: subscription.userId,
            subscriptionId: subscription.id,
            expiredAt: subscription.expiresAt,
            dryRun,
          });
        } catch (error) {
          const errorMessage = `Failed to downgrade user ${subscription.userId}: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`;
          result.errors.push(errorMessage);
          logger.error('Error downgrading user', {
            userId: subscription.userId,
            subscriptionId: subscription.id,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        }
      }

      logger.info('Downgrade expired subscriptions completed', {
        processed: result.processed,
        downgrades: result.downgrades.length,
        errors: result.errors.length,
      });

      return result;
    } catch (error) {
      logger.error('Failed to downgrade expired subscriptions', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw error;
    }
  }

  /**
   * Mark unpaid bank-transfer orders past their 48 hours as EXPIRED (WP-B3,
   * hourly). The app already READS them as expired; this makes the stored status
   * agree. A slip that arrived in time moved the order to PENDING_REVIEW and is
   * not touched.
   */
  async expireTransferOrders(): Promise<{ expired: number }> {
    const { count } = await this.prisma.transferOrder.updateMany({
      where: { status: 'AWAITING_SLIP', expiresAt: { lt: new Date() } },
      data: { status: 'EXPIRED' },
    });
    if (count > 0) {
      logger.info('Unpaid transfer orders expired', { expired: count });
    }
    return { expired: count };
  }

  /**
   * Return expired, unpaid no-card trials to FREE (WP-B1, hourly).
   *
   * A no-card trial (LINE-verified, no card) flips the user to PRO with
   * `trialStatus = ACTIVE` and writes NO Subscription row; nothing else ends
   * it. A user is selected when PRO, ACTIVE and past `trialEndDate`, and is
   * skipped when a Subscription row exists (they paid, or started a card
   * trial: both move `trialStatus` off ACTIVE or create the row). The write is
   * conditional (`updateMany` where still PRO and ACTIVE), so a second run, or
   * another instance, finds nothing left to do.
   */
  async expireNoCardTrials(
    options: ExpireNoCardTrialsOptions = {}
  ): Promise<ExpireNoCardTrialsResult> {
    const { dryRun = false } = options;
    const result: ExpireNoCardTrialsResult = {
      expired: [],
      processed: 0,
      errors: [],
    };

    try {
      const now = new Date();
      const candidates = await this.prisma.user.findMany({
        where: {
          tier: 'PRO',
          trialStatus: 'ACTIVE',
          trialEndDate: { lt: now },
        },
        select: { id: true, email: true, name: true },
      });
      result.processed = candidates.length;

      for (const user of candidates) {
        try {
          if (dryRun) {
            result.expired.push({
              userId: user.id,
              email: user.email,
              name: user.name,
            });
            continue;
          }

          const downgraded = await this.prisma.$transaction(async (tx) => {
            const subscription = await tx.subscription.findUnique({
              where: { userId: user.id },
              select: { id: true },
            });
            if (subscription) return false;

            // D11: a payment slip in review keeps PRO until the later of the
            // trial end and 24 hours after it was submitted.
            const inReview = await tx.transferOrder.findFirst({
              where: {
                userId: user.id,
                status: 'PENDING_REVIEW',
                submittedAt: {
                  gt: new Date(now.getTime() - PENDING_SLIP_GRACE_MS),
                },
              },
              select: { id: true },
            });
            if (inReview) return false;

            const flipped = await tx.user.updateMany({
              where: { id: user.id, tier: 'PRO', trialStatus: 'ACTIVE' },
              data: { tier: 'FREE', trialStatus: 'EXPIRED' },
            });
            if (flipped.count !== 1) return false;

            await tx.notification.create({
              data: {
                userId: user.id,
                type: 'SUBSCRIPTION',
                title: 'Free trial ended',
                body: 'Your 7-day free trial has ended and you are back on the FREE tier. Choose a plan anytime to regain PRO access.',
                priority: 'HIGH',
              },
            });

            await this.outboxService.recordInTransaction(tx, {
              aggregateType: 'User',
              aggregateId: user.id,
              eventType: 'TIER_DOWNGRADED',
              payload: { tier: 'FREE', reason: 'TRIAL_EXPIRED' },
            });
            return true;
          });

          if (downgraded) {
            result.expired.push({
              userId: user.id,
              email: user.email,
              name: user.name,
            });
            logger.info('No-card trial expired, user returned to FREE', {
              userId: user.id,
            });
          }
        } catch (error) {
          const message = `Failed to expire trial for user ${user.id}: ${
            error instanceof Error ? error.message : 'Unknown error'
          }`;
          result.errors.push(message);
          logger.error('Error expiring no-card trial', {
            userId: user.id,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        }
      }

      logger.info('Expire no-card trials completed', {
        processed: result.processed,
        expired: result.expired.length,
        errors: result.errors.length,
      });
      return result;
    } catch (error) {
      logger.error('Failed to expire no-card trials', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw error;
    }
  }
}
