/**
 * Top-up history for the PRO countdown (Phase 2, design doc §6): one row per
 * Reseller code the user redeemed, read from the `ResellerCode` rows that
 * already exist (no migration). A redeemed code never leaves `REDEEMED`, so the
 * list is stable.
 *
 * The full code embeds the reseller handle and never leaves this module: every
 * row is reduced to `{ redeemedAt, days, codeLast4 }` at once. The last-four
 * rule is the one `lib/reseller/redeem.ts` writes into the outbox payload; a
 * test pins the two together (redeem.ts, a money flow, is not edited).
 *
 * @module lib/billing/pro-countdown/top-ups
 */
import 'server-only';

import { prisma } from '@/lib/db/prisma';
import type { TopUpRow } from './types';

export const TOP_UP_HISTORY_LIMIT = 50;

interface RedeemedCodeRow {
  redeemedAt: Date | null;
  durationDays: number;
  code: string;
}

/** In order; a row with no readable `redeemedAt` is dropped. */
export function toTopUpRows(rows: ReadonlyArray<RedeemedCodeRow>): TopUpRow[] {
  const result: TopUpRow[] = [];
  for (const row of rows) {
    const at = row.redeemedAt;
    if (!(at instanceof Date) || Number.isNaN(at.getTime())) continue;
    result.push({
      redeemedAt: at.toISOString(),
      dayCount: row.durationDays,
      codeLast4: row.code.slice(-4),
    });
  }
  return result;
}

export async function readTopUps(userId: string): Promise<TopUpRow[]> {
  const rows = await prisma.resellerCode.findMany({
    where: { redeemedByUserId: userId, status: 'REDEEMED' },
    orderBy: { redeemedAt: 'desc' },
    take: TOP_UP_HISTORY_LIMIT,
    select: { redeemedAt: true, durationDays: true, code: true },
  });
  return toTopUpRows(rows);
}
