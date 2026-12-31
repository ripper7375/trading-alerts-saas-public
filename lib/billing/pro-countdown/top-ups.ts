/**
 * Top-up history for the PRO countdown (Phase 2, design doc §6): one row per
 * code the user redeemed, read from the `ResellerCode` and `SampleCode` rows
 * that already exist (no migration), newest first. A redeemed code never leaves
 * `REDEEMED`, so the list is stable. The free sample is listed even after a
 * pass is stacked on it (D-4), so the history adds up to the time left.
 *
 * A full code never leaves this module: every row is reduced to
 * `{ redeemedAt, dayCount, codeLast4 }` at once. The last-four rule is the one
 * `lib/reseller/redeem.ts` and `lib/sample-code/redeem.ts` write; a test pins
 * them together (neither redeem module is edited).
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
  const where = { redeemedByUserId: userId, status: 'REDEEMED' };
  const orderBy = { redeemedAt: 'desc' } as const;
  const [passes, samples, replacements] = await Promise.all([
    prisma.resellerCode.findMany({
      where,
      orderBy,
      take: TOP_UP_HISTORY_LIMIT,
      select: { redeemedAt: true, durationDays: true, code: true },
    }),
    prisma.sampleCode.findMany({
      where,
      orderBy,
      take: TOP_UP_HISTORY_LIMIT,
      select: { redeemedAt: true, trialDays: true, code: true },
    }),
    // A DavinTrade code given on an accepted appeal is a top-up like any other.
    prisma.resellerProblemCase.findMany({
      where: { buyerUserId: userId, replacementRedeemedAt: { not: null } },
      orderBy: { replacementRedeemedAt: 'desc' },
      take: TOP_UP_HISTORY_LIMIT,
      select: {
        replacementRedeemedAt: true,
        replacementDays: true,
        replacementCode: true,
      },
    }),
  ]);
  const sampleRows = samples.map(({ redeemedAt, trialDays, code }) => ({
    redeemedAt,
    durationDays: trialDays,
    code,
  }));
  const replacementRows = replacements.map((row) => ({
    redeemedAt: row.replacementRedeemedAt,
    durationDays: row.replacementDays ?? 0,
    code: row.replacementCode ?? '',
  }));
  return toTopUpRows([...passes, ...sampleRows, ...replacementRows])
    .sort((a, b) => Date.parse(b.redeemedAt) - Date.parse(a.redeemedAt))
    .slice(0, TOP_UP_HISTORY_LIMIT);
}
