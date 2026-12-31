/**
 * The admin's side of a problem case: the queue, the decision on an appeal, the buyer's slip and
 * the reseller's debt.
 *
 * Accepting issues one DavinTrade code, records what the reseller owes and cancels the old unpaid
 * code, all or nothing. It never unlocks a code: the settlement ledger is not touched.
 *
 * @module lib/reseller/case-admin-ops
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { generateReplacementCode } from './code-generator';
import { getResellerSettings } from './config';
import { recordCodeAttempt } from './review-attempts';
import { RESELLER_PREFIXES, signResellerObject } from './storage';

export type AppealDecision = 'GRANT' | 'REJECT';

export interface AdminCaseDto {
  id: string;
  kind: string;
  status: string;
  openedAt: string;
  appealFrom: string;
  appealedAt: string | null;
  appealMessage: string | null;
  handle: string | null;
  resellerId: string | null;
  codeLast4: string | null;
  buyerEmail: string | null;
  /** Cases this buyer opened before this one. */
  earlierCases: number;
  hasSlip: boolean;
  decisionReason: string | null;
  replacementCode: string | null;
  replacementRedeemedAt: string | null;
  debtUsd: string | null;
  debtSettledAt: string | null;
}

const OTHER_CASES_LIMIT = 200;
const APPEALS_LIMIT = 200;
/** An undecided payment may still unlock the code: decide it before replacing the code. */
const OPEN_PAYMENT = ['PENDING_VERIFICATION', 'NEEDS_REVIEW'];

const conflict = (code: string, message: string): AdminApiError =>
  new AdminApiError(409, code, message);
const notAppealed = (): AdminApiError =>
  conflict('NOT_APPEALED', 'This case is not waiting for a decision');
const codeWorks = (): AdminApiError =>
  conflict('CODE_ALREADY_WORKS', 'The old code can still be used by the buyer');

/** Appeals waiting for a decision first (longest wait first), then the other cases, newest first. */
export async function listCases(): Promise<AdminCaseDto[]> {
  const appeals = await prisma.resellerProblemCase.findMany({
    where: { status: 'APPEALED' },
    orderBy: { appealedAt: 'asc' },
    take: APPEALS_LIMIT,
  });
  const others = await prisma.resellerProblemCase.findMany({
    where: { status: { not: 'APPEALED' } },
    orderBy: { openedAt: 'desc' },
    take: OTHER_CASES_LIMIT,
  });
  const rows = [...appeals, ...others];
  const buyerIds = [...new Set(rows.map((row) => row.buyerUserId))];
  const history = await prisma.resellerProblemCase.findMany({
    where: { buyerUserId: { in: buyerIds } },
    select: { buyerUserId: true, openedAt: true },
  });
  const buyers = await prisma.user.findMany({
    where: { id: { in: buyerIds } },
    select: { id: true, email: true },
  });
  const emails = new Map(buyers.map((user) => [user.id, user.email]));

  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    status: row.status,
    openedAt: row.openedAt.toISOString(),
    appealFrom: row.appealFrom.toISOString(),
    appealedAt: row.appealedAt?.toISOString() ?? null,
    appealMessage: row.appealMessage,
    handle: row.handle,
    resellerId: row.resellerId,
    codeLast4: row.codeLast4,
    buyerEmail: emails.get(row.buyerUserId) ?? null,
    earlierCases: history.filter(
      (other) =>
        other.buyerUserId === row.buyerUserId && other.openedAt < row.openedAt
    ).length,
    hasSlip: row.slipKey !== null,
    decisionReason: row.decisionReason,
    replacementCode: row.replacementCode,
    replacementRedeemedAt: row.replacementRedeemedAt?.toISOString() ?? null,
    debtUsd: row.debtUsd?.toString() ?? null,
    debtSettledAt: row.debtSettledAt?.toISOString() ?? null,
  }));
}

