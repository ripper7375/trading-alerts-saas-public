/**
 * Binance TH ledger (Milestone 6b): the values and view shapes shared by the matcher, the routes and
 * the admin page. Pure: safe in the browser.
 *
 * @module lib/reseller/crypto-ledger
 */

import { z } from 'zod';

export const LEDGER_DIRECTIONS = ['DEPOSIT', 'WITHDRAWAL'] as const;
export const LEDGER_MATCH_STATUSES = [
  'MATCHED_SETTLEMENT',
  'MATCHED_BONUS',
  'UNMATCHED_PERSONAL',
  'NEEDS_REVIEW',
] as const;

export type MatchStatus = (typeof LEDGER_MATCH_STATUSES)[number];

/** How the totals are split: DavinTrade's money, rows to check, and unrelated money. */
export const LEDGER_GROUPS = ['davintrade', 'needsReview', 'personal'] as const;
export type LedgerGroup = (typeof LEDGER_GROUPS)[number];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD');

/** The filters of the list and the CSV. `from` / `to` are inclusive Bangkok (UTC+7) days. */
export const ledgerFilterSchema = z.object({
  direction: z.enum(LEDGER_DIRECTIONS).optional(),
  matchStatus: z.enum(LEDGER_MATCH_STATUSES).optional(),
  from: day.optional(),
  to: day.optional(),
});
export type LedgerFilter = z.infer<typeof ledgerFilterSchema>;

export interface LedgerTotal {
  count: number;
  /** USDT only, taken 1:1 as USD. */
  usd: string;
  thb: string;
  /** Rows the export gave no THB value for: `thb` leaves them out. */
  withoutThb: number;
}

export type LedgerTotals = Record<
  LedgerGroup,
  { deposit: LedgerTotal; withdrawal: LedgerTotal }
>;

export interface LedgerEntryView {
  id: string;
  direction: (typeof LEDGER_DIRECTIONS)[number];
  /** ISO instant. */
  txDate: string;
  coin: string;
  amount: string;
  transactionFee: string | null;
  address: string;
  sourceAddress: string | null;
  txid: string;
  status: string;
  valueThb: string | null;
  feeValueThb: string | null;
  matchStatus: MatchStatus;
  matchNote: string | null;
  uploadedAt: string;
  match: {
    resellerId: string;
    partnerHandle: string | null;
    settlement: { id: string; reference: string; status: string } | null;
    bonusClaim: { id: string; status: string } | null;
  } | null;
}

export interface LedgerList {
  entries: LedgerEntryView[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    pages: number;
  };
  /** Follows the direction and date filters, not the match filter. */
  totals: LedgerTotals;
}

export interface LedgerImportResult {
  batchId: string;
  direction: (typeof LEDGER_DIRECTIONS)[number];
  rowsInFile: number;
  inserted: number;
  alreadyStored: number;
  skippedRows: number;
  duplicateRows: number;
  /** TXIDs whose figures disagree (within the file, or with what is stored). Not overwritten. */
  conflictingTxids: string[];
  /** Rows whose match changed in this run, old uploads included. */
  matching: {
    matchedSettlement: number;
    matchedBonus: number;
    needsReview: number;
  };
}
