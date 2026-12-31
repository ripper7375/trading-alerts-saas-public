/**
 * The admin's side of a problem case: the queue, the decision on an appeal, the buyer's slip and
 * the reseller's debt.
 *
 * Accepting issues one DavinTrade code, records what the reseller owes and cancels the buyer's
 * unpaid codes, all or nothing. It refuses while any of them can still give PRO, so one payment never
 * becomes two passes. It never unlocks a code: the settlement ledger is not touched.
 *
 * @module lib/reseller/case-admin-ops
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { generateReplacementCode } from './code-generator';
import { getResellerSettings } from './config';
import { openCaseForHeldCode } from './problem-cases';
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
  /** The case's own code as it stands now. */
  codeStatus: string | null;
  codeUsedByOther: boolean;
  /** Every code of this reseller the buyer holds or redeemed. */
  buyerCodes: Array<{ codeLast4: string; status: string }>;
  /** Locked codes of theirs besides the case's own: accepting can cancel them. */
  otherLockedCodes: string[];
  reopenedAt: string | null;
  /** The code whose redemption closed the case before the buyer reopened it. */
  closedByLast4: string | null;
  /** Other cases carrying the same slip image. */
  slipSharedWith: number;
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
  const present = (values: Array<string | null>): string[] => [
    ...new Set(values.filter((value): value is string => !!value)),
  ];
  const resellerIds = present(rows.map((row) => row.resellerId));
  const codes = await prisma.resellerCode.findMany({
    where: {
      OR: [
        {
          resellerId: { in: resellerIds },
          claimedByUserId: { in: buyerIds },
        },
        {
          resellerId: { in: resellerIds },
          redeemedByUserId: { in: buyerIds },
        },
        {
          id: {
            in: present(
              rows.flatMap((row) => [row.codeId, row.resolvedByCodeId])
            ),
          },
        },
      ],
    },
    select: {
      id: true,
      code: true,
      status: true,
      resellerId: true,
      claimedByUserId: true,
      redeemedByUserId: true,
    },
  });
  const byId = new Map(codes.map((code) => [code.id, code]));
  const shas = present(rows.map((row) => row.slipSha256));
  const sameSlip = shas.length
    ? await prisma.resellerProblemCase.findMany({
        where: { slipSha256: { in: shas } },
        select: { id: true, slipSha256: true },
      })
    : [];

  return rows.map((row) => {
    const own = row.codeId ? byId.get(row.codeId) : undefined;
    const theirs = codes.filter(
      (code) =>
        code.resellerId === row.resellerId &&
        (code.claimedByUserId === row.buyerUserId ||
          code.redeemedByUserId === row.buyerUserId)
    );
    const closedBy = row.resolvedByCodeId
      ? byId.get(row.resolvedByCodeId)
      : undefined;
    return {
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
      codeStatus: own?.status ?? null,
      codeUsedByOther:
        !!own &&
        [own.claimedByUserId, own.redeemedByUserId].some(
          (user) => !!user && user !== row.buyerUserId
        ),
      buyerCodes: theirs.map((code) => ({
        codeLast4: code.code.slice(-4),
        status: code.status,
      })),
      otherLockedCodes: theirs
        .filter(
          (code) =>
            code.id !== row.codeId &&
            code.status === 'PENDING_PAYMENT' &&
            code.claimedByUserId === row.buyerUserId
        )
        .map((code) => code.code.slice(-4)),
      reopenedAt: row.reopenedAt?.toISOString() ?? null,
      closedByLast4: closedBy?.code.slice(-4) ?? null,
      slipSharedWith: sameSlip.filter(
        (other) => other.slipSha256 === row.slipSha256 && other.id !== row.id
      ).length,
    };
  });
}

