/**
 * Card-only Stripe Checkout for a reseller's wholesale remittance (Milestone 5, design 5.3.E,
 * decision D8 / H-18).
 *
 * The reseller is whoever the JWT names (`userId`): there is no `resellerId` in the request, so
 * one reseller can never open a checkout for another. The unit price is the contract's SEALED
 * `wholesalePriceUsd` (priceSource CONTRACT_LOCKED); there is no fallback price anywhere, and the
 * program switch is read fail-closed (a database failure refuses, it never assumes "on").
 *
 * Order of work, built so a code can never be stranded:
 *   1. one short transaction creates the PENDING_VERIFICATION settlement and binds the chosen
 *      PENDING_PAYMENT codes to it (`updateMany` guarded on `settlementId: null`, `count` asserted),
 *      so two settlements can never target the same code;
 *   2. THEN Stripe is called (idempotency key `reseller_settlement_<id>`);
 *   3. a definitive Stripe refusal unbinds the codes and rejects the settlement; an ambiguous
 *      failure (timeout, 5xx) leaves it open, and the reseller's next attempt re-runs the same
 *      idempotent request (or a settlement older than Stripe's idempotency window is released).
 * A settlement whose session has expired is released the next time its reseller opens a checkout.
 */

import { randomInt } from 'crypto';

import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '@prisma/client';

import { logger } from '../common/logger.util';
import { PrismaService } from '../prisma/prisma.service';
import { StripeService } from '../stripe/stripe.service';

import { centsToDecimalString, toCents } from './reseller-admin.service';
import {
  CHECKOUT_SESSION_TTL_SECONDS,
  CODE_STATUS,
  CONTRACT_STATUS,
  RESELLER_AUDIT_ACTION,
  RESELLER_TX_OPTIONS,
  SETTLEMENT_STATUS,
  STRIPE_CHECKOUT_METHOD,
} from './reseller.constants';

/** Mirrors `RESELLER_CODE_ALPHABET` (lib/reseller/code-generator.ts): no 0, 1, I, L, O, U. */
const REFERENCE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Stripe keeps an idempotency key for 24 hours; a settlement without a session id is safe to drop after that. */
const IDEMPOTENCY_WINDOW_MS = 24 * 3600 * 1000;

/** Stripe refuses an `expires_at` closer than 30 minutes. */
const MIN_SESSION_LIFETIME_MS = 31 * 60 * 1000;

export const RESELLER_PROGRAM_SWITCH_KEY = 'reseller_program_enabled';
export const RESELLER_STRIPE_CHECKOUT_SWITCH_KEY =
  'reseller_stripe_checkout_enabled';

export interface ResellerCheckoutInput {
  userId: string;
  email: string;
  codeIds: string[];
}

export interface ResellerCheckoutResult {
  checkoutUrl: string;
  settlementId: string;
  reference: string;
}

type Settlement = Prisma.ResellerSettlementGetPayload<object>;

function newReference(): string {
  let suffix = '';
  for (let i = 0; i < 10; i += 1) {
    suffix += REFERENCE_ALPHABET.charAt(randomInt(REFERENCE_ALPHABET.length));
  }
  return `RS${suffix}`;
}

/** A Stripe request Stripe itself refused (4xx): retrying the same request cannot succeed. */
function isDefinitiveStripeRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { statusCode } = error as { statusCode?: unknown };
  return (
    typeof statusCode === 'number' && statusCode >= 400 && statusCode < 500
  );
}

