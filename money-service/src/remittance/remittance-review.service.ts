/**
 * Deciding an order that has a payment proof (Milestone 4c, design rev 5.3, sections 3.3 steps 7-8
 * and 3.4): the assigned agent's four answers and an administrator's two.
 *
 *     agent  confirm           UNDER_REVIEW | PENDING_CLEARING -> CONFIRMED (HELD -> SETTLED)
 *     agent  pending-clearing  UNDER_REVIEW -> PENDING_CLEARING (stays HELD)
 *     agent  reject            UNDER_REVIEW | PENDING_CLEARING -> DISPUTED (stays HELD)
 *     agent  amount-mismatch   UNDER_REVIEW | PENDING_CLEARING -> DISPUTED (stays HELD)
 *     admin  confirm           any open, still HELD status -> CONFIRMED
 *     admin  reject            DISPUTED | URGENT_DISPUTE -> REJECTED (HELD -> RELEASED)
 *
 * An agent can never release their own float. A HIGH-risk proof blocks the agent's confirm; only an
 * administrator decides it. A late proof (the float already released) can only be rejected here:
 * taking the money again needs the force-deduct flow (Milestone 5).
 *
 * Every decision is one transaction under the canonical locks (User, country queue, order, wallet,
 * agent, subscription) and reads the order again under them, so a double click, a second
 * administrator or the expiry job decides it exactly once.
 *
 * @module remittance/remittance-review.service
 */

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';

import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import { heldPlanKindOf } from '../stripe/held-plan';

import { activatePassInTx } from './remittance-activation';
import {
  assertAgentAccountActive,
  assertNotOwnAccount,
  conflict,
  notFound,
  writeAudit,
  type Tx,
} from './remittance-common';
import { lockWallet, postLedger } from './remittance-ledger';
import { parseQueueShareSnapshot, reversedDeficit } from './remittance-release';
import type {
  AdminDecision,
  AgentAmountMismatch,
  AgentPendingClearing,
  AgentReject,
} from './remittance.schemas';
import {
  lockAgents,
  lockCountryQueue,
  lockOrder,
  lockSubscription,
  lockUser,
  runRemittanceTx,
} from './remittance-tx';

const AGENT_CONFIRMABLE = ['UNDER_REVIEW', 'PENDING_CLEARING'];
const ADMIN_CONFIRMABLE = [
  'UNDER_REVIEW',
  'PENDING_CLEARING',
  'DISPUTED',
  'URGENT_DISPUTE',
];
const ADMIN_REJECTABLE = ['DISPUTED', 'URGENT_DISPUTE'];
const OPEN_DISPUTE_STATUSES = [
  'OPEN',
  'UNDER_INVESTIGATION',
  'FROZEN_INCONCLUSIVE',
];
const HOUR_MS = 60 * 60 * 1000;

export interface AgentIdentity {
  /** `RemittanceAgent.id`, from RemittanceAgentGuard only. */
  id: string;
  userId: string;
}

export type DecisionResult = {
  reference: string;
  status: string;
  /** Confirming found a card or partner plan on the account: nothing was settled. */
  diverted?: boolean;
  expiresAt?: string;
};

interface OrderKey {
  id: string;
  userId: string;
  countryCode: string;
}

type Confirmer =
  | { type: 'AGENT'; agentId: string; userId: string }
  | { type: 'ADMIN'; userId: string; reason: string };

const ORDER_INCLUDE = {
  assignedAgent: { select: { userId: true, status: true } },
  assignedRailAccount: { select: { railCode: true } },
  proofs: { orderBy: { createdAt: 'asc' } },
} satisfies Prisma.RemittanceOrderInclude;

type LockedOrder = Prisma.RemittanceOrderGetPayload<{
  include: typeof ORDER_INCLUDE;
}>;

const statusConflict = (status: string) =>
  conflict(
    'REMITTANCE_ORDER_STATUS_CONFLICT',
    `This order cannot be decided this way (${status})`
  );

