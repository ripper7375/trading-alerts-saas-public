/**
 * Payment reminders (WP-B4), hourly.
 *
 * - **Day 5 and Day 7 of a no-card trial.** A 7-day trial's fifth day starts 72
 *   hours before it ends and its seventh 24 hours before. Day 7 is not sent
 *   with less than 6 hours left: too late to pay and have a slip checked.
 *   A card trial has a Subscription row and charges itself, so it gets none.
 *   A free sample (`TrialGrant.path = 'sample_code'`) is reminded at the same two
 *   moments, with its own event: its mail offers a PRO pass or a plan. Not in
 *   its first 24 hours: a short sample is inside a window the moment it starts.
 * - **Renewal of a bank-transfer period**, 7 and 3 days before it expires.
 * - **Renewal of a Remittance Agent pass**, at the same two moments, with its
 *   own event: the payload carries today's retail price and pass length, which
 *   the e-mail prints. With either setting unreadable nothing is sent or
 *   recorded (fail-closed). Nothing for a customer whose remittance order is
 *   being checked: they have paid, as far as they know. Nothing while the
 *   remittance program is off (or unreadable): the e-mail would send people to
 *   a page that cannot take their money.
 *
 * This job only decides. In one transaction it records the send in
 * `ReminderSend` (unique per user, kind and the period it is about, so a retry
 * or a second instance cannot repeat it) and queues an outbox event;
 * operation-service writes the e-mail and the in-app notice in the reader's
 * language. A new period has a new end date, so it is reminded again.
 *
 * - **A slip waiting 12 hours or more** is reported to the operator: the
 *   customer has paid, and a no-card trial keeps PRO for only 24 hours.
 *
 * The LINE-trial and bank-transfer renewal reminders are off with
 * `TH_TRANSFER_ENABLED`: they link to the transfer page, which does not exist
 * while the flag is off. The sample and remittance reminders are not (they have
 * no link to that page), and neither is the slip alert: a slip already sent
 * still has to be decided.
 *
 * @module crons/payment-reminder.service
 */

import { Injectable } from '@nestjs/common';

import { logger } from '../common/logger.util';
import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { RemittanceConfigService } from '../remittance/remittance-config.service';

const HOUR_MS = 60 * 60 * 1000;
const TRIAL_DAY5_MS = 72 * HOUR_MS;
const TRIAL_DAY7_MS = 24 * HOUR_MS;
const TRIAL_LAST_SEND_MS = 6 * HOUR_MS;
/** A sample's welcome has just said when it ends. */
const SAMPLE_QUIET_MS = 24 * HOUR_MS;
const RENEWAL_FIRST_MS = 7 * 24 * HOUR_MS;
const RENEWAL_SECOND_MS = 3 * 24 * HOUR_MS;
const SLIP_OVERDUE_MS = 12 * HOUR_MS;
/** A remittance order whose payment proof is being checked. */
const REMITTANCE_IN_REVIEW = [
  'UNDER_REVIEW',
  'PENDING_CLEARING',
  'DISPUTED',
  'URGENT_DISPUTE',
];

export type ReminderKind =
  | 'TRIAL_DAY5'
  | 'TRIAL_DAY7'
  | 'RENEWAL_7'
  | 'RENEWAL_3';

export interface PaymentRemindersResult {
  sent: number;
  errors: string[];
}

export interface PaymentRemindersOptions {
  now?: Date;
  env?: Record<string, string | undefined>;
}

interface Reminder {
  userId: string;
  kind: ReminderKind;
  periodEndsAt: Date;
  eventType:
    | 'TRIAL_ENDING_REMINDER'
    | 'SAMPLE_TRIAL_ENDING_REMINDER'
    | 'PREPAID_EXPIRING_REMINDER'
    | 'REMITTANCE_RENEWAL_REMINDER';
  payload: Record<string, string | number>;
}