@Injectable()
export class ResellerCheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly config: ConfigService
  ) {}

  async createCheckout(
    input: ResellerCheckoutInput
  ): Promise<ResellerCheckoutResult> {
    const codeIds = [...new Set(input.codeIds)];
    if (codeIds.length !== input.codeIds.length) {
      throw new ConflictException({
        error: 'A code is listed twice',
        code: 'DUPLICATE_CODE_ID',
      });
    }

    await this.assertProgramEnabled();
    await this.assertStripeCheckoutEnabled();
    const baseUrl = this.config.get<string>('NEXTAUTH_URL');
    if (!baseUrl) {
      logger.error('[ResellerCheckout] NEXTAUTH_URL is not set');
      throw new ServiceUnavailableException({
        error: 'Checkout is temporarily unavailable',
        code: 'CHECKOUT_NOT_CONFIGURED',
      });
    }

    const now = new Date();
    // The reseller comes from the token only (never from the body).
    const profile = await this.prisma.resellerProfile.findUnique({
      where: { userId: input.userId },
      select: { id: true, status: true },
    });
    if (!profile) {
      throw new NotFoundException({
        error: 'Reseller not found',
        code: 'RESELLER_NOT_FOUND',
      });
    }
    if (profile.status !== 'ACTIVE') {
      throw new ForbiddenException({
        error: 'The reseller account is not active',
        code: 'RESELLER_NOT_ACTIVE',
      });
    }

    const contract = await this.prisma.resellerContract.findFirst({
      where: {
        resellerId: profile.id,
        status: CONTRACT_STATUS.ACTIVE,
        endDate: { gt: now },
      },
    });
    if (!contract) {
      throw new ConflictException({
        error: 'The contract is not active',
        code: 'CONTRACT_NOT_ACTIVE',
      });
    }
    const unitCents = toCents(contract.wholesalePriceUsd);
    if (!Number.isInteger(unitCents) || unitCents <= 0) {
      // The sealed price is unusable: refuse, never substitute a figure.
      throw new ServiceUnavailableException({
        error: 'Reseller pricing is not configured',
        code: 'RESELLER_PRICING_UNSET',
      });
    }

    const open = await this.reconcileOpenCheckouts(profile.id, now);
    const requested = [...codeIds].sort().join(',');
    for (const entry of open) {
      const bound = (
        await this.prisma.resellerCode.findMany({
          where: { settlementId: entry.settlement.id },
          select: { id: true },
        })
      )
        .map((code) => code.id)
        .sort()
        .join(',');
      if (bound !== requested) continue;
      // The same codes are already waiting on a checkout: hand that one back.
      if (entry.url) {
        return {
          checkoutUrl: entry.url,
          settlementId: entry.settlement.id,
          reference: entry.settlement.reference,
        };
      }
      return this.openSession(entry.settlement, input.email, contract, baseUrl);
    }

    const settlement = await this.createSettlementAndBind({
      userId: input.userId,
      resellerId: profile.id,
      contract,
      unitCents,
      codeIds,
      now,
    });
    return this.openSession(settlement, input.email, contract, baseUrl);
  }

  /** Fail-closed program switch: the env kill switch, then the SystemConfig row (default off). */
  private async assertProgramEnabled(): Promise<void> {
    if (this.config.get<string>('RESELLER_PROGRAM_ENABLED') === 'false') {
      throw new ForbiddenException({
        error: 'The reseller program is switched off',
        code: 'RESELLER_PROGRAM_DISABLED',
      });
    }
    let row: { value: string } | null;
    try {
      row = await this.prisma.systemConfig.findUnique({
        where: { key: RESELLER_PROGRAM_SWITCH_KEY },
        select: { value: true },
      });
    } catch (error) {
      logger.error('[ResellerCheckout] SystemConfig read failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw new ServiceUnavailableException({
        error: 'The reseller program setting could not be read',
        code: 'RESELLER_PROGRAM_UNAVAILABLE',
      });
    }
    if (row?.value.trim().toLowerCase() !== 'true') {
      throw new ForbiddenException({
        error: 'The reseller program is switched off',
        code: 'RESELLER_PROGRAM_DISABLED',
      });
    }
  }

  /** Fail-closed card switch (Milestone 6a): only the value `true` opens checkout. */
  private async assertStripeCheckoutEnabled(): Promise<void> {
    let row: { value: string } | null;
    try {
      row = await this.prisma.systemConfig.findUnique({
        where: { key: RESELLER_STRIPE_CHECKOUT_SWITCH_KEY },
        select: { value: true },
      });
    } catch (error) {
      logger.error('[ResellerCheckout] SystemConfig read failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      row = null;
    }
    if (row?.value.trim().toLowerCase() !== 'true') {
      throw new ForbiddenException({
        error: 'Card payment is not available right now',
        code: 'STRIPE_CHECKOUT_DISABLED',
      });
    }
  }

  private async createSettlementAndBind(input: {
    userId: string;
    resellerId: string;
    contract: Prisma.ResellerContractGetPayload<object>;
    unitCents: number;
    codeIds: string[];
    now: Date;
  }): Promise<Settlement> {
    const { contract, codeIds, now } = input;
    return this.prisma.$transaction(async (tx) => {
      const available = await tx.resellerCode.count({
        where: {
          id: { in: codeIds },
          resellerId: input.resellerId,
          contractId: contract.id,
          status: CODE_STATUS.PENDING_PAYMENT,
          settlementId: null,
          pendingExpiresAt: { gt: now },
        },
      });
      if (available !== codeIds.length) {
        throw new ConflictException({
          error:
            'Some codes are not unpaid stock of your contract, or are already on a payment',
          code: 'CODES_NOT_AVAILABLE',
        });
      }

      const settlement = await tx.resellerSettlement.create({
        data: {
          reference: newReference(),
          resellerId: input.resellerId,
          contractId: contract.id,
          paymentMethod: STRIPE_CHECKOUT_METHOD,
          codeCount: codeIds.length,
          unitWholesalePriceUsd: contract.wholesalePriceUsd,
          totalAmountUsd: centsToDecimalString(
            input.unitCents * codeIds.length
          ),
          currency: 'USD',
          priceSource: 'CONTRACT_LOCKED',
          priceResolvedAt: now,
          status: SETTLEMENT_STATUS.PENDING_VERIFICATION,
        },
      });

      const bound = await tx.resellerCode.updateMany({
        where: {
          id: { in: codeIds },
          resellerId: input.resellerId,
          contractId: contract.id,
          status: CODE_STATUS.PENDING_PAYMENT,
          settlementId: null,
        },
        data: { settlementId: settlement.id },
      });
      if (bound.count !== codeIds.length) {
        // Throwing rolls the settlement insert back with it.
        throw new ConflictException({
          error: 'The codes changed while the payment was being prepared',
          code: 'CODES_NOT_AVAILABLE',
        });
      }

      await tx.resellerAuditLog.create({
        data: {
          resellerId: input.resellerId,
          actorId: input.userId,
          actorRole: 'RESELLER',
          action: RESELLER_AUDIT_ACTION.SETTLEMENT_CREATED,
          entityType: 'ResellerSettlement',
          entityId: settlement.id,
          metadata: {
            reference: settlement.reference,
            codeCount: codeIds.length,
            paymentMethod: STRIPE_CHECKOUT_METHOD,
          },
        },
      });
      return settlement;
    }, RESELLER_TX_OPTIONS);
  }

  /** Create (or re-create, idempotently) the Stripe session of an open settlement and store its id. */
  private async openSession(
    settlement: Settlement,
    email: string,
    contract: Prisma.ResellerContractGetPayload<object>,
    baseUrl: string
  ): Promise<ResellerCheckoutResult> {
    // Derived from the settlement, so a repeat of the request carries identical parameters.
    const expiresAtMs =
      settlement.createdAt.getTime() + CHECKOUT_SESSION_TTL_SECONDS * 1000;
    if (expiresAtMs - Date.now() < MIN_SESSION_LIFETIME_MS) {
      throw new ConflictException({
        error:
          'A payment for these codes is still being closed. Try again later.',
        code: 'CHECKOUT_PENDING',
      });
    }

    let session;
    try {
      session = await this.stripe.createResellerWholesaleSession({
        settlementId: settlement.id,
        customerEmail: email,
        unitAmountCents: toCents(settlement.unitWholesalePriceUsd),
        quantity: settlement.codeCount,
        codeDurationDays: contract.codeDurationDays,
        successUrl: `${baseUrl}/reseller/dashboard?checkout=success`,
        cancelUrl: `${baseUrl}/reseller/dashboard?checkout=cancelled`,
        expiresAtSeconds: Math.floor(expiresAtMs / 1000),
      });
    } catch (error) {
      logger.error('[ResellerCheckout] Stripe session creation failed', {
        settlementId: settlement.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      if (isDefinitiveStripeRefusal(error)) {
        await this.release(settlement, 'STRIPE_SESSION_FAILED');
      }
      throw new BadGatewayException({
        error: 'The payment page could not be created. Please try again.',
        code: 'CHECKOUT_FAILED',
      });
    }
    if (!session.url) {
      await this.release(settlement, 'STRIPE_SESSION_FAILED');
      throw new BadGatewayException({
        error: 'The payment page could not be created. Please try again.',
        code: 'CHECKOUT_FAILED',
      });
    }

    await this.prisma.resellerSettlement.updateMany({
      where: {
        id: settlement.id,
        status: SETTLEMENT_STATUS.PENDING_VERIFICATION,
      },
      data: { stripeCheckoutSessionId: session.id },
    });
    return {
      checkoutUrl: session.url,
      settlementId: settlement.id,
      reference: settlement.reference,
    };
  }

  /**
   * The reseller's open Stripe settlements, after releasing the dead ones: a session Stripe
   * reports `expired`, or a settlement that never got a session and is older than Stripe's
   * idempotency window. A `complete` session is left alone (the webhook owns it).
   */
  private async reconcileOpenCheckouts(
    resellerId: string,
    now: Date
  ): Promise<Array<{ settlement: Settlement; url: string | null }>> {
    const settlements = await this.prisma.resellerSettlement.findMany({
      where: {
        resellerId,
        paymentMethod: STRIPE_CHECKOUT_METHOD,
        status: SETTLEMENT_STATUS.PENDING_VERIFICATION,
      },
    });
    const live: Array<{ settlement: Settlement; url: string | null }> = [];
    for (const settlement of settlements) {
      if (!settlement.stripeCheckoutSessionId) {
        if (
          now.getTime() - settlement.createdAt.getTime() >
          IDEMPOTENCY_WINDOW_MS
        ) {
          await this.release(settlement, 'CHECKOUT_SESSION_EXPIRED');
        } else {
          live.push({ settlement, url: null });
        }
        continue;
      }
      try {
        const session = await this.stripe.retrieveCheckoutSession(
          settlement.stripeCheckoutSessionId
        );
        if (session.status === 'expired') {
          await this.release(settlement, 'CHECKOUT_SESSION_EXPIRED');
        } else if (session.status === 'open') {
          live.push({ settlement, url: session.url });
        }
      } catch (error) {
        // Unknown state: keep the settlement and its codes locked, never guess.
        logger.error('[ResellerCheckout] Session lookup failed', {
          settlementId: settlement.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
        live.push({ settlement, url: null });
      }
    }
    return live;
  }

  /** PENDING_VERIFICATION -> REJECTED and the bound codes unbound, atomically. */
  private async release(settlement: Settlement, reason: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.resellerSettlement.updateMany({
        where: {
          id: settlement.id,
          status: SETTLEMENT_STATUS.PENDING_VERIFICATION,
        },
        data: {
          status: SETTLEMENT_STATUS.REJECTED,
          rejectReason: reason,
          verifiedAt: now,
          verifiedBy: 'SYSTEM:CHECKOUT',
        },
      });
      if (moved.count !== 1) return;
      const released = await tx.resellerCode.updateMany({
        where: {
          settlementId: settlement.id,
          status: CODE_STATUS.PENDING_PAYMENT,
        },
        data: { settlementId: null },
      });
      await tx.resellerAuditLog.create({
        data: {
          resellerId: settlement.resellerId,
          actorId: 'SYSTEM:CHECKOUT',
          actorRole: 'SYSTEM_CRON',
          action: RESELLER_AUDIT_ACTION.SETTLEMENT_CHECKOUT_RELEASED,
          entityType: 'ResellerSettlement',
          entityId: settlement.id,
          metadata: {
            reference: settlement.reference,
            reason,
            releasedCodes: released.count,
          },
        },
      });
    }, RESELLER_TX_OPTIONS);
  }
}
