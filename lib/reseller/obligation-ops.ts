/**
 * What each reseller owes DavinTrade for accepted appeals, and the cases still open against them.
 * A record only: no money moves here.
 *
 * @module lib/reseller/obligation-ops
 */

import 'server-only';

import { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { LIVE_CASE_STATUSES, type CaseStatus } from './problem-cases';

export interface ResellerObligationDto {
  resellerId: string;
  partnerHandle: string;
  fullName: string;
  status: string;
  outstandingUsd: string;
  unpaidCount: number;
  openCaseCount: number;
  settledUsd: string;
  debts: {
    caseId: string;
    codeLast4: string | null;
    amountUsd: string;
    decidedAt: string;
    settledAt: string | null;
  }[];
}

/** Every reseller with a debt (paid or not) or an open case; most money outstanding first. */
export async function listResellerObligations(): Promise<
  ResellerObligationDto[]
> {
  const rows = await prisma.resellerProblemCase.findMany({
    where: {
      resellerId: { not: null },
      OR: [{ debtUsd: { not: null } }, { status: { in: LIVE_CASE_STATUSES } }],
    },
    select: {
      id: true,
      resellerId: true,
      status: true,
      codeLast4: true,
      debtUsd: true,
      decidedAt: true,
      debtSettledAt: true,
    },
    orderBy: { openedAt: 'asc' },
  });
  const ids = [...new Set(rows.map((row) => row.resellerId as string))];
  const profiles = await prisma.resellerProfile.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      partnerHandle: true,
      fullLegalName: true,
      status: true,
    },
  });

  const list = profiles.map((profile) => {
    let outstanding = new Prisma.Decimal(0);
    let settled = new Prisma.Decimal(0);
    let openCaseCount = 0;
    const debts: ResellerObligationDto['debts'] = [];
    for (const row of rows) {
      if (row.resellerId !== profile.id) continue;
      if (LIVE_CASE_STATUSES.includes(row.status as CaseStatus)) {
        openCaseCount += 1;
      }
      if (row.debtUsd === null) continue;
      const amount = new Prisma.Decimal(row.debtUsd.toString());
      if (row.debtSettledAt) settled = settled.plus(amount);
      else outstanding = outstanding.plus(amount);
      debts.push({
        caseId: row.id,
        codeLast4: row.codeLast4,
        amountUsd: amount.toFixed(2),
        decidedAt: row.decidedAt?.toISOString() ?? '',
        settledAt: row.debtSettledAt?.toISOString() ?? null,
      });
    }
    debts.sort((a, b) => Number(!!a.settledAt) - Number(!!b.settledAt));
    return {
      resellerId: profile.id,
      partnerHandle: profile.partnerHandle,
      fullName: profile.fullLegalName,
      status: profile.status,
      outstandingUsd: outstanding.toFixed(2),
      unpaidCount: debts.filter((debt) => !debt.settledAt).length,
      openCaseCount,
      settledUsd: settled.toFixed(2),
      debts,
    };
  });

  return list.sort(
    (a, b) =>
      new Prisma.Decimal(b.outstandingUsd).comparedTo(a.outstandingUsd) ||
      b.openCaseCount - a.openCaseCount ||
      a.partnerHandle.localeCompare(b.partnerHandle)
  );
}