export async function decideAppeal(input: {
  caseId: string;
  adminId: string;
  decision: AppealDecision;
  reason: string;
  resellerLiable: boolean;
  ipAddress: string | null;
}): Promise<{ replacementCode: string | null }> {
  const { caseId, adminId, decision, resellerLiable, ipAddress } = input;
  const reason = input.reason.trim();
  if (decision === 'REJECT' && reason === '') {
    throw new AdminApiError(400, 'INVALID_INPUT', 'Say why it is rejected');
  }
  const days = (await getResellerSettings()).settings.codeDurationDays
    .value as number;
  const now = new Date();

  const outcome = await prisma.$transaction(async (tx) => {
    const found = await tx.resellerProblemCase.findUnique({
      where: { id: caseId },
      select: {
        status: true,
        buyerUserId: true,
        resellerId: true,
        codeId: true,
      },
    });
    if (!found) throw new AdminApiError(404, 'NOT_FOUND', 'Case not found');
    if (found.status !== 'APPEALED') throw notAppealed();

    const tellBuyer = () =>
      tx.outboxEvent.create({
        data: {
          aggregateType: 'User',
          aggregateId: found.buyerUserId,
          eventType: 'RESELLER_APPEAL_DECIDED',
          payload: { decision, ...(decision === 'GRANT' && { days }) },
        },
      });
    const audit = (action: string, metadata: Record<string, unknown>) =>
      writeResellerAudit(tx, {
        resellerId: found.resellerId,
        actorId: adminId,
        action,
        entityType: 'ResellerProblemCase',
        entityId: caseId,
        metadata: metadata as never,
        ipAddress,
      });
    const decided = { decidedBy: adminId, decidedAt: now };

    if (decision === 'REJECT') {
      const moved = await tx.resellerProblemCase.updateMany({
        where: { id: caseId, status: 'APPEALED' },
        data: { status: 'REJECTED', ...decided, decisionReason: reason },
      });
      if (moved.count !== 1) throw notAppealed();
      await audit(RESELLER_ADMIN_ACTION.APPEAL_REJECTED, { reason });
      await tellBuyer();
      return { replacementCode: null, released: null };
    }

    const code = found.codeId
      ? await tx.resellerCode.findUnique({
          where: { id: found.codeId },
          select: {
            status: true,
            resellerId: true,
            claimedByUserId: true,
            claimedCountry: true,
            redeemedByUserId: true,
            settlement: { select: { status: true, cutoffBatchDate: true } },
            contract: { select: { wholesalePriceUsd: true } },
          },
        })
      : null;
    // Registered to nobody or to this buyer: a code another buyer holds is left alone.
    const mine =
      code !== null &&
      (code.claimedByUserId === null ||
        code.claimedByUserId === found.buyerUserId);
    if (
      code &&
      ((mine && code.status === 'ACTIVE') ||
        (code.status === 'REDEEMED' &&
          code.redeemedByUserId === found.buyerUserId))
    ) {
      throw codeWorks();
    }
    const unpaid = code !== null && mine && code.status === 'PENDING_PAYMENT';
    if (
      unpaid &&
      code.settlement &&
      OPEN_PAYMENT.includes(code.settlement.status) &&
      // a card checkout opened and not paid carries no batch
      (code.settlement.status === 'NEEDS_REVIEW' ||
        code.settlement.cutoffBatchDate !== null)
    ) {
      throw conflict(
        'PAYMENT_IN_PROGRESS',
        'Decide the open payment for this code first'
      );
    }

    let debtUsd = null;
    if (resellerLiable && found.resellerId) {
      if (code && code.resellerId === found.resellerId) {
        debtUsd = code.contract.wholesalePriceUsd;
      } else {
        const where = { resellerId: found.resellerId };
        const orderBy = { endDate: 'desc' } as const;
        const select = { wholesalePriceUsd: true } as const;
        const contract =
          (await tx.resellerContract.findFirst({
            where: { ...where, status: 'ACTIVE' },
            orderBy,
            select,
          })) ??
          (await tx.resellerContract.findFirst({ where, orderBy, select }));
        debtUsd = contract?.wholesalePriceUsd ?? null;
      }
    }

    const replacementCode = generateReplacementCode();
    const moved = await tx.resellerProblemCase.updateMany({
      where: { id: caseId, status: 'APPEALED' },
      data: {
        status: 'GRANTED',
        replacementCode,
        replacementDays: days,
        debtUsd,
        ...decided,
        decisionReason: reason || null,
      },
    });
    if (moved.count !== 1) throw notAppealed();

    if (unpaid && found.codeId) {
      // Cancelled so it cannot be sold again, and released so no "cancelled" mail follows.
      const revoked = await tx.resellerCode.updateMany({
        where: {
          id: found.codeId,
          status: 'PENDING_PAYMENT',
          claimedByUserId: code.claimedByUserId,
        },
        data: {
          status: 'REVOKED',
          revokedAt: now,
          revokedBy: adminId,
          revokeReason: 'Replaced after a buyer appeal',
          claimedByUserId: null,
          claimedAt: null,
          claimedCountry: null,
        },
      });
      // Paid in the meantime: undo everything.
      if (revoked.count !== 1) throw codeWorks();
    }

    await audit(RESELLER_ADMIN_ACTION.APPEAL_GRANTED, {
      debtUsd: debtUsd ? debtUsd.toString() : null,
      codeRevoked: unpaid,
      reason: reason || null,
    });
    await tellBuyer();
    return {
      replacementCode,
      released:
        unpaid && found.codeId && found.resellerId
          ? {
              userId: found.buyerUserId,
              codeId: found.codeId,
              resellerId: found.resellerId,
              country: code.claimedCountry,
            }
          : null,
    };
  });

  // The registration that let the buyer rate this reseller is gone: keep the right to.
  if (outcome.released) {
    await recordCodeAttempt({ ...outcome.released, answer: 'UNAVAILABLE' });
  }
  return { replacementCode: outcome.replacementCode };
}

