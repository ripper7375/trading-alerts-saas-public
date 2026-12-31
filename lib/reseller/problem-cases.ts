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
import { sellerCardForCode, sellerCardForTypedHandle } from './seller-card';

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
    /** The reseller's payment window starts here; now, unless the buyer registered the code earlier. */
    countFrom?: Date;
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
      appealFrom: appealDateFor(
        input.countFrom ?? now,
        input.remittanceSlaHours
      ),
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
  /** PRO days of the DavinTrade code. */
  replacementDays: number | null;
  decisionReason: string | null;
  seller: SellerCard | null;
  /** The seller comes from a name somebody typed, not from a code we issued. */
  sellerTyped: boolean;
  /** A closed case the buyer may say was closed by the wrong code. */
  canReopen: boolean;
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
      replacementDays: row.replacementDays ?? null,
      decisionReason: row.decisionReason,
      // A genuine code earns the card for its holder; a typed name only what is public.
      seller: !row.resellerId
        ? null
        : row.codeId
          ? await sellerCardForCode(row.resellerId, now)
          : row.handle
            ? await sellerCardForTypedHandle(row.handle, now)
            : null,
      sellerTyped: row.codeId === null,
      canReopen:
        row.status === 'RESOLVED' &&
        (row.codeId === null || row.resolvedByCodeId !== row.codeId),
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

/**
 * A code of this reseller has just activated for the buyer: their live case is over, and any other
 * registration it held is released, so it does not activate later on top. Runs in the redemption's
 * transaction.
 */
export async function resolveCasesOnRedemption(
  tx: Prisma.TransactionClient,
  input: {
    buyerUserId: string;
    resellerId: string;
    codeId: string;
    now: Date;
  }
): Promise<string[]> {
  const { buyerUserId, resellerId, codeId, now } = input;
  const live = await tx.resellerProblemCase.findMany({
    where: { buyerUserId, resellerId, status: { in: LIVE_CASE_STATUSES } },
    select: { id: true, codeId: true },
  });
  if (live.length === 0) return [];
  const ids = live.map((row) => row.id);
  await tx.resellerProblemCase.updateMany({
    where: { id: { in: ids }, status: { in: LIVE_CASE_STATUSES } },
    data: { status: 'RESOLVED', resolvedAt: now, resolvedByCodeId: codeId },
  });
  for (const row of live) {
    if (!row.codeId || row.codeId === codeId) continue;
    await tx.resellerCode.updateMany({
      where: {
        id: row.codeId,
        status: 'PENDING_PAYMENT',
        claimedByUserId: buyerUserId,
      },
      data: { claimedByUserId: null, claimedAt: null, claimedCountry: null },
    });
  }
  // Another code of this reseller the buyer still holds keeps a way to appeal.
  const held = await tx.resellerCode.findFirst({
    where: {
      resellerId,
      claimedByUserId: buyerUserId,
      status: 'PENDING_PAYMENT',
      id: { not: codeId },
    },
    orderBy: { claimedAt: 'asc' },
    select: { id: true },
  });
  if (held) {
    await openCaseForHeldCode(tx, { buyerUserId, codeId: held.id, now });
  }
  return ids;
}

/**
 * A case for a still locked code this buyer already holds. Its appeal date counts from when they
 * registered the code, so nothing starts again. Returns the live case if there is one.
 */
export async function openCaseForHeldCode(
  tx: Prisma.TransactionClient,
  input: { buyerUserId: string; codeId: string; now: Date }
): Promise<void> {
  const { buyerUserId, codeId, now } = input;
  const code = await tx.resellerCode.findUnique({
    where: { id: codeId },
    select: {
      code: true,
      status: true,
      claimedByUserId: true,
      claimedAt: true,
      resellerId: true,
      reseller: { select: { partnerHandle: true } },
      contract: { select: { remittanceSlaHours: true } },
    },
  });
  if (
    !code ||
    code.status !== 'PENDING_PAYMENT' ||
    code.claimedByUserId !== buyerUserId ||
    !code.claimedAt
  ) {
    return;
  }
  await openCase(tx, {
    buyerUserId,
    resellerId: code.resellerId,
    kind: 'LOCKED',
    codeId,
    codeLast4: code.code.slice(-4),
    handle: code.reseller.partnerHandle,
    remittanceSlaHours: code.contract.remittanceSlaHours,
    now,
    countFrom: code.claimedAt,
  });
}

/**
 * The buyer says the code that closed the case was not the replacement (they also bought another
 * one). The case comes back as it was, with the same appeal date.
 */
export async function reopenCase(input: {
  caseId: string;
  userId: string;
  now?: Date;
}): Promise<void> {
  const { caseId, userId } = input;
  const now = input.now ?? new Date();

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const found = await tx.resellerProblemCase.findFirst({
      where: { id: caseId, buyerUserId: userId },
      select: {
        status: true,
        resellerId: true,
        codeId: true,
        resolvedByCodeId: true,
        appealedAt: true,
      },
    });
    if (!found) throw new AdminApiError(404, 'NOT_FOUND', 'Case not found');
    if (found.status !== 'RESOLVED') {
      throw new AdminApiError(409, 'NOT_CLOSED', 'This case is not closed');
    }
    if (found.codeId && found.resolvedByCodeId === found.codeId) {
      throw new AdminApiError(
        409,
        'NOTHING_TO_REOPEN',
        'The code of this case worked'
      );
    }
    const other = await tx.resellerProblemCase.findFirst({
      where: {
        buyerUserId: userId,
        resellerId: found.resellerId,
        status: { in: LIVE_CASE_STATUSES },
      },
      select: { id: true },
    });
    if (other) {
      throw new AdminApiError(
        409,
        'CASE_ALREADY_OPEN',
        'You already have an open case with this reseller'
      );
    }
    const moved = await tx.resellerProblemCase.updateMany({
      where: { id: caseId, buyerUserId: userId, status: 'RESOLVED' },
      data: {
        status: found.appealedAt ? 'APPEALED' : 'OPEN',
        resolvedAt: null,
        reopenedAt: now,
      },
    });
    if (moved.count !== 1) {
      throw new AdminApiError(409, 'NOT_CLOSED', 'This case is not closed');
    }
    // Register the old code again, if it is still locked and nobody else has.
    if (found.codeId) {
      await tx.resellerCode.updateMany({
        where: {
          id: found.codeId,
          status: 'PENDING_PAYMENT',
          claimedByUserId: null,
        },
        data: { claimedByUserId: userId, claimedAt: now },
      });
    }
    await tx.resellerAuditLog.create({
      data: {
        resellerId: found.resellerId,
        actorId: userId,
        actorRole: 'USER',
        action: 'CASE_REOPENED',
        entityType: 'ResellerProblemCase',
        entityId: caseId,
      },
    });
  });
}
