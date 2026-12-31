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

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import { computeIctCutoffBatch } from './cutoff';
import type { SellerCard } from './directory';
import { sellerCardForCode } from './seller-card';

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
/** How long a decided or closed case keeps being shown to the buyer. */
const CLOSED_SHOWN_MS = 30 * 24 * HOUR_MS;
const CASE_LIST_LIMIT = 20;
export const APPEAL_MESSAGE_MIN = 10;
export const APPEAL_MESSAGE_MAX = 1000;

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

/** What a buyer is told about their case: no price, no debt, no reseller id. */
export interface ProblemCaseDto {
  id: string;
  kind: CaseKind;
  status: CaseStatus;
  codeLast4: string | null;
  appealFrom: string;
  canAppeal: boolean;
  hasSlip: boolean;
  /** The DavinTrade code, once an appeal was accepted. */
  replacementCode: string | null;
  replacementRedeemed: boolean;
  decisionReason: string | null;
  seller: SellerCard | null;
}

/** The buyer's cases: live ones, unused DavinTrade codes, and closed ones from the last 30 days. */
export async function listCasesForUser(
  userId: string,
  now: Date = new Date()
): Promise<ProblemCaseDto[]> {
  const since = new Date(now.getTime() - CLOSED_SHOWN_MS);
  const rows = await prisma.resellerProblemCase.findMany({
    where: {
      buyerUserId: userId,
      OR: [
        { status: { in: LIVE_CASE_STATUSES } },
        { status: 'GRANTED', replacementRedeemedAt: null },
        { status: 'GRANTED', replacementRedeemedAt: { gte: since } },
        { status: 'REJECTED', decidedAt: { gte: since } },
        { status: 'RESOLVED', resolvedAt: { gte: since } },
      ],
    },
    orderBy: { openedAt: 'desc' },
    take: CASE_LIST_LIMIT,
  });

  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      kind: row.kind as CaseKind,
      status: row.status as CaseStatus,
      codeLast4: row.codeLast4,
      appealFrom: row.appealFrom.toISOString(),
      canAppeal: row.status === 'OPEN' && row.appealFrom <= now,
      hasSlip: row.slipKey !== null,
      replacementCode: row.replacementCode,
      replacementRedeemed: row.replacementRedeemedAt !== null,
      decisionReason: row.decisionReason,
      seller: row.resellerId
        ? await sellerCardForCode(row.resellerId, now)
        : null,
    }))
  );
}

/**
 * The buyer's appeal to the admin (step 6.5): after the appeal date, with a slip attached. It asks
 * nothing about the code or the reseller, so it stays open when a code expired or a reseller was
 * suspended.
 */
export async function fileAppeal(input: {
  caseId: string;
  userId: string;
  message: string;
  now?: Date;
}): Promise<void> {
  const { caseId, userId } = input;
  const now = input.now ?? new Date();
  const message = input.message.trim();
  if (
    message.length < APPEAL_MESSAGE_MIN ||
    message.length > APPEAL_MESSAGE_MAX
  ) {
    throw new AdminApiError(400, 'INVALID_INPUT', 'Describe the problem');
  }

  const found = await prisma.resellerProblemCase.findFirst({
    where: { id: caseId, buyerUserId: userId },
    select: { status: true, appealFrom: true, slipKey: true, handle: true },
  });
  if (!found) throw new AdminApiError(404, 'NOT_FOUND', 'Case not found');
  const refuse = (code: string, text: string): AdminApiError =>
    new AdminApiError(409, code, text);
  if (found.status === 'APPEALED') {
    throw refuse('ALREADY_APPEALED', 'You have already appealed');
  }
  if (found.status !== 'OPEN') {
    throw refuse('CASE_CLOSED', 'This case is closed');
  }
  if (found.appealFrom > now) {
    throw refuse('TOO_EARLY', 'The appeal date has not come yet');
  }
  if (!found.slipKey) {
    throw refuse('SLIP_REQUIRED', 'Attach your payment slip first');
  }

  await prisma.$transaction(async (tx) => {
    const moved = await tx.resellerProblemCase.updateMany({
      where: { id: caseId, buyerUserId: userId, status: 'OPEN' },
      data: { status: 'APPEALED', appealMessage: message, appealedAt: now },
    });
    if (moved.count !== 1) {
      throw refuse('ALREADY_APPEALED', 'You have already appealed');
    }
    const admins = await tx.user.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    });
    for (const admin of admins) {
      await tx.outboxEvent.create({
        data: {
          aggregateType: 'User',
          aggregateId: admin.id,
          eventType: 'RESELLER_APPEAL_FILED',
          payload: { partnerHandle: found.handle },
        },
      });
    }
  });
}