export async function markDebtSettled(
  caseId: string,
  adminId: string,
  ipAddress: string | null
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const found = await tx.resellerProblemCase.findUnique({
      where: { id: caseId },
      select: { resellerId: true },
    });
    if (!found) throw new AdminApiError(404, 'NOT_FOUND', 'Case not found');
    const moved = await tx.resellerProblemCase.updateMany({
      where: { id: caseId, debtUsd: { not: null }, debtSettledAt: null },
      data: { debtSettledAt: new Date(), debtSettledBy: adminId },
    });
    if (moved.count !== 1) {
      throw conflict('NO_UNPAID_DEBT', 'There is no unpaid debt on this case');
    }
    await writeResellerAudit(tx, {
      resellerId: found.resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.CASE_DEBT_SETTLED,
      entityType: 'ResellerProblemCase',
      entityId: caseId,
      ipAddress,
    });
  });
}

/** A short-lived link to the buyer's slip; who looked is recorded. */
export async function slipUrlForCase(
  caseId: string,
  adminId: string,
  ipAddress: string | null
): Promise<string> {
  const found = await prisma.resellerProblemCase.findUnique({
    where: { id: caseId },
    select: { slipKey: true, resellerId: true },
  });
  if (!found?.slipKey) {
    throw new AdminApiError(404, 'NOT_FOUND', 'No slip on this case');
  }
  const url = await signResellerObject({
    key: found.slipKey,
    prefix: RESELLER_PREFIXES.problemSlips,
  });
  await writeResellerAudit(prisma, {
    resellerId: found.resellerId,
    actorId: adminId,
    action: RESELLER_ADMIN_ACTION.SLIP_VIEWED,
    entityType: 'ResellerProblemCase',
    entityId: caseId,
    ipAddress,
  });
  return url;
}
