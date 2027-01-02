/**
 * Bounded, volume-weighted Deficit Round-Robin (design rev 5.3, section 4.2). Pure: no database.
 *
 * Every eligible agent is credited their weighted share of the order's settlement debit `D`, and the
 * winner is charged `D`. Deficits stay inside [-cap, +cap] and what was APPLIED after that limit is
 * recorded, so an expired or rejected order can be taken back exactly (see remittance-release).
 *
 * @module remittance/remittance-drr
 */

import { Prisma } from '@prisma/client';

import { clampDeficit, type QueueShareSnapshot } from './remittance-release';

export interface DrrCandidate {
  agentId: string;
  /** Above zero. */
  weight: Prisma.Decimal;
  deficit: Prisma.Decimal;
  lastAssignedAt: Date | null;
}

export interface DrrPlan {
  winnerId: string;
  /** What changes on each eligible agent, after the cap. */
  changes: Array<{
    agentId: string;
    appliedDelta: Prisma.Decimal;
    newDeficit: Prisma.Decimal;
  }>;
  snapshot: QueueShareSnapshot;
}

/** Queue amounts are kept to the cent (`fairnessDeficitUsd` is `Decimal(14,2)`). */
const cents = (value: Prisma.Decimal): Prisma.Decimal =>
  value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** Highest deficit first, then the longest waiting (never assigned first), then the id. */
export function compareForTurn(a: DrrCandidate, b: DrrCandidate): number {
  const byDeficit = b.deficit.comparedTo(a.deficit);
  if (byDeficit !== 0) return byDeficit;
  const waitedA = a.lastAssignedAt?.getTime() ?? -Infinity;
  const waitedB = b.lastAssignedAt?.getTime() ?? -Infinity;
  if (waitedA !== waitedB) return waitedA < waitedB ? -1 : 1;
  return a.agentId < b.agentId ? -1 : a.agentId > b.agentId ? 1 : 0;
}

/**
 * Who takes this order, and what it does to the queue.
 *
 * `preferredAgentId` is the soft affinity for a customer's existing payee: it wins when it is
 * eligible and has not fallen below -cap.
 */
export function planAssignment(
  eligible: readonly DrrCandidate[],
  debit: Prisma.Decimal,
  cap: Prisma.Decimal,
  preferredAgentId?: string | null
): DrrPlan {
  if (eligible.length === 0) {
    throw new Error('planAssignment: nobody is eligible');
  }
  const preferred = eligible.find(
    (candidate) =>
      candidate.agentId === preferredAgentId &&
      candidate.deficit.greaterThanOrEqualTo(cap.negated())
  );
  const winner = preferred ?? [...eligible].sort(compareForTurn)[0]!;
  const totalWeight = eligible.reduce(
    (sum, candidate) => sum.plus(candidate.weight),
    new Prisma.Decimal(0)
  );
  const charge = cents(debit);

  const changes = eligible.map((candidate) => {
    const share = cents(debit.times(candidate.weight).dividedBy(totalWeight));
    const raw =
      candidate.agentId === winner.agentId ? share.minus(charge) : share;
    const newDeficit = clampDeficit(candidate.deficit.plus(raw), cap);
    return {
      agentId: candidate.agentId,
      appliedDelta: newDeficit.minus(candidate.deficit),
      newDeficit,
    };
  });

  return {
    winnerId: winner.agentId,
    changes,
    snapshot: {
      capUsed: cap.toString(),
      deltas: changes.map((change) => ({
        agentId: change.agentId,
        appliedDeltaUsd: change.appliedDelta.toString(),
      })),
    },
  };
}

/** An agent back from being away gets no turn saved up while gone. */
export function rebaseOnReturn(deficit: Prisma.Decimal): Prisma.Decimal {
  return Prisma.Decimal.min(deficit, new Prisma.Decimal(0));
}
