/**
 * UB-7d1: an administrator's answer to a Watchlist row. One audit row, no case and nothing of a
 * request; "false positive" removes the score and "real" does not. The fakes have no case and no
 * way to change an account, so either would throw.
 */

import { HttpException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import {
  SignalReviewService,
  type ReviewVerdict,
} from './signal-review.service';

const at = (minute: number): Date => new Date(Date.UTC(2027, 0, 2, 10, minute));

interface Signal {
  userId: string;
  attributable: boolean;
  ruleId: string;
  createdAt: Date;
  evidence: Record<string, unknown>;
}

const signal = (minute: number, over: Partial<Signal> = {}): Signal => ({
  userId: 'user-1',
  attributable: true,
  ruleId: 'UB-AUTHZ-001',
  createdAt: at(minute),
  evidence: { verdict: 'watch', score: 60, excerpt: 'what was sent' },
  ...over,
});

interface AuditRow {
  caseId: string | null;
  actorType: string;
  actorId: string;
  action: string;
  detail: Record<string, unknown>;
}

function setup(signals: Signal[]) {
  const audit: AuditRow[] = [];
  const del = jest.fn().mockResolvedValue(1);
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    userBanAuditLog: {
      findMany: async ({
        where,
      }: {
        where: { action: string; detail: { equals: string } };
      }) =>
        audit.filter(
          (row) =>
            row.action === where.action &&
            row.detail['userId'] === where.detail.equals
        ),
      create: async ({ data }: { data: AuditRow }) => {
        audit.push(data);
      },
    },
    securitySignal: {
      findMany: async ({
        where,
      }: {
        where: {
          userId: string;
          attributable: boolean;
          createdAt: { lte: Date; gt?: Date };
        };
      }) =>
        signals
          .filter(
            (row) =>
              row.userId === where.userId &&
              row.attributable === where.attributable &&
              row.createdAt <= where.createdAt.lte &&
              (!where.createdAt.gt || row.createdAt > where.createdAt.gt)
          )
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
    },
  };
  const prisma = {
    $transaction: async (run: (client: typeof tx) => Promise<unknown>) =>
      run(tx),
  };
  const service = new SignalReviewService(
    prisma as unknown as PrismaService,
    { getClient: () => ({ del }) } as unknown as RedisService
  );
  const review = (verdict: ReviewVerdict, seen = 5, userId = 'user-1') =>
    service.review({
      userId,
      adminId: 'admin-1',
      verdict,
      note: 'checked the account',
      seenAt: at(seen).toISOString(),
    });
  return { review, audit, del };
}

const failure = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught
  );
  expect(error).toBeInstanceOf(HttpException);
  const exception = error as HttpException;
  return {
    status: exception.getStatus(),
    error: (exception.getResponse() as { error: string }).error,
  };
};

describe('SignalReviewService.review', () => {
  it('writes one audit row with no case and nothing of the request', async () => {
    const { review, audit } = setup([
      signal(1, { ruleId: 'UB-INJ-001' }),
      signal(5),
      // Newer than the row the administrator saw, unattributed, and another account's.
      signal(9, { ruleId: 'UB-API-001' }),
      signal(2, { ruleId: 'UB-UPL-001', attributable: false }),
      signal(3, { ruleId: 'UB-CODE-001', userId: 'user-2' }),
    ]);

    await expect(review('real')).resolves.toEqual({ outcome: 'reviewed' });

    expect(audit).toEqual([
      {
        caseId: null,
        actorType: 'ADMIN',
        actorId: 'admin-1',
        action: 'SIGNALS_REVIEWED',
        detail: {
          userId: 'user-1',
          verdict: 'real',
          ruleIds: ['UB-AUTHZ-001', 'UB-INJ-001'],
          upTo: at(5).toISOString(),
          note: 'checked the account',
        },
      },
    ]);
  });

  it('removes nothing for "real"', async () => {
    const { review, del } = setup([signal(5)]);

    await review('real');

    expect(del).not.toHaveBeenCalled();
  });

  it('removes the score and the counters for "false positive"', async () => {
    const { review, del, audit } = setup([
      signal(5),
      signal(4, { ruleId: 'UB-AUTH-001' }),
    ]);

    await review('false_positive');

    expect(del.mock.calls[0]!.sort()).toEqual([
      'ub:authz:user-1',
      'ub:score:user-1',
      'ub:tries:UB-AUTH-001:user-1',
    ]);
    expect(audit[0]!.detail['verdict']).toBe('false_positive');
  });

  it('records nothing when the score cannot be removed', async () => {
    const { review, del, audit } = setup([signal(5)]);
    del.mockRejectedValue(new Error('redis is down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(failure(review('false_positive'))).resolves.toEqual({
      status: 503,
      error: 'REVIEW_UNAVAILABLE',
    });
    expect(audit).toHaveLength(0);
  });

  it('covers what is newer than the last review, and no signal twice', async () => {
    const signals = [signal(5)];
    const { review, audit } = setup(signals);
    await review('false_positive');

    await expect(review('real')).resolves.toEqual({
      outcome: 'already_reviewed',
    });
    expect(audit).toHaveLength(1);

    signals.push(signal(8, { ruleId: 'UB-API-001' }));
    await expect(review('real', 8)).resolves.toEqual({ outcome: 'reviewed' });
    expect(audit[1]!.detail).toMatchObject({
      ruleIds: ['UB-API-001'],
      upTo: at(8).toISOString(),
    });
  });

  it('refuses an account with no signals', async () => {
    const { review, audit } = setup([]);

    await expect(failure(review('real'))).resolves.toEqual({
      status: 404,
      error: 'NOTHING_TO_REVIEW',
    });
    expect(audit).toHaveLength(0);
  });
});
