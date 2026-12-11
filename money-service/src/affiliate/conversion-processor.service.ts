/**
 * Affiliate Conversion Processor
 *
 * Ported from lib/affiliate/conversion-processor.ts (Session 4A-4, File
 * 2/4). Converted to a real `@Injectable()` with `PrismaService` and
 * `AffiliateConfigService` constructor-injected (was free functions taking
 * the `prisma` singleton import and a bare `getBasePriceUsd` import), same
 * pattern as Session 4A-2's cron/disbursement services. Query/mutation
 * logic byte-identical.
 *
 * Shared, provider-agnostic processing of an affiliate code conversion.
 * Called by BOTH payment webhooks (Stripe and dLocal) when a payment that
 * carried an affiliate/discount code completes. Stripe webhook is Slice 4,
 * out of scope this session — only the dLocal call site is wired up here.
 *
 * Responsibilities:
 * - Mark the affiliate code as USED (idempotent)
 * - Create the Commission record (PENDING)
 * - Update AffiliateProfile usage/earnings counters
 *
 * SYSTEMCONFIG INTEGRATION:
 * - Base price is fetched dynamically via AffiliateConfigService.getBasePriceUsd()
 * - Discount/commission percentages come from the code itself (snapshotted
 *   from SystemConfig at distribution time), keeping payout consistent with
 *   what the customer was actually promised.
 */

import { Injectable } from '@nestjs/common';

import { isUniqueConstraintError } from '../common/prisma-errors.util';
import { PrismaService } from '../prisma/prisma.service';

import { logger } from '../common/logger.util';

import {
  commissionMonthsBefore,
  commissionMonthsForInterval,
  commissionWindow,
  type CommissionBillingInterval,
} from './affiliate.constants';
import { AffiliateConfigService } from './affiliate-config.service';
import { calculateFullBreakdown } from './commission-calculator';
import { effectiveRate } from './effective-rate';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface ConversionInput {
  /** The affiliate code string used at checkout (normalized or raw) */
  code: string;
  /** ID of the paying user */
  userId: string;
  /** ID of the subscription created by the payment (if available) */
  subscriptionId?: string | null;
  /**
   * Gross revenue for the sale in USD, BEFORE discount.
   * When omitted, the dynamic base price from SystemConfig is used.
   */
  grossRevenueUsd?: number;
  /** Payment provider for audit logging ('STRIPE' | 'DLOCAL') */
  provider: string;
}

export interface ConversionResult {
  processed: boolean;
  reason?: string;
  commissionId?: string;
  commissionAmount?: number;
  /** The affiliate's own `User.id` (F50) -- the commission recipient, NOT
   * `input.userId` (the paying subscriber). */
  affiliateUserId?: string;
  /** The affiliate code used for this conversion (F50). */
  code?: string;
  /** The affiliate's running total earnings in USD after this conversion
   * (F50). */
  totalEarnings?: number;
}

export interface ReservationInput {
  /** The affiliate code string to reserve (normalized or raw) */
  code: string;
  /** ID of the user redeeming the code */
  userId: string;
  /** Stripe subscription id created by this checkout, if available */
  subscriptionId?: string | null;
}

export interface ReservationResult {
  reserved: boolean;
  reason?: string;
  affiliateCodeId?: string;
}

export interface CreditInput {
  /** AffiliateCode.id reserved earlier at checkout */
  affiliateCodeId: string;
  /** ID of the paying user */
  userId: string;
  /** Stripe subscription id, if available */
  subscriptionId?: string | null;
  /** Actual amount collected on this invoice, in USD (gross, before discount) */
  grossRevenueUsd: number;
  /** The Stripe invoice this billing cycle's commission is for -- per-cycle
   * idempotency key (recurring-commission follow-up). */
  stripeInvoiceId: string;
  /** Billing interval of this invoice -- the months of lifetime it covers (1
   * monthly, 12 yearly, the prorated upgrade invoice included; decision E4). */
  interval: CommissionBillingInterval;
  /**
   * Looks up how many months each of the subscription's invoices covered, keyed
   * by Stripe invoice id (E4). Called only when an earlier commission exists. If
   * it is missing or throws, the earlier invoices count as `fallbackPriorMonths`.
   */
  resolvePriorInvoiceMonths?: () => Promise<Record<string, number>>;
  /**
   * Months an earlier invoice that cannot be resolved counts for: the months of
   * the plan the subscription had before this invoice. Defaults to this
   * invoice's own months, which is the pre-E4 behaviour (24 monthly or 2 annual
   * invoices) for a subscription that never switched.
   */
  fallbackPriorMonths?: number;
}