function isDuplicate(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

@Injectable()
export class PaymentReminderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outboxService: OutboxService,
    private readonly remittanceConfig: RemittanceConfigService
  ) {}

  async sendPaymentReminders(
    options: PaymentRemindersOptions = {}
  ): Promise<PaymentRemindersResult> {
    const { now = new Date(), env = process.env } = options;
    const result: PaymentRemindersResult = { sent: 0, errors: [] };
    await this.alertOverdueSlips(now, result);
    const transferOpen = env['TH_TRANSFER_ENABLED'] === 'true';
    await this.remindTrials(now, transferOpen, result);
    if (transferOpen) await this.remindRenewals(now, result);
    await this.remindRemittanceRenewals(now, result);

    logger.info('Payment reminders completed', {
      sent: result.sent,
      errors: result.errors.length,
    });
    return result;
  }

  /**
   * One alert per submission, recorded like any reminder (the slip's
   * submission time stands in for the period). operation-service mails the
   * operator's address.
   */
  private async alertOverdueSlips(
    now: Date,
    result: PaymentRemindersResult
  ): Promise<void> {
    const slips = await this.prisma.transferOrder.findMany({
      where: {
        status: 'PENDING_REVIEW',
        submittedAt: { lte: new Date(now.getTime() - SLIP_OVERDUE_MS) },
      },
      select: { id: true, reference: true, userId: true, submittedAt: true },
    });

    for (const slip of slips) {
      const submittedAt = slip.submittedAt;
      if (!submittedAt) continue;
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.reminderSend.create({
            data: {
              userId: slip.userId,
              kind: 'SLIP_OVERDUE',
              periodEndsAt: submittedAt,
            },
          });
          await this.outboxService.recordInTransaction(tx, {
            aggregateType: 'TransferOrder',
            aggregateId: slip.id,
            eventType: 'TRANSFER_REVIEW_OVERDUE',
            payload: {
              reference: slip.reference,
              submittedAt: submittedAt.toISOString(),
            },
          });
        });
        result.sent += 1;
      } catch (error) {
        if (isDuplicate(error)) continue;
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        result.errors.push(
          `Slip alert for order ${slip.id} failed: ${message}`
        );
        logger.error('Error queuing an overdue-slip alert', {
          orderId: slip.id,
          error: message,
        });
      }
    }
  }

  private async remindTrials(
    now: Date,
    transferOpen: boolean,
    result: PaymentRemindersResult
  ): Promise<void> {
    const trialists = await this.prisma.user.findMany({
      where: {
        tier: 'PRO',
        trialStatus: 'ACTIVE',
        trialEndDate: {
          gte: new Date(now.getTime() + TRIAL_LAST_SEND_MS),
          lte: new Date(now.getTime() + TRIAL_DAY5_MS),
        },
        isActive: true,
        deletedAt: null,
      },
      select: { id: true, trialEndDate: true },
    });

    for (const user of trialists) {
      const endsAt = user.trialEndDate;
      if (!endsAt) continue;
      const left = endsAt.getTime() - now.getTime();
      if (left < TRIAL_LAST_SEND_MS || left > TRIAL_DAY5_MS) continue;

      await this.attempt(user.id, result, async () => {
        const subscription = await this.prisma.subscription.findUnique({
          where: { userId: user.id },
          select: { id: true },
        });
        if (subscription) return null;
        const grant = await this.prisma.trialGrant.findUnique({
          where: { userId: user.id },
          select: { path: true, startedAt: true },
        });
        // Anything but a sample, an unknown path included, is reminded as before.
        const isSample = grant?.path === 'sample_code';
        if (!isSample && !transferOpen) return null;
        // Nothing is recorded, so a later run still sends it.
        if (
          grant?.path === 'sample_code' &&
          now.getTime() - grant.startedAt.getTime() < SAMPLE_QUIET_MS
        ) {
          return null;
        }
        return {
          userId: user.id,
          kind: left <= TRIAL_DAY7_MS ? 'TRIAL_DAY7' : 'TRIAL_DAY5',
          periodEndsAt: endsAt,
          eventType: isSample
            ? 'SAMPLE_TRIAL_ENDING_REMINDER'
            : 'TRIAL_ENDING_REMINDER',
          payload: { endsAt: endsAt.toISOString() },
        };
      });
    }
  }

  private async remindRenewals(
    now: Date,
    result: PaymentRemindersResult
  ): Promise<void> {
    const periods = await this.prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        billingProvider: 'BANK_TRANSFER',
        stripeSubscriptionId: null,
        expiresAt: {
          gt: now,
          lte: new Date(now.getTime() + RENEWAL_FIRST_MS),
        },
      },
      select: { userId: true, expiresAt: true },
    });

    for (const period of periods) {
      const expiresAt = period.expiresAt;
      if (!expiresAt) continue;
      const left = expiresAt.getTime() - now.getTime();

      await this.attempt(period.userId, result, async () => ({
        userId: period.userId,
        kind: left <= RENEWAL_SECOND_MS ? 'RENEWAL_3' : 'RENEWAL_7',
        periodEndsAt: expiresAt,
        eventType: 'PREPAID_EXPIRING_REMINDER',
        payload: { expiresAt: expiresAt.toISOString() },
      }));
    }
  }

  /**
   * `aggregateId` is the buyer's user id and the payload is exactly what
   * operation-service reads (docs/handoffs/remittance-m2b-pr1.md): the retail
   * price, the pass length and the end date, never the fee or a settlement
   * figure. The settings are read only when a pass is about to end.
   */
  private async remindRemittanceRenewals(
    now: Date,
    result: PaymentRemindersResult
  ): Promise<void> {
    const periods = await this.prisma.subscription.findMany({
      where: {
        status: 'ACTIVE',
        billingProvider: 'REMITTANCE_AGENT',
        stripeSubscriptionId: null,
        expiresAt: {
          gt: now,
          lte: new Date(now.getTime() + RENEWAL_FIRST_MS),
        },
      },
      select: { userId: true, expiresAt: true },
    });
    if (periods.length === 0) return;

    const inReview = new Set(
      (
        await this.prisma.remittanceOrder.findMany({
          where: {
            userId: { in: periods.map((period) => period.userId) },
            status: { in: REMITTANCE_IN_REVIEW },
          },
          select: { userId: true },
        })
      ).map((order) => order.userId)
    );

    let priceUsd: number;
    let durationDays: number;
    try {
      // The kill switch: off (or unreadable) sends and records nothing.
      const { programEnabled } = await this.remittanceConfig.getSettings();
      if (programEnabled.value !== true) {
        logger.info('Remittance renewal reminders held: program is off', {
          waiting: periods.length,
        });
        return;
      }
      priceUsd = await this.remittanceConfig.requireSetting(
        'monthlyRetailPriceUsd'
      );
      durationDays =
        await this.remittanceConfig.requireSetting('planDurationDays');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      result.errors.push(`Remittance renewal reminders skipped: ${message}`);
      logger.error('Remittance renewal reminders skipped', {
        waiting: periods.length,
        error: message,
      });
      return;
    }

    for (const period of periods) {
      const expiresAt = period.expiresAt;
      if (!expiresAt || inReview.has(period.userId)) continue;
      const left = expiresAt.getTime() - now.getTime();

      await this.attempt(period.userId, result, async () => ({
        userId: period.userId,
        kind: left <= RENEWAL_SECOND_MS ? 'RENEWAL_3' : 'RENEWAL_7',
        periodEndsAt: expiresAt,
        eventType: 'REMITTANCE_RENEWAL_REMINDER',
        payload: {
          priceUsd,
          durationDays,
          expiresAt: expiresAt.toISOString(),
        },
      }));
    }
  }

  /**
   * One user's reminder: nothing while their slip waits for review (they have
   * paid, as far as they know), nothing twice, and one failure stops only that
   * user.
   */
  private async attempt(
    userId: string,
    result: PaymentRemindersResult,
    build: () => Promise<Reminder | null>
  ): Promise<void> {
    try {
      const inReview = await this.prisma.transferOrder.findFirst({
        where: { userId, status: 'PENDING_REVIEW' },
        select: { id: true },
      });
      if (inReview) return;

      const reminder = await build();
      if (!reminder) return;

      await this.prisma.$transaction(async (tx) => {
        await tx.reminderSend.create({
          data: {
            userId: reminder.userId,
            kind: reminder.kind,
            periodEndsAt: reminder.periodEndsAt,
          },
        });
        await this.outboxService.recordInTransaction(tx, {
          aggregateType: 'User',
          aggregateId: reminder.userId,
          eventType: reminder.eventType,
          payload: reminder.payload,
        });
      });
      result.sent += 1;
    } catch (error) {
      // Already sent on an earlier run: not a failure.
      if (isDuplicate(error)) return;
      const message = error instanceof Error ? error.message : 'Unknown error';
      result.errors.push(`Reminder for user ${userId} failed: ${message}`);
      logger.error('Error sending a payment reminder', {
        userId,
        error: message,
      });
    }
  }
}
