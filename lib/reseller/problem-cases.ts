/**
 * A buyer's problem with a reseller code (steps 4.5 and 6.5): the code is still locked, does not
 * exist, was cancelled, or was used by someone else. One open case per buyer and reseller. Its
 * appeal date is set once, when it opens, so a reseller cannot push it back by handing out another
 * unpaid code.
 *
 * @module lib/reseller/problem-cases
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';

import { computeIctCutoffBatch } from './cutoff';

export type CaseKind = 'LOCKED' | 'NOT_FOUND' | 'CANCELLED' | 'USED_BY_ANOTHER';

export type CaseStatus =
  | 'OPEN'
  | 'APPEALED'
  | 'RESOLVED'
  | 'GRANTED'
  | 'REJECTED';

/** A case still waiting for something: a buyer has at most one per reseller. */
export const LIVE_CASE_STATUSES: CaseStatus[] = ['OPEN', 'APPEALED'];

const HOUR_MS = 3_600_000;

/**
 * The first activation round after the reseller's payment window: before it, the reseller has not
 * yet broken the contract.
 */
export function appealDateFor(
  openedAt: Date,
  remittanceSlaHours: number
): Date {
  return computeIctCutoffBatch(
    new Date(openedAt.getTime() + remittanceSlaHours * HOUR_MS)
  );
}

/**
 * Opens a case, or returns the buyer's live one for this reseller unchanged. A name no reseller
 * holds is kept apart by the code entered.
 */
export async function openCase(
  tx: Prisma.TransactionClient,
  input: {
    buyerUserId: string;
    resellerId: string | null;
    kind: CaseKind;
    codeId: string | null;
    codeLast4: string | null;
    handle: string | null;
    remittanceSlaHours: number;
    now: Date;
  }
): Promise<{ caseId: string }> {
  const { buyerUserId, resellerId, codeLast4, now } = input;

  // The buyer's row lock: two requests at once open one case.
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${buyerUserId} FOR UPDATE`;

  const live = await tx.resellerProblemCase.findFirst({
    where: {
      buyerUserId,
      resellerId,
      ...(resellerId === null && { codeLast4 }),
      status: { in: LIVE_CASE_STATUSES },
    },
    select: { id: true },
  });
  if (live) return { caseId: live.id };

  const created = await tx.resellerProblemCase.create({
    data: {
      buyerUserId,
      resellerId,
      kind: input.kind,
      codeId: input.codeId,
      codeLast4,
      handle: input.handle,
      openedAt: now,
      appealFrom: appealDateFor(now, input.remittanceSlaHours),
    },
    select: { id: true },
  });
  return { caseId: created.id };
}
