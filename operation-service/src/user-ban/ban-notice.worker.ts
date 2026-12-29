/**
 * The "your account is closed" e-mail (order UB-4, section 5.4). A terminate can be undone for 24
 * hours, so the person is told only afterwards: each terminated case whose window closed in the
 * last seven days and has no CLOSURE_NOTICE row gets that row and a USER_CLOSURE_NOTICE event in
 * one transaction. The outbox consumer sends the e-mail, with its own rules about the address.
 */

import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

export const CLOSURE_NOTICE_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;
/** These e-mails began here: an account closed earlier is not written to after the fact. */
export const CLOSURE_NOTICES_SINCE = new Date('2026-12-29T00:00:00Z');

export interface NoticeRunSummary {
  notified: number;
  failed: number;
}

interface DueCase {
  id: string;
  ref: string;
  userId: string;
}

@Injectable()
export class BanNoticeWorker {
  private readonly logger = new Logger(BanNoticeWorker.name);

  constructor(private readonly prisma: PrismaService) {}

  async run(now: Date = new Date()): Promise<NoticeRunSummary> {
    const due = await this.prisma.userBanCase.findMany({
      where: {
        status: 'TERMINATED',
        resolvedAt: { gte: CLOSURE_NOTICES_SINCE },
        undoUntil: {
          gte: new Date(now.getTime() - CLOSURE_NOTICE_LOOKBACK_MS),
          lt: now,
        },
      },
      select: { id: true, ref: true, userId: true },
      orderBy: { undoUntil: 'asc' },
    });
    const summary: NoticeRunSummary = { notified: 0, failed: 0 };
    if (due.length === 0) return summary;

    const told = await this.prisma.userBanAuditLog.findMany({
      where: {
        caseId: { in: due.map((banCase) => banCase.id) },
        action: 'CLOSURE_NOTICE',
      },
      select: { caseId: true },
    });
    const toldIds = new Set(told.map((row) => row.caseId));

    for (const banCase of due.filter((row) => !toldIds.has(row.id))) {
      try {
        if (await this.record(banCase, now)) summary.notified += 1;
      } catch (error) {
        summary.failed += 1;
        this.logger.error('could not record a closure notice', {
          caseRef: banCase.ref,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }
    return summary;
  }

  /** The audit row and the event, or nothing when the case moved on meanwhile. */
  private record(banCase: DueCase, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // The same row lock as ban, unban, terminate and undo: none of them can come between.
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${banCase.userId} FOR UPDATE`;
      const current = await tx.userBanCase.findUnique({
        where: { id: banCase.id },
        select: { status: true, undoUntil: true },
      });
      if (
        current?.status !== 'TERMINATED' ||
        !current.undoUntil ||
        current.undoUntil >= now
      ) {
        return false;
      }
      const already = await tx.userBanAuditLog.findFirst({
        where: { caseId: banCase.id, action: 'CLOSURE_NOTICE' },
        select: { id: true },
      });
      if (already) return false;

      await tx.userBanAuditLog.create({
        data: {
          caseId: banCase.id,
          actorType: 'SYSTEM',
          actorId: null,
          action: 'CLOSURE_NOTICE',
          detail: {},
        },
      });
      await tx.outboxEvent.create({
        data: {
          aggregateType: 'User',
          aggregateId: banCase.userId,
          eventType: 'USER_CLOSURE_NOTICE',
          payload: { caseId: banCase.id, caseRef: banCase.ref },
        },
      });
      return true;
    });
  }
}
