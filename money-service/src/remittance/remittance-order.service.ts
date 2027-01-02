/**
 * The customer side of a Remittance Agent order (design rev 5.3, section 3.3 steps 2 to 4).
 *
 * `create` checks who may buy, quotes the price from a live rate, and in one transaction under the
 * canonical locks assigns an agent, inserts the order and moves the settlement debit from the
 * agent's float to pending. Nothing is sold while a setting, the rate, the queue or an eligible
 * agent is missing. One customer holds at most one order with a reserve.
 *
 * @module remittance/remittance-order.service
 */

import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';

import { logger } from '../common/logger.util';
import { PrismaService } from '../prisma/prisma.service';
import { MONEY_KEY_PREFIX } from '../queue/queue.constants';
import { RedisService } from '../redis/redis.service';
import { heldPlanKindOf } from '../stripe/held-plan';

import { newReference } from './remittance-common';
import {
  RemittanceConfigService,
  RemittancePricingUnsetException,
  REMITTANCE_UNAVAILABLE_MESSAGE,
} from './remittance-config.service';
import { REMITTANCE_SETTING_DEFINITIONS } from './remittance-config.rules';
import { decryptRemittanceDetails } from './remittance-details-crypto';
import { RemittanceFxService } from './remittance-fx.service';
import { postLedger } from './remittance-ledger';
import {
  ownerOrderView,
  type OwnerOrderView,
  type PaymentAccountView,
} from './remittance-order.view';
import { assignAgent } from './remittance-queue';
import { quoteLocalAmount } from './remittance-quote';
import { expireOrderInTx } from './remittance-release';
import {
  lockCountryQueue,
  lockUser,
  RemittanceQueueNotConfiguredError,
  runRemittanceTx,
} from './remittance-tx';
import type { OrderCreate } from './remittance.schemas';

type Db = Prisma.TransactionClient;

/** Tickets one account may open in an hour (design section 3.3 step 2). */
export const ORDER_ATTEMPTS_PER_HOUR = 5;
const HOUR_SECONDS = 3600;
const DAY_MS = 86_400_000;
/** The currency whose amounts carry a code of their own, so the bank line names the order. */
const UNIQUE_CODE_CURRENCY = 'IDR';
const UNIQUE_CODE_MAX = 999;

/** Providers whose running plan a remittance pass stacks onto; any other prepaid plan refuses. */
const STACKABLE_PREPAID: readonly string[] = [
  'REMITTANCE_AGENT',
  'RESELLER_CODE',
];

const unavailable = (
  code: string,
  error: string = REMITTANCE_UNAVAILABLE_MESSAGE
) => new ServiceUnavailableException({ error, message: error, code });

const refuse = (code: string, error: string) =>
  new ConflictException({ error, message: error, code });

const forbid = (code: string, error: string) =>
  new ForbiddenException({ error, message: error, code });

type Country = Prisma.RemittanceCountryConfigGetPayload<object>;

interface Terms {
  priceUsd: Prisma.Decimal;
  durationDays: number;
  feePct: Prisma.Decimal;
  debit: Prisma.Decimal;
  /** The amount before a unique code. */
  baseLocal: Prisma.Decimal;
  maxLocal: Prisma.Decimal;
  uniqueCode: boolean;
  fxRate: number;
  fxAsOf: string;
}

