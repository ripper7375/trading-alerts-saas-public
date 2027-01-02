/**
 * The numbers of the Statistics tab (order UB-7d1): per rule and month, and the review log. Read
 * when the tab is opened, from the records still kept; nothing is rolled up. Callers check
 * `requireAdminPage()` first.
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { clean, maskEmail } from './read';
import { REVIEW_ACTION, storedReviewOf, type StoredReview } from './reviews';
import type { BanRuleMonth, BanStatistics } from './types';

export const REVIEW_PAGE_SIZE = 50;
/** The newest review rows read. */
const REVIEW_LIMIT = 10_000;

type SignalMonth = Omit<BanRuleMonth, 'real' | 'falsePositive'>;

interface ReviewRow extends StoredReview {
  id: string;
  at: Date;
  adminId: string | null;
}

/** One row a rule and month, of the signals charged to an account. */
function signalMonths(): Promise<SignalMonth[]> {
  return prisma.$queryRaw<SignalMonth[]>`
    SELECT to_char("createdAt", 'YYYY-MM') AS "month",
           "ruleId" AS "ruleId",
           count(*)::int AS "signals",
           count(DISTINCT "userId")::int AS "accounts",
           (count(*) FILTER (WHERE "evidence"->>'verdict' = 'watch'))::int AS "watch",
           (count(*) FILTER (WHERE "evidence"->>'verdict' = 'would_ban'))::int AS "wouldBan"
      FROM "security_signals"
     WHERE "attributable" AND "userId" IS NOT NULL
     GROUP BY 1, 2`;
}

async function reviewRows(): Promise<ReviewRow[]> {
  const rows = await prisma.userBanAuditLog.findMany({
    where: { caseId: null, action: REVIEW_ACTION },
    orderBy: { createdAt: 'desc' },
    take: REVIEW_LIMIT,
    select: { id: true, createdAt: true, actorId: true, detail: true },
  });
  return rows.flatMap((row) => {
    const review = storedReviewOf(row.detail);
    return review
      ? [{ ...review, id: row.id, at: row.createdAt, adminId: row.actorId }]
      : [];
  });
}

/** Adds the reviews to the signal counts, newest month first. */
function ruleMonths(
  signals: SignalMonth[],
  reviews: ReviewRow[]
): BanRuleMonth[] {
  const table = new Map<string, BanRuleMonth>(
    signals.map((row) => [
      `${row.month}|${row.ruleId}`,
      { ...row, real: 0, falsePositive: 0 },
    ])
  );
  for (const review of reviews) {
    const month = review.upTo.toISOString().slice(0, 7);
    for (const ruleId of review.ruleIds) {
      const key = `${month}|${ruleId}`;
      // A review can outlive the signals it judged.
      const row = table.get(key) ?? {
        month,
        ruleId,
        signals: 0,
        accounts: 0,
        watch: 0,
        wouldBan: 0,
        real: 0,
        falsePositive: 0,
      };
      if (review.verdict === 'real') row.real += 1;
      else row.falsePositive += 1;
      table.set(key, row);
    }
  }
  return [...table.values()].sort(
    (a, b) => b.month.localeCompare(a.month) || a.ruleId.localeCompare(b.ruleId)
  );
}

export async function getBanStatistics(page: number): Promise<BanStatistics> {
  const [signals, reviews] = await Promise.all([signalMonths(), reviewRows()]);

  const shown = reviews.slice(
    (page - 1) * REVIEW_PAGE_SIZE,
    page * REVIEW_PAGE_SIZE
  );
  const ids = [
    ...new Set(
      shown.flatMap((row) =>
        row.adminId ? [row.userId, row.adminId] : [row.userId]
      )
    ),
  ];
  const users = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true, email: true },
      })
    : [];
  const byId = new Map(users.map((user) => [user.id, user]));

  return {
    rules: ruleMonths(signals, reviews),
    reviews: shown.map((row) => {
      const admin = row.adminId ? byId.get(row.adminId) : undefined;
      return {
        id: row.id,
        at: row.at.toISOString(),
        admin: admin
          ? clean(admin.name || maskEmail(admin.email))
          : (row.adminId ?? '—'),
        userId: row.userId,
        maskedEmail: maskEmail(byId.get(row.userId)?.email),
        rules: row.ruleIds.map(clean),
        verdict: row.verdict,
        note: clean(row.note),
      };
    }),
    total: reviews.length,
    page,
    pageSize: REVIEW_PAGE_SIZE,
    totalPages: Math.ceil(reviews.length / REVIEW_PAGE_SIZE),
  };
}
