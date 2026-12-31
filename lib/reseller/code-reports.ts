/**
 * A buyer's report of a suspect code (claim on redeem, Stage 1): not found, cancelled, or used by
 * another account.
 *
 * The server decides which of the three it is from the code itself, so a report cannot accuse a
 * healthy code. The full text is stored only when no such code exists. A report never suspends a
 * reseller or publishes anything: an admin decides, and an upheld one takes back a raised ceiling.
 *
 * @module lib/reseller/code-reports
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import type { MESSAGING_CHANNELS } from './application-constants';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { canonicalizeTypedCode, normalizeResellerCode } from './code-generator';
import { getResellerSettings, isResellerClaimEnabled } from './config';
import { payableUntil } from './payable';
import { openCase } from './problem-cases';
import { handleFromTypedCode } from './seller-card';

export type CodeReportKind = 'NOT_FOUND' | 'CANCELLED' | 'USED_BY_ANOTHER';
export type CodeReportDecision = 'UPHELD' | 'DISMISSED';

export type CreateCodeReportInput = {
  userId: string;
  sellerContact: string;
  channel?: (typeof MESSAGING_CHANNELS)[number];
  note?: string;
} & ({ rawCode: string } | { codeId: string });

export interface CodeReportDto {
  id: string;
  createdAt: string;
  kind: string;
  status: string;
  handle: string | null;
  resellerId: string | null;
  codeLast4: string | null;
  enteredCode: string | null;
  sellerContact: string;
  channel: string | null;
  note: string | null;
  reporterEmail: string | null;
  decidedAt: string | null;
}

const ENTERED_CODE_MAX = 64;
const REPORT_LIST_LIMIT = 200;

const CODE_FIELDS = {
  id: true,
  code: true,
  status: true,
  resellerId: true,
  claimedByUserId: true,
  redeemedByUserId: true,
  reseller: { select: { partnerHandle: true, status: true } },
  settlementId: true,
  pendingExpiresAt: true,
  contract: {
    select: { status: true, endDate: true, remittanceSlaHours: true },
  },
} as const;

type ReportedCode = {
  status: string;
  claimedByUserId: string | null;
  redeemedByUserId: string | null;
  reseller: { status: string };
  settlementId: string | null;
  pendingExpiresAt: Date;
  contract: { status: string; endDate: Date };
};

/** What is wrong with a genuine code for this buyer, or null when nothing is. */
function faultOf(code: ReportedCode, userId: string): CodeReportKind | null {
  if (code.status === 'REVOKED' || code.status === 'EXPIRED') {
    return 'CANCELLED';
  }
  const other = (id: string | null): boolean => id !== null && id !== userId;
  if (other(code.claimedByUserId)) return 'USED_BY_ANOTHER';
  if (code.status === 'REDEEMED') {
    return other(code.redeemedByUserId) ? 'USED_BY_ANOTHER' : null;
  }
  // an unpaid code nobody can pay for: the reseller can no longer be paid, or its time ran out
  return code.status === 'PENDING_PAYMENT' &&
    (code.reseller.status !== 'ACTIVE' ||
      (code.settlementId === null && payableUntil(code) <= Date.now()))
    ? 'CANCELLED'
    : null;
}

