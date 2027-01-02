/**
 * Ending an unpaid order (design rev 5.3, sections 3.4 and 4.2): `WAITING_PAYMENT -> EXPIRED`,
 * `HELD -> RELEASED`, the reserve back to the float (`ORDER_RELEASE_TTL`) and the queue charge
 * reversed, all in one transaction under the canonical locks.
 *
 * Three things end one: the payment time ran out (cron), the customer's card checkout completed
 * (both Stripe webhook stacks), and a confirmed account deletion.
 *
 * The monolith uses a copy of the SHARED block below (lib/remittance/release.ts);
 * __tests__/lib/remittance/twins.test.ts fails on any difference.
 *
 * @module remittance/remittance-release
 */

import { Prisma } from '@prisma/client';

import {
  lockWallet,
  postLedger,
  type LedgerActorType,
} from './remittance-ledger';
import {
  lockAgents,
  lockCountryQueue,
  lockOrder,
  lockUser,
  runRemittanceTx,
  type RemittanceTransactionRunner,
} from './remittance-tx';

// SHARED-BEGIN (byte-identical in lib/remittance/release.ts and money-service/src/remittance)

type Tx = Prisma.TransactionClient;

/**
 * What one assignment changed in the queue, kept on the order: the change APPLIED to each agent
 * (after the cap), so that reversing it restores the queue exactly.
 */
export interface QueueShareSnapshot {
  capUsed: string;
  deltas: Array<{ agentId: string; appliedDeltaUsd: string }>;
}

/** A deficit never leaves [-cap, +cap]. */
export function clampDeficit(
  value: Prisma.Decimal,
  cap: Prisma.Decimal
): Prisma.Decimal {
  return Prisma.Decimal.max(cap.negated(), Prisma.Decimal.min(cap, value));
}

/** The deficit once an assignment's applied change is taken back. */
export function reversedDeficit(
  current: Prisma.Decimal,
  appliedDeltaUsd: Prisma.Decimal,
  cap: Prisma.Decimal
): Prisma.Decimal {
  return clampDeficit(current.minus(appliedDeltaUsd), cap);
}

/** @throws Error when the stored value is not a snapshot (nothing is guessed). */
export function parseQueueShareSnapshot(value: unknown): QueueShareSnapshot {
  const snapshot = value as Partial<QueueShareSnapshot> | null;
  const deltas = snapshot?.deltas;
  if (
    typeof snapshot?.capUsed !== 'string' ||
    !Array.isArray(deltas) ||
    deltas.some(
      (delta) =>
        typeof delta?.agentId !== 'string' ||
        typeof delta.appliedDeltaUsd !== 'string'
    )
  ) {
    throw new Error('the queue snapshot of this order cannot be read');
  }
  return snapshot as QueueShareSnapshot;
}

export type ReleaseCause = 'PAYMENT_TTL' | 'CARD_CHECKOUT' | 'ACCOUNT_DELETION';

const ACTOR_OF: Record<ReleaseCause, LedgerActorType> = {
  PAYMENT_TTL: 'CRON',
  CARD_CHECKOUT: 'SYSTEM',
  ACCOUNT_DELETION: 'SYSTEM',
};

export interface ReleasableOrder {
  id: string;
  userId: string;
  countryCode: string;
}

/**
 * Ends one unpaid order. `false` when there is nothing to do: it has moved on (a proof arrived,
 * it was already ended), or, for the payment time, it has not run out. Safe to call again.
 */
export async function expireOrderInTx(
  tx: Tx,
  order: ReleasableOrder,
  options: { cause: ReleaseCause; now: Date }
): Promise<boolean> {
  await lockUser(tx, order.userId);
  await lockCountryQueue(tx, order.countryCode);
  if (!(await lockOrder(tx, order.id))) return false;

  const current = await tx.remittanceOrder.findUnique({
    where: { id: order.id },
  });
  if (
    !current ||
    current.status !== 'WAITING_PAYMENT' ||
    current.reserveState !== 'HELD'
  ) {
    return false;
  }
  if (
    options.cause === 'PAYMENT_TTL' &&
    current.paymentExpiresAt.getTime() > options.now.getTime()
  ) {
    return false;
  }

  const snapshot = parseQueueShareSnapshot(current.queueShareSnapshotJson);
  const agentIds = [
    ...new Set([
      current.assignedAgentId,
      ...snapshot.deltas.map((delta) => delta.agentId),
    ]),
  ].sort();

  await lockWallet(tx, current.assignedAgentId);
  await lockAgents(tx, agentIds);

  await tx.remittanceOrder.update({
    where: { id: current.id },
    data: { status: 'EXPIRED', reserveState: 'RELEASED' },
  });

  const debit = new Prisma.Decimal(current.agentSettlementDebitUsdt);
  await postLedger(tx, {
    agentId: current.assignedAgentId,
    entryType: 'ORDER_RELEASE_TTL',
    entityId: current.id,
    orderId: current.id,
    actorType: ACTOR_OF[options.cause],
    reason: `released: ${options.cause}`,
    lines: [
      { bucket: 'PENDING', delta: debit.negated() },
      { bucket: 'FLOAT', delta: debit },
    ],
  });

  const country = await tx.remittanceCountryConfig.findUnique({
    where: { countryCode: current.countryCode },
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
  return true;
}

/**
 * Ends every unpaid order of one customer, each in a transaction of its own. Answers how many it
 * ended. Orders already in review are left for the people who decide about them.
 */
export async function releaseUnpaidRemittanceOrders(
  db: RemittanceTransactionRunner & Pick<Tx, 'remittanceOrder'>,
  userId: string,
  cause: ReleaseCause,
  now: Date = new Date()
): Promise<number> {
  const orders = await db.remittanceOrder.findMany({
    where: { userId, status: 'WAITING_PAYMENT' },
    select: { id: true, userId: true, countryCode: true },
  });
  let released = 0;
  for (const order of orders) {
    const ended = await runRemittanceTx(db, (tx) =>
      expireOrderInTx(tx, order, { cause, now })
    );
    if (ended) released += 1;
  }
  return released;
}

// SHARED-END