@Injectable()
export class RemittanceOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: RemittanceConfigService,
    private readonly redis: RedisService,
    private readonly fx: RemittanceFxService
  ) {}

  async create(
    userId: string,
    input: OrderCreate,
    now: Date = new Date()
  ): Promise<OwnerOrderView> {
    const country = await this.sellableCountry(input.countryCode);
    await this.assertMayBuy(this.prisma, userId, now);

    const held = await this.heldOrderOf(this.prisma, userId);
    if (held) {
      if (
        held.status === 'WAITING_PAYMENT' &&
        held.paymentExpiresAt.getTime() <= now.getTime()
      ) {
        // Its time is up and the cron has not reached it yet.
        await runRemittanceTx(this.prisma, (tx) =>
          expireOrderInTx(tx, held, { cause: 'PAYMENT_TTL', now })
        );
      } else {
        this.assertSameOpenOrder(held, country.countryCode, now);
        return this.getForOwner(userId, held.reference, now);
      }
    }

    await this.countAttempt(userId);
    const terms = await this.termsFor(country);

    const reference = await this.runReservation((tx) =>
      this.reserve(tx, userId, country, input, terms, now)
    );
    return this.getForOwner(userId, reference, now);
  }

  /** The owner's order. Anyone else's and an unknown one are the same 404. */
  async getForOwner(
    userId: string,
    reference: string,
    now: Date = new Date()
  ): Promise<OwnerOrderView> {
    const order = await this.prisma.remittanceOrder.findFirst({
      where: { reference, userId },
      include: {
        assignedRailAccount: true,
        assignedAgent: { select: { userId: true, status: true } },
        country: { select: { newPayeeAffinityDays: true } },
      },
    });
    if (!order) {
      throw new NotFoundException({
        error: 'Order not found',
        code: 'REMITTANCE_ORDER_NOT_FOUND',
      });
    }

    const open =
      order.status === 'WAITING_PAYMENT' &&
      order.paymentExpiresAt.getTime() > now.getTime();
    const account = open
      ? await this.payableAccount(
          order.assignedRailAccount,
          order.assignedAgent
        )
      : null;
    const newPayee =
      order.country.newPayeeAffinityDays > 0 &&
      (await this.prisma.remittanceOrder.count({
        where: {
          userId,
          assignedAgentId: order.assignedAgentId,
          status: 'CONFIRMED',
          id: { not: order.id },
        },
      })) === 0;

    return ownerOrderView(order, { now, newPayee, account });
  }

  // ─── Checks ──────────────────────────────────────────────────────────────────

  private async sellableCountry(countryCode: string): Promise<Country> {
    if (!(await this.config.isProgramEnabled())) {
      throw unavailable('REMITTANCE_UNAVAILABLE');
    }
    const country = await this.prisma.remittanceCountryConfig.findUnique({
      where: { countryCode },
    });
    if (!country?.enabled) throw unavailable('REMITTANCE_UNAVAILABLE');
    if (
      countryCode === 'TH' &&
      (country.thailandRoutingMode === null ||
        country.thailandRoutingMode === 'DIRECT_ONLY')
    ) {
      throw refuse(
        'REMITTANCE_COUNTRY_DIRECT_ONLY',
        'Pay by direct bank transfer in this country'
      );
    }
    return country;
  }

  /** The account, the remittance bar and the plans a second payment would waste. */
  private async assertMayBuy(db: Db, userId: string, now: Date): Promise<void> {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { accountStatus: true, isActive: true, deletedAt: true },
    });
    if (
      !user ||
      user.accountStatus !== 'ACTIVE' ||
      user.isActive !== true ||
      user.deletedAt !== null
    ) {
      throw forbid('ACCOUNT_INACTIVE', 'This account is not active');
    }

    // A refunded force-deduct on appeal means the customer's proof was not real.
    const barred = await db.remittanceDisputeAppeal.findFirst({
      where: {
        kind: 'POST_FORCE_DEDUCT_APPEAL',
        status: 'APPROVED',
        order: { userId },
      },
      select: { id: true },
    });
    if (barred) {
      throw forbid(
        'REMITTANCE_BLOCKED',
        'Local payment is not available for this account'
      );
    }

    const subscription = await db.subscription.findUnique({
      where: { userId },
      select: {
        status: true,
        stripeSubscriptionId: true,
        dLocalPaymentId: true,
        billingProvider: true,
        expiresAt: true,
      },
    });
    const kind = heldPlanKindOf(subscription, now.getTime());
    if (kind === 'CARD') {
      throw refuse(
        'LIVE_CARD_SUBSCRIPTION',
        'You already pay for PRO with a card'
      );
    }
    if (kind === 'PARTNER_COMP') {
      throw refuse('PARTNER_PLAN_ACTIVE', 'A partner plan is already running');
    }
    if (
      kind === 'PREPAID' &&
      !STACKABLE_PREPAID.includes(subscription?.billingProvider ?? '')
    ) {
      throw refuse(
        'OTHER_PREPAID_PLAN_ACTIVE',
        'Another prepaid plan is already running'
      );
    }
  }

  private heldOrderOf(db: Db, userId: string) {
    return db.remittanceOrder.findFirst({
      where: { userId, reserveState: 'HELD' },
      select: {
        id: true,
        userId: true,
        reference: true,
        countryCode: true,
        status: true,
        paymentExpiresAt: true,
      },
    });
  }

  /** Asking again for the open order of the same country answers it; anything else waits. */
  private assertSameOpenOrder(
    held: { status: string; countryCode: string; paymentExpiresAt: Date },
    countryCode: string,
    now: Date
  ): void {
    if (
      held.status !== 'WAITING_PAYMENT' ||
      held.countryCode !== countryCode ||
      held.paymentExpiresAt.getTime() <= now.getTime()
    ) {
      throw refuse(
        'ORDER_IN_REVIEW',
        'You already have a payment order that is not finished'
      );
    }
  }

  /** Fails closed: without the counter no ticket is opened. */
  private async countAttempt(userId: string): Promise<void> {
    const key = `${MONEY_KEY_PREFIX}remittance:order-attempts:${userId}`;
    let count: number;
    try {
      const client = this.redis.getClient();
      count = await client.incr(key);
      // Also repairs a counter left without an expiry by a failed earlier call.
      if (count === 1 || (await client.ttl(key)) < 0) {
        await client.expire(key, HOUR_SECONDS);
      }
    } catch (error) {
      logger.error('[Remittance] order rate limit unavailable', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw unavailable('RATE_LIMIT_UNAVAILABLE');
    }
    if (count > ORDER_ATTEMPTS_PER_HOUR) {
      throw new HttpException(
        {
          error: 'Too many payment orders. Please try again later.',
          code: 'REMITTANCE_ORDER_RATE_LIMITED',
        },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }
  }

  // ─── Pricing ─────────────────────────────────────────────────────────────────

  /** Price, length and fee from SystemConfig (or the country's fee), then the live quote. */
  private async termsFor(country: Country): Promise<Terms> {
    const settings = await this.config.getSettings().catch((error) => {
      logger.error('[Remittance] settings read failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
      throw new RemittancePricingUnsetException([]);
    });
    const priceValue = settings.monthlyRetailPriceUsd.value;
    const durationDays = settings.planDurationDays.value;
    const feeValue =
      country.agentFeePctOverride?.toString() ?? settings.feePct.value;
    if (priceValue === null || durationDays === null || feeValue === null) {
      const unset = [
        ['monthlyRetailPriceUsd', priceValue],
        ['planDurationDays', durationDays],
        ['feePct', feeValue],
      ]
        .filter(([, value]) => value === null)
        .map(
          ([name]) =>
            REMITTANCE_SETTING_DEFINITIONS[
              name as 'monthlyRetailPriceUsd' | 'planDurationDays' | 'feePct'
            ].key
        );
      logger.error('[Remittance] pricing is unset', { unset });
      throw new RemittancePricingUnsetException(unset);
    }

    const priceUsd = new Prisma.Decimal(priceValue);
    const feePct = new Prisma.Decimal(feeValue);
    // What the agent owes the platform for this sale, to six decimals.
    const debit = priceUsd
      .times(new Prisma.Decimal(100).minus(feePct))
      .dividedBy(100)
      .toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
    // The country's buffer against the rate moving before the money arrives.
    const chargedUsd = priceUsd
      .times(new Prisma.Decimal(100).plus(country.fxBufferPct))
      .dividedBy(100);

    const quote = await this.quote(chargedUsd, country.currencyCode);
    const uniqueCode = country.currencyCode === UNIQUE_CODE_CURRENCY;
    const baseLocal = new Prisma.Decimal(quote.localAmount);
    return {
      priceUsd,
      durationDays,
      feePct,
      debit,
      baseLocal,
      maxLocal: uniqueCode ? baseLocal.plus(UNIQUE_CODE_MAX) : baseLocal,
      uniqueCode,
      fxRate: quote.fxRate,
      fxAsOf: quote.fxAsOf,
    };
  }

  private async quote(usd: Prisma.Decimal, currency: string) {
    try {
      const quote = quoteLocalAmount(
        usd.toNumber(),
        currency,
        await this.fx.table()
      );
      if (quote.ok) return quote;
    } catch (error) {
      logger.error('[Remittance] quote failed', {
        currency,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
    throw unavailable('REMITTANCE_FX_UNAVAILABLE');
  }

  // ─── The reservation ─────────────────────────────────────────────────────────

  private async runReservation(
    work: (tx: Db) => Promise<string>
  ): Promise<string> {
    try {
      return await runRemittanceTx(this.prisma, work, {
        restartOnUnique: true,
      });
    } catch (error) {
      if (error instanceof RemittanceQueueNotConfiguredError) {
        logger.error('[Remittance] country has no assignment queue', {
          countryCode: error.countryCode,
        });
        throw unavailable('QUEUE_NOT_CONFIGURED');
      }
      throw error;
    }
  }

  /** Runs under the canonical locks; answers the reference of the order the customer now holds. */
  private async reserve(
    tx: Db,
    userId: string,
    country: Country,
    input: OrderCreate,
    terms: Terms,
    now: Date
  ): Promise<string> {
    const { countryCode } = country;
    if (!(await lockUser(tx, userId))) {
      throw forbid('ACCOUNT_INACTIVE', 'This account is not active');
    }
    // Again, now that nothing of this customer can move: a card checkout may have finished.
    await this.assertMayBuy(tx, userId, now);
    const held = await this.heldOrderOf(tx, userId);
    if (held) {
      this.assertSameOpenOrder(held, countryCode, now);
      return held.reference;
    }

    await lockCountryQueue(tx, countryCode);
    const assignment = await assignAgent(tx, {
      countryCode,
      customerId: userId,
      debit: terms.debit,
      cap: new Prisma.Decimal(country.maxDeficitCapUsd),
      maxLocalAmount: terms.maxLocal,
      newPayeeAffinityDays: country.newPayeeAffinityDays,
      now,
    });
    if (!assignment) {
      logger.warn('[Remittance] no eligible agent', { countryCode });
      throw unavailable('REMITTANCE_NO_AGENT_AVAILABLE');
    }
    const { agentId, railAccountId, plan } = assignment;

    const account = await tx.remittanceAgentRailAccount.findUnique({
      where: { id: railAccountId },
      select: { accountIdentifierEncrypted: true },
    });
    // A key that cannot open the account rolls the reservation back: the customer could not pay.
    decryptRemittanceDetails(account!.accountIdentifierEncrypted);

    const uniqueCodeOffset = terms.uniqueCode
      ? await this.freeCode(tx, railAccountId, terms.baseLocal, now)
      : null;
    const localAmount =
      uniqueCodeOffset === null
        ? terms.baseLocal
        : terms.baseLocal.plus(uniqueCodeOffset);
    const reference = newReference(
      `RMT-${countryCode}-${now.toISOString().slice(0, 10).replace(/-/g, '')}`
    );

    const order = await tx.remittanceOrder.create({
      data: {
        reference,
        userId,
        countryCode,
        entrySource: input.entrySource,
        planType: 'MONTHLY',
        subscriptionDurationDays: terms.durationDays,
        retailPriceUsd: terms.priceUsd,
        remittanceFeePctSnapshot: terms.feePct,
        agentSettlementDebitUsdt: terms.debit,
        localCurrency: country.currencyCode,
        localAmountQuoted: localAmount,
        uniqueCodeOffset,
        fxRate: new Prisma.Decimal(terms.fxRate).toDecimalPlaces(8),
        fxAsOf: new Date(terms.fxAsOf),
        fxBufferPctSnapshot: country.fxBufferPct,
        assignedAgentId: agentId,
        assignedRailAccountId: railAccountId,
        queueShareSnapshotJson:
          plan.snapshot as unknown as Prisma.InputJsonObject,
        status: 'WAITING_PAYMENT',
        reserveState: 'HELD',
        paymentExpiresAt: new Date(
          now.getTime() + country.paymentTtlMinutes * 60_000
        ),
        idempotencyKey: randomUUID(),
      },
      select: { id: true },
    });

    await postLedger(tx, {
      agentId,
      entryType: 'ORDER_RESERVE',
      entityId: order.id,
      orderId: order.id,
      actorType: 'SYSTEM',
      lines: [
        { bucket: 'FLOAT', delta: terms.debit.negated() },
        { bucket: 'PENDING', delta: terms.debit },
      ],
    });

    for (const change of plan.changes) {
      await tx.remittanceAgent.update({
        where: { id: change.agentId },
        data: {
          fairnessDeficitUsd: change.newDeficit,
          ...(change.agentId === agentId ? { lastAssignedAt: now } : {}),
        },
      });
    }
    await tx.remittanceCountryQueue.update({
      where: { countryCode },
      data: {
        totalAssignedCount: { increment: 1 },
        lastAssignedAgentId: agentId,
      },
    });
    await tx.remittanceAgentRailAccount.update({
      where: { id: railAccountId },
      data: { lastUsedAt: now },
    });
    return reference;
  }

  /**
   * The smallest code that makes an amount no open order of the account asks for, nor one that
   * ended within the last day (its customer may still send it).
   */
  private async freeCode(
    tx: Db,
    railAccountId: string,
    baseLocal: Prisma.Decimal,
    now: Date
  ): Promise<number> {
    const taken = await tx.remittanceOrder.findMany({
      where: {
        assignedRailAccountId: railAccountId,
        OR: [
          { reserveState: 'HELD' },
          {
            status: 'EXPIRED',
            paymentExpiresAt: { gt: new Date(now.getTime() - DAY_MS) },
          },
        ],
      },
      select: { localAmountQuoted: true },
    });
    const amounts = new Set(
      taken.map((row) => new Prisma.Decimal(row.localAmountQuoted).toString())
    );
    for (let offset = 1; offset <= UNIQUE_CODE_MAX; offset += 1) {
      if (!amounts.has(baseLocal.plus(offset).toString())) return offset;
    }
    throw unavailable('REMITTANCE_NO_AGENT_AVAILABLE');
  }

  // ─── The owner's view ────────────────────────────────────────────────────────

  private async payableAccount(
    account: {
      status: string;
      railCode: string;
      bankOrWalletName: string;
      holderNameLegal: string;
      accountIdentifierEncrypted: string;
      extraMetaEncrypted: string | null;
    },
    agent: { userId: string; status: string }
  ): Promise<PaymentAccountView | null> {
    if (account.status !== 'ACTIVE' || agent.status !== 'ACTIVE') return null;
    const user = await this.prisma.user.findUnique({
      where: { id: agent.userId },
      select: { accountStatus: true, isActive: true, deletedAt: true },
    });
    if (
      !user ||
      user.accountStatus !== 'ACTIVE' ||
      user.isActive !== true ||
      user.deletedAt !== null
    ) {
      return null;
    }
    return {
      railCode: account.railCode,
      bankOrWalletName: account.bankOrWalletName,
      holderName: account.holderNameLegal,
      accountIdentifier: String(
        decryptRemittanceDetails(account.accountIdentifierEncrypted)
      ),
      details: account.extraMetaEncrypted
        ? decryptRemittanceDetails(account.extraMetaEncrypted)
        : null,
    };
  }
}