export async function createCodeReport(
  input: CreateCodeReportInput
): Promise<{ reportId: string }> {
  const { userId } = input;
  const byId = 'codeId' in input;
  const typed = byId ? null : canonicalizeTypedCode(input.rawCode);
  if (!byId && !typed) {
    throw new AdminApiError(400, 'INVALID_INPUT', 'Enter the code');
  }

  const exact = byId ? null : normalizeResellerCode(input.rawCode);
  const code = byId
    ? await prisma.resellerCode.findUnique({
        where: { id: input.codeId },
        select: CODE_FIELDS,
      })
    : exact
      ? await prisma.resellerCode.findUnique({
          where: { code: exact },
          select: CODE_FIELDS,
        })
      : null;
  // An id is only good for the caller's own claim.
  if (byId && code?.claimedByUserId !== userId) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Code not found');
  }

  const kind: CodeReportKind | null = code
    ? faultOf(code, userId)
    : 'NOT_FOUND';
  if (kind === null) {
    throw new AdminApiError(
      409,
      'NOTHING_TO_REPORT',
      'Nothing is wrong with this code'
    );
  }

  const enteredCode = code ? null : typed!.slice(0, ENTERED_CODE_MAX);
  const handle = code
    ? code.reseller.partnerHandle
    : handleFromTypedCode(typed!);

  // A problem case is part of claim on redeem: none while its switch is off.
  const caseTerms = (await isResellerClaimEnabled())
    ? {
        // A name on a fake code proves nothing: the admin decides who owes. A name that never
        // signed a contract is not a reseller's at all.
        resellerId:
          code?.resellerId ??
          (handle
            ? ((
                await prisma.resellerProfile.findFirst({
                  where: {
                    partnerHandle: handle,
                    contracts: { some: { signedAt: { not: null } } },
                  },
                  select: { id: true },
                })
              )?.id ?? null)
            : null),
        remittanceSlaHours:
          code?.contract.remittanceSlaHours ??
          ((await getResellerSettings()).settings.remittanceSlaHours
            .value as number),
      }
    : null;

  return prisma.$transaction(async (tx) => {
    // Before the duplicate check: it keeps one case itself, and a repeat must not leave the
    // buyer without one.
    if (caseTerms) {
      await openCase(tx, {
        buyerUserId: userId,
        resellerId: caseTerms.resellerId,
        kind,
        codeId: code?.id ?? null,
        codeLast4: code ? code.code.slice(-4) : typed!.slice(-4),
        handle,
        remittanceSlaHours: caseTerms.remittanceSlaHours,
        now: new Date(),
      });
    }
    const open = await tx.resellerCodeReport.findFirst({
      where: {
        reporterUserId: userId,
        status: 'OPEN',
        ...(code ? { codeId: code.id } : { enteredCode }),
      },
      select: { id: true },
    });
    if (open) return { reportId: open.id };

    const report = await tx.resellerCodeReport.create({
      data: {
        reporterUserId: userId,
        kind,
        enteredCode,
        codeLast4: code ? code.code.slice(-4) : null,
        codeId: code?.id ?? null,
        resellerId: code?.resellerId ?? null,
        handle,
        sellerContact: input.sellerContact,
        channel: input.channel ?? null,
        note: input.note ?? null,
      },
      select: { id: true },
    });
    const admins = await tx.user.findMany({
      where: { role: 'ADMIN' },
      select: { id: true },
    });
    for (const admin of admins) {
      await tx.outboxEvent.create({
        data: {
          aggregateType: 'User',
          aggregateId: admin.id,
          eventType: 'RESELLER_CODE_REPORTED',
          payload: { kind, handle },
        },
      });
    }
    return { reportId: report.id };
  });
}

export async function decideCodeReport(
  reportId: string,
  decision: CodeReportDecision,
  adminId: string,
  ipAddress: string | null = null
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const report = await tx.resellerCodeReport.findUnique({
      where: { id: reportId },
      select: { id: true, resellerId: true },
    });
    if (!report) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Report not found');
    }
    const moved = await tx.resellerCodeReport.updateMany({
      where: { id: reportId, status: 'OPEN' },
      data: { status: decision, decidedBy: adminId, decidedAt: new Date() },
    });
    if (moved.count !== 1) {
      throw new AdminApiError(
        409,
        'REPORT_NOT_OPEN',
        'The report was already decided'
      );
    }
    if (decision === 'UPHELD' && report.resellerId) {
      await tx.resellerProfile.update({
        where: { id: report.resellerId },
        data: { raisedUnpaidCap: null },
      });
    }
    await writeResellerAudit(tx, {
      resellerId: report.resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.CODE_REPORT_DECIDED,
      entityType: 'ResellerCodeReport',
      entityId: reportId,
      metadata: { decision },
      ipAddress,
    });
  });
}

/** Admin view: open reports first, newest first, with the reporter's e-mail to answer them. */
export async function listCodeReports(): Promise<CodeReportDto[]> {
  const rows = await prisma.resellerCodeReport.findMany({
    orderBy: { createdAt: 'desc' },
    take: REPORT_LIST_LIMIT,
  });
  const reporters = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.reporterUserId))] } },
    select: { id: true, email: true },
  });
  const emails = new Map(reporters.map((u) => [u.id, u.email]));
  // open ones first; the query already has them newest first
  const openFirst = (row: { status: string }): number =>
    row.status === 'OPEN' ? 0 : 1;
  return [...rows]
    .sort((a, b) => openFirst(a) - openFirst(b))
    .map((row) => ({
      id: row.id,
      createdAt: row.createdAt.toISOString(),
      kind: row.kind,
      status: row.status,
      handle: row.handle ?? null,
      resellerId: row.resellerId ?? null,
      codeLast4: row.codeLast4 ?? null,
      enteredCode: row.enteredCode ?? null,
      sellerContact: row.sellerContact,
      channel: row.channel ?? null,
      note: row.note ?? null,
      reporterEmail: emails.get(row.reporterUserId) ?? null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
    }));
}
