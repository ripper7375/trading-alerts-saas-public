/**
 * An administrator's answer to a Watchlist row (design §11.4, order UB-7d1): the account's signals
 * up to the newest one shown are "real" or a "false positive".
 *
 * The answer is one row of the append-only audit log, with no case: the account, the verdict, the
 * rule ids, the time of the newest signal and the note. Nothing of a request is copied into it.
 * "False positive" also removes the account's score and the counters behind those signals.
 */

import { HttpException, Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

import { countingKeysOf } from './detection/detection-keys';

export const REVIEW_ACTION = 'SIGNALS_REVIEWED';
export const REVIEW_VERDICTS = ['real', 'false_positive'] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

/** The newest signals of one review that are read. */
const SIGNAL_LIMIT = 5_000;

export interface ReviewSignalsCommand {
  userId: string;
  adminId: string;
  verdict: ReviewVerdict;
  note: string;
  /** The time of the newest signal the administrator was shown. */
  seenAt: string;
}

export interface ReviewSignalsResult {
  outcome: 'reviewed' | 'already_reviewed';
}

function refusal(
  status: number,
  error: string,
  message: string
): HttpException {
  return new HttpException({ error, message }, status);
}

/** The newest signal time an earlier review of the account covered, if there was one. */
function newestReviewed(
  rows: Array<{ detail: Prisma.JsonValue }>
): Date | null {
  const times = rows.flatMap(({ detail }) => {
    const upTo = (detail as { upTo?: unknown } | null)?.upTo;
    const time = typeof upTo === 'string' ? Date.parse(upTo) : Number.NaN;
    return Number.isNaN(time) ? [] : [time];
  });
  return times.length ? new Date(Math.max(...times)) : null;
}

@Injectable()
export class SignalReviewService {
  private readonly logger = new Logger(SignalReviewService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  async review(input: ReviewSignalsCommand): Promise<ReviewSignalsResult> {
    const { userId, adminId, verdict, note } = input;
    const seenAt = new Date(input.seenAt);

    return this.prisma.$transaction(async (tx) => {
      // One review of an account at a time.
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const earlier = newestReviewed(
        await tx.userBanAuditLog.findMany({
          where: {
            caseId: null,
            action: REVIEW_ACTION,
            detail: { path: ['userId'], equals: userId },
          },
          select: { detail: true },
        })
      );
      if (earlier && seenAt <= earlier) {
        return { outcome: 'already_reviewed' as const };
      }

      const signals = await tx.securitySignal.findMany({
        where: {
          userId,
          attributable: true,
          createdAt: { lte: seenAt, ...(earlier && { gt: earlier }) },
        },
        orderBy: { createdAt: 'desc' },
        take: SIGNAL_LIMIT,
        select: { ruleId: true, createdAt: true, evidence: true },
      });
      const newest = signals[0];
      if (!newest) {
        throw refusal(404, 'NOTHING_TO_REVIEW', 'No signals to review');
      }

      // Before the row: if this fails nothing is recorded and the account stays listed.
      if (verdict === 'false_positive') {
        await this.forget(countingKeysOf(userId, signals));
      }
      await tx.userBanAuditLog.create({
        data: {
          caseId: null,
          actorType: 'ADMIN',
          actorId: adminId,
          action: REVIEW_ACTION,
          detail: {
            userId,
            verdict,
            ruleIds: [...new Set(signals.map((s) => s.ruleId))].sort(),
            upTo: newest.createdAt.toISOString(),
            note,
          },
        },
      });
      return { outcome: 'reviewed' as const };
    });
  }

  private async forget(keys: string[]): Promise<void> {
    try {
      await this.redis.getClient().del(...keys);
    } catch (error) {
      this.logger.error(
        `the score was not removed: ${error instanceof Error ? error.name : 'unknown'}`
      );
      throw refusal(
        503,
        'REVIEW_UNAVAILABLE',
        'Redis is not answering. Nothing was recorded.'
      );
    }
  }
}