export async function decideAppeal(input: {
  caseId: string;
  adminId: string;
  decision: AppealDecision;
  reason: string;
  resellerLiable: boolean;
  /** Also cancel the buyer's other locked codes of this reseller. */
  cancelOtherCodes: boolean;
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
    const buyer = found.buyerUserId;

    const tellBuyer = () =>
      tx.outboxEvent.create({
        data: {
          aggregateType: 'User',
          aggregateId: buyer,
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
      return { replacementCode: null, released: [] };
    }

    // The same lock a redemption takes: no code of this buyer changes hands between the two.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${buyer} FOR UPDATE`;
    const codes = found.resellerId
      ? await tx.resellerCode.findMany({
          where: {
            resellerId: found.resellerId,
            OR: [
              {
                claimedByUserId: buyer,
                status: { in: ['PENDING_PAYMENT', 'ACTIVE'] },
              },
              ...(found.codeId ? [{ id: found.codeId }] : []),
            ],
          },
          select: {
            id: true,
            code: true,
            status: true,
            resellerId: true,
            claimedByUserId: true,
            claimedAt: true,
            claimedCountry: true,
            redeemedByUserId: true,
            settlementId: true,
            settlement: { select: { status: true } },
            contract: { select: { wholesalePriceUsd: true } },
          },
        })
      : [];
    const own = codes.find((code) => code.id === found.codeId);
    // Registered to nobody or to this buyer: a code another buyer holds is left alone.
    const mine =
      !!own && (own.claimedByUserId === null || own.claimedByUserId === buyer);
    const held = codes.filter((code) => code.claimedByUserId === buyer);
    if (
      (mine && own.status === 'ACTIVE') ||
      held.some((code) => code.status === 'ACTIVE') ||
      (own?.status === 'REDEEMED' && own.redeemedByUserId === buyer)
    ) {
      throw codeWorks();
    }

    const others = held.filter(
      (code) => code.id !== found.codeId && code.status === 'PENDING_PAYMENT'
    );
    const revoke = [
      ...(own && mine && own.status === 'PENDING_PAYMENT' ? [own] : []),
      ...(input.cancelOtherCodes ? others : []),
    ];
    // Also a card checkout opened and not paid: cancelling its code would fail the whole batch.
    if (
      revoke.some(
        (code) =>
          code.settlement && OPEN_PAYMENT.includes(code.settlement.status)
      )
    ) {
      throw conflict(
        'PAYMENT_IN_PROGRESS',
        'Decide or close the open payment for this code first'
      );
    }

    let debtUsd = null;
    if (resellerLiable && found.resellerId) {
      if (own) {
        debtUsd = own.contract.wholesalePriceUsd;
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
      if (debtUsd === null) {
        throw conflict(
          'NO_CONTRACT_PRICE',
          'There is no contract price for this reseller. Accept without the debt'
        );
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

    for (const code of revoke) {
      // Cancelled so it cannot be sold again, and released so no "cancelled" mail follows.
      const revoked = await tx.resellerCode.updateMany({
        where: {
          id: code.id,
          status: 'PENDING_PAYMENT',
          claimedByUserId: code.claimedByUserId,
          settlementId: code.settlementId,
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
      // Paid or batched in the meantime: undo everything.
      if (revoked.count !== 1) {
        throw conflict('CODE_CHANGED', 'A code changed just now. Try again');
      }
    }

    // Left as another purchase: it keeps its own way to appeal.
    const [kept] = input.cancelOtherCodes ? [] : others;
    if (kept) {
      await openCaseForHeldCode(tx, {
        buyerUserId: buyer,
        codeId: kept.id,
        now,
      });
    }

    await audit(RESELLER_ADMIN_ACTION.APPEAL_GRANTED, {
      debtUsd: debtUsd ? debtUsd.toString() : null,
      codesRevoked: revoke.map((code) => code.code.slice(-4)),
      reason: reason || null,
    });
    await tellBuyer();
    return {
      replacementCode,
      released: revoke
        .filter((code) => code.claimedByUserId === buyer)
        .map((code) => ({
          userId: buyer,
          codeId: code.id,
          resellerId: code.resellerId,
          country: code.claimedCountry,
        })),
    };
  });

  // The registration that let the buyer rate this reseller is gone: keep the right to.
  for (const released of outcome.released) {
    await recordCodeAttempt({ ...released, answer: 'UNAVAILABLE' });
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

/** A debt recorded by mistake: the amount stays in the audit log only. */
export async function waiveDebt(
  caseId: string,
  adminId: string,
  ipAddress: string | null
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const found = await tx.resellerProblemCase.findUnique({
      where: { id: caseId },
      select: { resellerId: true, debtUsd: true },
    });
    if (!found) throw new AdminApiError(404, 'NOT_FOUND', 'Case not found');
    const moved = await tx.resellerProblemCase.updateMany({
      where: { id: caseId, debtUsd: { not: null }, debtSettledAt: null },
      data: { debtUsd: null },
    });
    if (moved.count !== 1) {
      throw conflict('NO_UNPAID_DEBT', 'There is no unpaid debt on this case');
    }
    await writeResellerAudit(tx, {
      resellerId: found.resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.CASE_DEBT_CANCELLED,
      entityType: 'ResellerProblemCase',
      entityId: caseId,
      metadata: { debtUsd: found.debtUsd?.toString() ?? null },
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