export interface CreditResult extends ConversionResult {
  /** True once the 24-month cap is reached -- on this invoice or an earlier one
   * -- callers use this to clear Subscription.affiliateCodeId. */
  capReached?: boolean;
}

@Injectable()
export class ConversionProcessorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly affiliateConfigService: AffiliateConfigService
  ) {}

  /**
   * Process an affiliate code conversion after a completed payment.
   *
   * Idempotent: if the code is already USED (e.g. webhook retry), the call
   * is a no-op and reports why.
   *
   * @param input - Conversion details
   * @returns Result describing what was (or was not) processed
   */
  async processAffiliateConversion(
    input: ConversionInput
  ): Promise<ConversionResult> {
    const normalizedCode = input.code.trim().toUpperCase();

    const affiliateCode = await this.prisma.affiliateCode.findUnique({
      where: { code: normalizedCode },
      include: {
        affiliateProfile: { select: { id: true, status: true, userId: true } },
      },
    });

    if (!affiliateCode) {
      return { processed: false, reason: 'CODE_NOT_FOUND' };
    }

    // Idempotency guard: webhook retries must not double-pay
    if (affiliateCode.status === 'USED') {
      return { processed: false, reason: 'ALREADY_USED' };
    }

    if (affiliateCode.status !== 'ACTIVE') {
      return { processed: false, reason: `CODE_${affiliateCode.status}` };
    }

    if (affiliateCode.affiliateProfile?.status !== 'ACTIVE') {
      return { processed: false, reason: 'AFFILIATE_NOT_ACTIVE' };
    }

    // Gross revenue: actual sale amount when provided, dynamic base otherwise
    const grossRevenue =
      input.grossRevenueUsd && input.grossRevenueUsd > 0
        ? input.grossRevenueUsd
        : await this.affiliateConfigService.getBasePriceUsd();

    const breakdown = calculateFullBreakdown(
      grossRevenue,
      affiliateCode.discountPercent,
      affiliateCode.commissionPercent
    );

    // Atomic: code flip + commission + profile counters succeed or fail together
    const processed = await this.prisma.$transaction(async (tx) => {
      // Remediation Tier 2 §6.2: the ACTIVE/USED checks above are a plain read
      // outside this transaction, so two concurrent deliveries of the same
      // payment both pass them. The claim itself is a conditional update: only
      // the delivery that still finds the code ACTIVE flips it (count 1) and
      // goes on to pay; the other matches nothing (count 0) and pays nothing.
      const claimed = await tx.affiliateCode.updateMany({
        where: { id: affiliateCode.id, status: 'ACTIVE' },
        data: {
          status: 'USED',
          usedAt: new Date(),
          usedBy: input.userId,
          subscriptionId: input.subscriptionId ?? null,
        },
      });
      if (claimed.count === 0) return null;

      const commission = await tx.commission.create({
        data: {
          affiliateProfileId: affiliateCode.affiliateProfileId,
          affiliateCodeId: affiliateCode.id,
          userId: input.userId,
          subscriptionId: input.subscriptionId ?? null,
          grossRevenue: breakdown.grossRevenue,
          discountAmount: breakdown.discountAmount,
          netRevenue: breakdown.netRevenue,
          commissionAmount: breakdown.commissionAmount,
          status: 'PENDING',
          earnedAt: new Date(),
        },
      });

      const updatedProfile = await tx.affiliateProfile.update({
        where: { id: affiliateCode.affiliateProfileId },
        data: {
          totalCodesUsed: { increment: 1 },
          totalEarnings: { increment: breakdown.commissionAmount },
          pendingCommissions: { increment: breakdown.commissionAmount },
        },
      });

      return { commission, updatedProfile };
    });

    if (!processed) {
      // A concurrent delivery claimed the code between the read and the update.
      return { processed: false, reason: 'ALREADY_USED' };
    }
    const { commission, updatedProfile } = processed;

    return {
      processed: true,
      commissionId: commission.id,
      commissionAmount: breakdown.commissionAmount,
      affiliateUserId: affiliateCode.affiliateProfile.userId,
      code: affiliateCode.code,
      totalEarnings: Number(updatedProfile.totalEarnings),
    };
  }

  /**
   * Reserve an affiliate code at checkout time, WITHOUT paying commission
   * (davintrade commission-timing fix). Used by the Stripe path only --
   * dLocal's payment webhook already fires on real money collected, so it
   * keeps using the atomic `processAffiliateConversion` above unchanged.
   * Stripe's `checkout.session.completed` fires before any charge happens
   * when a trial is configured, so crediting a commission there paid
   * affiliates on signups that later failed to pay or were cancelled
   * during the trial. Marking the code USED here still happens immediately
   * -- that's what stops the SAME code being redeemed twice -- only the
   * payout itself is deferred to `creditAffiliateCommission` below.
   */
  async reserveAffiliateCode(
    input: ReservationInput
  ): Promise<ReservationResult> {
    const normalizedCode = input.code.trim().toUpperCase();

    const affiliateCode = await this.prisma.affiliateCode.findUnique({
      where: { code: normalizedCode },
      include: { affiliateProfile: { select: { status: true } } },
    });

    if (!affiliateCode) {
      return { reserved: false, reason: 'CODE_NOT_FOUND' };
    }
    if (affiliateCode.status === 'USED') {
      return { reserved: false, reason: 'ALREADY_USED' };
    }
    if (affiliateCode.status !== 'ACTIVE') {
      return { reserved: false, reason: `CODE_${affiliateCode.status}` };
    }
    if (affiliateCode.affiliateProfile?.status !== 'ACTIVE') {
      return { reserved: false, reason: 'AFFILIATE_NOT_ACTIVE' };
    }

    // The ACTIVE check above is a plain read, so two checkouts redeeming one
    // code both pass it. The reservation itself is a conditional update (same
    // fix as processAffiliateConversion): only the call that still finds the
    // code ACTIVE flips it (count 1); the other matches nothing (count 0).
    const claimed = await this.prisma.affiliateCode.updateMany({
      where: { id: affiliateCode.id, status: 'ACTIVE' },
      data: {
        status: 'USED',
        usedAt: new Date(),
        usedBy: input.userId,
        subscriptionId: input.subscriptionId ?? null,
      },
    });
    if (claimed.count === 0) {
      return { reserved: false, reason: 'ALREADY_USED' };
    }

    return { reserved: true, affiliateCodeId: affiliateCode.id };
  }

  /**
   * Credit the referring affiliate's commission for a code reserved
   * earlier at checkout (davintrade commission-timing fix). Call only once
   * real money has actually been collected -- the Stripe webhook path
   * calls this from `invoice.payment_succeeded` on EVERY qualifying
   * invoice, not just the first (recurring-commission follow-up).
   *
   * Cycle 1 (the original discounted signup) applies the code's
   * discountPercent; later invoices, for as long as fewer than 24 months of
   * lifetime came before them (decision E4: a monthly invoice covers 1
   * month, a yearly one 12, the prorated upgrade invoice 12; an invoice that
   * crosses month 24 is paid in full and the next one is not), pay
   * commission on the FULL, undiscounted price (the Stripe coupon is
   * `duration: 'once'`, so only the affiliate's commission recurs, not the
   * customer's discount). Idempotent per invoice, not per code: a
   * redelivered webhook for the SAME invoice is a no-op, but a genuinely
   * later invoice (the next renewal) still creates its own row.
   * `capReached: true` tells the caller (StripeWebhookService) to clear
   * Subscription.affiliateCodeId -- either because this credit just hit the
   * cap, or because it was already hit on a prior cycle.
   */
  async creditAffiliateCommission(input: CreditInput): Promise<CreditResult> {
    const affiliateCode = await this.prisma.affiliateCode.findUnique({
      where: { id: input.affiliateCodeId },
      include: { affiliateProfile: { select: { id: true, userId: true } } },
    });

    if (!affiliateCode) {
      return { processed: false, reason: 'CODE_NOT_FOUND' };
    }

    const priorCommissions = await this.prisma.commission.findMany({
      where: {
        affiliateCodeId: affiliateCode.id,
        clawbackOfCommissionId: null,
      },
      select: { stripeInvoiceId: true },
    });

    if (
      priorCommissions.some((c) => c.stripeInvoiceId === input.stripeInvoiceId)
    ) {
      return { processed: false, reason: 'ALREADY_CREDITED' };
    }

    // E4: the cap counts months of lifetime covered, not invoices, so a switch
    // of billing period neither stops the commission early nor stretches it.
    let monthsByInvoiceId: Record<string, number> | null = null;
    if (priorCommissions.length > 0 && input.resolvePriorInvoiceMonths) {
      try {
        monthsByInvoiceId = await input.resolvePriorInvoiceMonths();
      } catch (error) {
        logger.warn(
          '[Commission] Could not read the months of the earlier invoices; counting them as the previous plan',
          {
            error: error instanceof Error ? error.message : 'Unknown error',
          }
        );
      }
    }
    const monthsBefore = commissionMonthsBefore(
      priorCommissions.map((c) => c.stripeInvoiceId),
      monthsByInvoiceId,
      input.fallbackPriorMonths ?? commissionMonthsForInterval(input.interval)
    );
    const window = commissionWindow(monthsBefore, input.interval);

    if (!window.payable) {
      return { processed: false, reason: 'CAP_REACHED', capReached: true };
    }

    const isFirstCycle = priorCommissions.length === 0;
    // A code keeps the percentages it was issued with, up to the current
    // SystemConfig ones: at 0 the program has no effect on any amount.
    const [configDiscount, configCommission] = await Promise.all([
      this.affiliateConfigService.getDiscountPercent(),
      this.affiliateConfigService.getCommissionPercent(),
    ]);
    const breakdown = calculateFullBreakdown(
      input.grossRevenueUsd,
      isFirstCycle
        ? effectiveRate(affiliateCode.discountPercent, configDiscount)
        : 0,
      effectiveRate(affiliateCode.commissionPercent, configCommission)
    );

    const created = await this.prisma
      .$transaction(async (tx) => {
        const commission = await tx.commission.create({
          data: {
            affiliateProfileId: affiliateCode.affiliateProfileId,
            affiliateCodeId: affiliateCode.id,
            userId: input.userId,
            subscriptionId: input.subscriptionId ?? null,
            stripeInvoiceId: input.stripeInvoiceId,
            grossRevenue: breakdown.grossRevenue,
            discountAmount: breakdown.discountAmount,
            netRevenue: breakdown.netRevenue,
            commissionAmount: breakdown.commissionAmount,
            status: 'PENDING',
            earnedAt: new Date(),
          },
        });

        const updatedProfile = await tx.affiliateProfile.update({
          where: { id: affiliateCode.affiliateProfileId },
          data: {
            totalCodesUsed: { increment: 1 },
            totalEarnings: { increment: breakdown.commissionAmount },
            pendingCommissions: { increment: breakdown.commissionAmount },
          },
        });

        return { commission, updatedProfile };
      })
      .catch((error: unknown) => {
        // Remediation Tier 2 §6.1: (affiliateCodeId, stripeInvoiceId) is unique
        // in the database. The read of priorCommissions above takes no lock, so
        // a concurrent delivery of this same invoice (the monolith's endpoint
        // and this service's both receive it) can pass that check too. The
        // loser's insert is refused here, and the whole transaction -- the
        // commission AND the affiliate's counters -- rolled back, so nothing is
        // credited twice.
        if (isUniqueConstraintError(error)) return null;
        throw error;
      });

    if (!created) {
      return { processed: false, reason: 'ALREADY_CREDITED' };
    }
    const { commission, updatedProfile } = created;

    return {
      processed: true,
      commissionId: commission.id,
      commissionAmount: breakdown.commissionAmount,
      affiliateUserId: affiliateCode.affiliateProfile.userId,
      code: affiliateCode.code,
      totalEarnings: Number(updatedProfile.totalEarnings),
      capReached: window.capReached,
    };
  }
}