@Injectable()
export class RemittanceReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService
  ) {}

  // ─── The assigned agent ──────────────────────────────────────────────────────

  async confirm(
    agent: AgentIdentity,
    reference: string,
    now: Date = new Date()
  ): Promise<DecisionResult> {
    const key = await this.keyOf({ reference, assignedAgentId: agent.id });
    return runRemittanceTx(this.prisma, (tx) =>
      this.confirmInTx(
        tx,
        key,
        { type: 'AGENT', agentId: agent.id, userId: agent.userId },
        now
      )
    );
  }

  /** A slow bank rail: the float stays held and the confirmation clock stops. */
  async pendingClearing(
    agent: AgentIdentity,
    reference: string,
    input: AgentPendingClearing,
    now: Date = new Date()
  ): Promise<DecisionResult> {
    const key = await this.keyOf({ reference, assignedAgentId: agent.id });
    return runRemittanceTx(this.prisma, async (tx) => {
      const order = await this.locked(tx, key, agent.id);
      if (order.status !== 'UNDER_REVIEW') throw statusConflict(order.status);
      const until = new Date(now.getTime() + input.hours * HOUR_MS);
      await tx.remittanceOrder.update({
        where: { id: order.id },
        data: {
          status: 'PENDING_CLEARING',
          pendingClearingUntil: until,
          slaPausedAt: now,
        },
      });
      await writeAudit(tx, {
        actorRole: 'AGENT',
        actorId: agent.userId,
        action: 'ORDER_PENDING_CLEARING',
        entityType: 'RemittanceOrder',
        entityId: order.id,
        before: { status: order.status },
        after: { status: 'PENDING_CLEARING', until: until.toISOString() },
      });
      return { reference: order.reference, status: 'PENDING_CLEARING' };
    });
  }

  async reject(
    agent: AgentIdentity,
    reference: string,
    input: AgentReject
  ): Promise<DecisionResult> {
    return this.disputeByAgent(agent, reference, {
      kind: 'PAYMENT_DISPUTE',
      reasonCode: input.reasonCode,
      notes: input.notes,
    });
  }

  async amountMismatch(
    agent: AgentIdentity,
    reference: string,
    input: AgentAmountMismatch
  ): Promise<DecisionResult> {
    return this.disputeByAgent(agent, reference, {
      kind: 'AMOUNT_MISMATCH',
      reasonCode: 'AMOUNT_MISMATCH',
      notes: input.notes,
      actualReceivedLocal: new Prisma.Decimal(input.actualReceivedLocal),
    });
  }

  // ─── Administrators ──────────────────────────────────────────────────────────

  async adminConfirm(
    adminId: string,
    reference: string,
    input: AdminDecision,
    now: Date = new Date()
  ): Promise<DecisionResult> {
    const key = await this.keyOf({ reference });
    return runRemittanceTx(this.prisma, (tx) =>
      this.confirmInTx(
        tx,
        key,
        { type: 'ADMIN', userId: adminId, reason: input.reason },
        now
      )
    );
  }

  /**
   * The payment did not happen. A held float goes back to the agent and the queue charge of this
   * order is reversed; a late proof's float was already released when the order expired.
   */
  async adminReject(
    adminId: string,
    reference: string,
    input: AdminDecision,
    now: Date = new Date()
  ): Promise<DecisionResult> {
    const key = await this.keyOf({ reference });
    return runRemittanceTx(this.prisma, async (tx) => {
      const order = await this.locked(tx, key);
      assertNotOwnAccount(adminId, order.assignedAgent.userId);
      assertNotOwnAccount(adminId, order.userId);
      if (!ADMIN_REJECTABLE.includes(order.status)) {
        throw statusConflict(order.status);
      }
      const held = order.reserveState === 'HELD';
      const snapshot = held
        ? parseQueueShareSnapshot(order.queueShareSnapshotJson)
        : null;
      const agentIds = snapshot
        ? [
            ...new Set([
              order.assignedAgentId,
              ...snapshot.deltas.map((delta) => delta.agentId),
            ]),
          ].sort()
        : [order.assignedAgentId];
      if (held) await lockWallet(tx, order.assignedAgentId);
      await lockAgents(tx, agentIds);

      await tx.remittanceOrder.update({
        where: { id: order.id },
        data: {
          status: 'REJECTED',
          ...(held ? { reserveState: 'RELEASED' } : {}),
        },
      });

      if (snapshot) {
        const debit = order.agentSettlementDebitUsdt;
        await postLedger(tx, {
          agentId: order.assignedAgentId,
          entryType: 'ORDER_RELEASE_TTL',
          entityId: order.id,
          orderId: order.id,
          actorType: 'ADMIN',
          actorId: adminId,
          reason: 'released: ADMIN_REJECT',
          lines: [
            { bucket: 'PENDING', delta: debit.negated() },
            { bucket: 'FLOAT', delta: debit },
          ],
        });
        await this.reverseQueueCharge(
          tx,
          order.countryCode,
          snapshot,
          agentIds
        );
      }

      // The agent's report that the money did not arrive stands.
      await this.closeDisputes(
        tx,
        order.id,
        'APPROVED',
        adminId,
        input.reason,
        now
      );
      if (input.fraud) {
        await this.fingerprint(tx, order, 'CONFIRMED_FAKE', now);
      }
      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: 'ORDER_REJECTED',
        entityType: 'RemittanceOrder',
        entityId: order.id,
        reason: input.reason,
        before: { status: order.status, reserveState: order.reserveState },
        after: {
          status: 'REJECTED',
          reserveState: 'RELEASED',
          fraud: input.fraud === true,
        },
      });
      return { reference: order.reference, status: 'REJECTED' };
    });
  }

  // ─── Shared ──────────────────────────────────────────────────────────────────

  /** Only the ids the locks need; everything else is read again under them. */
  private async keyOf(where: {
    reference: string;
    assignedAgentId?: string;
  }): Promise<OrderKey> {
    const order = await this.prisma.remittanceOrder.findFirst({
      where,
      select: { id: true, userId: true, countryCode: true },
    });
    // An order of another agent is not "forbidden": it does not exist for this one.
    if (!order) throw notFound('Order');
    return order;
  }

  /** User, country queue and order locked; the order as it is now. */
  private async locked(
    tx: Tx,
    key: OrderKey,
    agentId?: string
  ): Promise<LockedOrder> {
    await lockUser(tx, key.userId);
    await lockCountryQueue(tx, key.countryCode);
    if (!(await lockOrder(tx, key.id))) throw notFound('Order');
    const order = await tx.remittanceOrder.findUnique({
      where: { id: key.id },
      include: ORDER_INCLUDE,
    });
    if (!order || (agentId && order.assignedAgentId !== agentId)) {
      throw notFound('Order');
    }
    return order;
  }

  private async confirmInTx(
    tx: Tx,
    key: OrderKey,
    by: Confirmer,
    now: Date
  ): Promise<DecisionResult> {
    const order = await this.locked(
      tx,
      key,
      by.type === 'AGENT' ? by.agentId : undefined
    );
    if (order.reserveState === 'SETTLED') {
      throw conflict(
        'REMITTANCE_ALREADY_SETTLED',
        'This order has already been confirmed'
      );
    }
    const allowed = by.type === 'AGENT' ? AGENT_CONFIRMABLE : ADMIN_CONFIRMABLE;
    if (!allowed.includes(order.status) || order.reserveState !== 'HELD') {
      throw statusConflict(order.status);
    }
    if (by.type === 'ADMIN') {
      assertNotOwnAccount(by.userId, order.assignedAgent.userId);
      assertNotOwnAccount(by.userId, order.userId);
    } else if (order.proofs.some((proof) => proof.riskTier === 'HIGH')) {
      throw conflict(
        'REMITTANCE_HIGH_RISK',
        'An administrator has to review this payment'
      );
    }

    await lockWallet(tx, order.assignedAgentId);
    await lockAgents(tx, [order.assignedAgentId]);
    if (by.type === 'AGENT') {
      // Suspended or banned since the guard read them.
      await assertAgentAccountActive(tx, order.assignedAgent.userId);
      const agent = await tx.remittanceAgent.findUnique({
        where: { id: order.assignedAgentId },
        select: { status: true },
      });
      if (agent?.status !== 'ACTIVE') {
        throw conflict(
          'REMITTANCE_AGENT_STATUS_CONFLICT',
          'This agent account is not active'
        );
      }
    }
    await lockSubscription(tx, order.userId);

    // A card or partner plan that appeared while the ticket was open: never charge twice.
    const subscription = await tx.subscription.findUnique({
      where: { userId: order.userId },
      select: {
        status: true,
        stripeSubscriptionId: true,
        dLocalPaymentId: true,
        billingProvider: true,
        expiresAt: true,
      },
    });
    const held = heldPlanKindOf(subscription, now.getTime());
    if (held === 'CARD' || held === 'PARTNER_COMP') {
      return this.divert(tx, order, by, held);
    }

    await postLedger(tx, {
      agentId: order.assignedAgentId,
      entryType: 'ORDER_SETTLE_DEBIT',
      entityId: order.id,
      orderId: order.id,
      actorType: by.type,
      actorId: by.userId,
      lines: [
        { bucket: 'PENDING', delta: order.agentSettlementDebitUsdt.negated() },
      ],
    });
    const activation = await activatePassInTx(
      tx,
      {
        reference: order.reference,
        userId: order.userId,
        countryCode: order.countryCode,
        localCurrency: order.localCurrency,
        localAmountQuoted: order.localAmountQuoted,
        actualReceivedLocal: order.actualReceivedLocal,
        retailPriceUsd: order.retailPriceUsd,
        subscriptionDurationDays: order.subscriptionDurationDays,
        railCode: order.assignedRailAccount.railCode,
      },
      now
    );
    await tx.remittanceOrder.update({
      where: { id: order.id },
      data: {
        status: 'CONFIRMED',
        reserveState: 'SETTLED',
        confirmedByType: by.type === 'AGENT' ? 'AGENT' : 'ADMIN_CONFIRM',
        confirmedById: by.userId,
        confirmedAt: now,
        subscriptionPrevExpiresAt: activation.previousExpiresAt,
        subscriptionGrantedExpiresAt: activation.expiresAt,
      },
    });
    await this.fingerprint(tx, order, 'CONFIRMED_GENUINE', now);
    await tx.remittanceCountryQueue.update({
      where: { countryCode: order.countryCode },
      data: { totalConfirmedVolumeUsd: { increment: order.retailPriceUsd } },
    });
    await tx.remittanceAgent.update({
      where: { id: order.assignedAgentId },
      data: { completedVolumeUsd30d: { increment: order.retailPriceUsd } },
    });
    if (by.type === 'ADMIN') {
      // The money did arrive: an open report that it did not is answered.
      await this.closeDisputes(
        tx,
        order.id,
        'DENIED',
        by.userId,
        by.reason,
        now
      );
    }
    await writeAudit(tx, {
      actorRole: by.type,
      actorId: by.userId,
      action: 'ORDER_CONFIRMED',
      entityType: 'RemittanceOrder',
      entityId: order.id,
      reason: by.type === 'ADMIN' ? by.reason : undefined,
      before: { status: order.status },
      after: {
        status: 'CONFIRMED',
        expiresAt: activation.expiresAt.toISOString(),
      },
    });
    await this.outbox.recordInTransaction(tx, {
      aggregateType: 'User',
      aggregateId: order.userId,
      eventType: 'REMITTANCE_ORDER_CONFIRMED',
      // The customer's e-mail: the retail price only, never the fee or the settlement.
      payload: {
        reference: order.reference,
        priceUsd: order.retailPriceUsd.toNumber(),
        durationDays: order.subscriptionDurationDays,
        expiresAt: activation.expiresAt.toISOString(),
      },
    });
    return {
      reference: order.reference,
      status: 'CONFIRMED',
      expiresAt: activation.expiresAt.toISOString(),
    };
  }

  private async divert(
    tx: Tx,
    order: LockedOrder,
    by: Confirmer,
    held: 'CARD' | 'PARTNER_COMP'
  ): Promise<DecisionResult> {
    // An administrator reads the refusal; the agent's click becomes a dispute for one.
    if (by.type === 'ADMIN') {
      throw conflict(
        'REMITTANCE_OTHER_PLAN_ACTIVE',
        'The customer now has another plan. Refund the payment and reject the order.',
        { plan: held }
      );
    }
    await tx.remittanceOrder.update({
      where: { id: order.id },
      data: { status: 'DISPUTED' },
    });
    await tx.remittanceDisputeAppeal.create({
      data: {
        orderId: order.id,
        agentId: order.assignedAgentId,
        raisedByRole: 'AGENT',
        kind: 'PAYMENT_DISPUTE',
        reasonCode: 'CUSTOMER_HAS_OTHER_PLAN',
        notes: `Found when confirming: the customer has a ${held} plan.`,
      },
    });
    await writeAudit(tx, {
      actorRole: 'AGENT',
      actorId: by.userId,
      action: 'ORDER_DIVERTED',
      entityType: 'RemittanceOrder',
      entityId: order.id,
      reason: 'CUSTOMER_HAS_OTHER_PLAN',
      before: { status: order.status },
      after: { status: 'DISPUTED', plan: held },
    });
    return { reference: order.reference, status: 'DISPUTED', diverted: true };
  }

  private async disputeByAgent(
    agent: AgentIdentity,
    reference: string,
    dispute: {
      kind: 'PAYMENT_DISPUTE' | 'AMOUNT_MISMATCH';
      reasonCode: string;
      notes?: string;
      actualReceivedLocal?: Prisma.Decimal;
    }
  ): Promise<DecisionResult> {
    const key = await this.keyOf({ reference, assignedAgentId: agent.id });
    return runRemittanceTx(this.prisma, async (tx) => {
      const order = await this.locked(tx, key, agent.id);
      if (!AGENT_CONFIRMABLE.includes(order.status)) {
        throw statusConflict(order.status);
      }
      if (dispute.actualReceivedLocal?.equals(order.localAmountQuoted)) {
        throw conflict(
          'REMITTANCE_AMOUNT_MATCHES',
          'That is the amount asked for. Confirm the payment instead.'
        );
      }
      await tx.remittanceOrder.update({
        where: { id: order.id },
        data: {
          status: 'DISPUTED',
          actualReceivedLocal: dispute.actualReceivedLocal,
        },
      });
      await tx.remittanceDisputeAppeal.create({
        data: {
          orderId: order.id,
          agentId: agent.id,
          raisedByRole: 'AGENT',
          kind: dispute.kind,
          reasonCode: dispute.reasonCode,
          notes: dispute.notes,
        },
      });
      await writeAudit(tx, {
        actorRole: 'AGENT',
        actorId: agent.userId,
        action:
          dispute.kind === 'AMOUNT_MISMATCH'
            ? 'ORDER_AMOUNT_MISMATCH'
            : 'ORDER_DISPUTED',
        entityType: 'RemittanceOrder',
        entityId: order.id,
        reason: dispute.reasonCode,
        before: { status: order.status },
        after: {
          status: 'DISPUTED',
          actualReceivedLocal: dispute.actualReceivedLocal?.toString() ?? null,
        },
      });
      return { reference: order.reference, status: 'DISPUTED' };
    });
  }

  /** The queue change this order applied, taken back exactly (design section 4.2). */
  private async reverseQueueCharge(
    tx: Tx,
    countryCode: string,
    snapshot: ReturnType<typeof parseQueueShareSnapshot>,
    agentIds: string[]
  ): Promise<void> {
    const country = await tx.remittanceCountryConfig.findUnique({
      where: { countryCode },
      select: { maxDeficitCapUsd: true },
    });
    if (!country) throw new Error('the country of this order is gone');
    const cap = new Prisma.Decimal(country.maxDeficitCapUsd);
    const agents = await tx.remittanceAgent.findMany({
      where: { id: { in: agentIds } },
      select: { id: true, fairnessDeficitUsd: true },
    });
    const deficitOf = new Map(
      agents.map((agent) => [
        agent.id,
        new Prisma.Decimal(agent.fairnessDeficitUsd),
      ])
    );
    for (const delta of snapshot.deltas) {
      const deficit = deficitOf.get(delta.agentId);
      if (!deficit) continue;
      await tx.remittanceAgent.update({
        where: { id: delta.agentId },
        data: {
          fairnessDeficitUsd: reversedDeficit(
            deficit,
            new Prisma.Decimal(delta.appliedDeltaUsd),
            cap
          ),
        },
      });
    }
  }

  private async closeDisputes(
    tx: Tx,
    orderId: string,
    status: 'APPROVED' | 'DENIED',
    adminId: string,
    summary: string,
    now: Date
  ): Promise<void> {
    await tx.remittanceDisputeAppeal.updateMany({
      where: {
        orderId,
        kind: { in: ['PAYMENT_DISPUTE', 'AMOUNT_MISMATCH'] },
        status: { in: OPEN_DISPUTE_STATUSES },
      },
      data: {
        status,
        resolutionSummary: summary,
        resolvedByAdminId: adminId,
        resolvedAt: now,
      },
    });
  }

  /** What is kept of a proof after its file is gone: hashes and flags, no personal data. */
  private async fingerprint(
    tx: Tx,
    order: LockedOrder,
    verdictLabel: 'CONFIRMED_GENUINE' | 'CONFIRMED_FAKE',
    now: Date
  ): Promise<void> {
    for (const proof of order.proofs) {
      const data = {
        orderId: order.id,
        countryCode: proof.countryCode,
        bankAppCode: proof.railCode,
        sha256Hash: proof.sha256Hash,
        phash: proof.phash,
        dhash: proof.dhash,
        refIdHash: createHash('sha256')
          .update(proof.referenceIdNormalized)
          .digest('hex'),
        forensicFlagsJson:
          (proof.forensicFlagsJson as Prisma.InputJsonValue | null) ??
          Prisma.JsonNull,
        verdictLabel,
        verifiedAt: now,
      };
      await tx.remittanceSlipFingerprint.upsert({
        where: { proofId: proof.id },
        create: { proofId: proof.id, ...data },
        update: data,
      });
    }
  }
}
