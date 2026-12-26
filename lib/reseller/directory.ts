/**
 * The public Authorized Reseller Directory (Milestone 6d): what a buyer may learn about a partner
 * before paying, and nothing else.
 *
 * Two modes, one allowlist:
 *  - BROWSE (no `q`): only partners that are `ACTIVE`, hold a live contract AND whose listing an
 *    Admin switched on after the reseller consented (`ResellerPublicListing.isPublished`).
 *  - VERIFY (`q`): an exact, case-insensitive match on `partnerHandle` (a leading `@` is ignored)
 *    answers for a partner in ANY post-onboarding state, so a buyer who asks about a suspended or
 *    former partner gets a clear warning instead of a silent "not found". The answer for a partner
 *    that is not (verified AND published) carries only `partnerHandle`, `country` and `status`.
 *    Substring matches on the handle or the display name are added for published, verified
 *    partners only.
 *
 * Privacy contract (PDPA): the Prisma `select` below is the allowlist. It never reads a legal name,
 * e-mail, KYC datum, payout or tax field, suspension reason, note, private messaging handle,
 * validation score or any contract figure (number, price, bonus). `__tests__/lib/reseller/
 * confidentiality-guard.test.ts` pins this file to that contract.
 *
 * @module lib/reseller/directory
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';
import { z } from 'zod';

import { prisma } from '@/lib/db/prisma';
import { MESSAGING_CHANNELS } from '@/lib/reseller/application-constants';
import { onTimeShareByHandle } from '@/lib/reseller/punctuality';
import { parseHttpsUrl } from '@/lib/reseller/urls';

export const DIRECTORY_MAX_PAGE_SIZE = 24;
export const DIRECTORY_MAX_PAGE = 500;
export const DIRECTORY_MAX_QUERY_LENGTH = 64;
/** A rating average is shown (and sorted on) from this many published reviews. */
export const RATING_MIN_REVIEWS = 3;
/** A substring search shorter than this would just be a browse in disguise. */
export const DIRECTORY_MIN_SUBSTRING_LENGTH = 2;

export const DIRECTORY_STATUSES = [
  'VERIFIED_ACTIVE',
  'SUSPENDED',
  'NO_LONGER_AUTHORIZED',
] as const;
export type DirectoryStatus = (typeof DIRECTORY_STATUSES)[number];

/** One card. Everything past the first three fields exists only for a verified, published partner. */
export interface DirectoryItem {
  partnerHandle: string;
  country: string;
  status: DirectoryStatus;
  displayName?: string;
  primaryPlatform?: string;
  primaryChannelUrl?: string;
  publicContactChannel?: string;
  publicContactHandle?: string;
  /** `YYYY-MM` (UTC) of the first contract start; never an exact date or a contract number. */
  verifiedSinceYearMonth?: string;
  /** Ratings (only while reviews are on): published reviews, their average from 3 of them, and
   * the share of registered codes paid for in time over 90 days, from 5 claims. */
  ratingCount?: number;
  ratingAverage?: number;
  paidOnTimePct?: number;
}

export interface DirectoryPage {
  mode: 'browse' | 'verify';
  items: DirectoryItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// QUERY
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Letters, combining marks (Thai, Hindi, Arabic vowels and tone marks are `\p{M}`), digits, `@`,
 * space, `.` and `-`: no LIKE wildcard (`%`, `_`) can reach a query.
 */
const SAFE_QUERY = /^[\p{L}\p{M}\p{N}@ .-]+$/u;

/** An empty query-string value (`?country=&q=`) means "not given". */
const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const directoryQuerySchema = z
  .object({
    country: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{2}$/, 'Use a two-letter country code')
        .optional()
    ),
    q: z.preprocess(
      emptyToUndefined,
      z
        .string()
        .trim()
        .max(DIRECTORY_MAX_QUERY_LENGTH)
        .regex(SAFE_QUERY, 'Use letters, digits, @, . or - only')
        .optional()
    ),
    page: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(1).max(DIRECTORY_MAX_PAGE).default(1)
    ),
    pageSize: z.preprocess(
      emptyToUndefined,
      z.coerce
        .number()
        .int()
        .min(1)
        .max(DIRECTORY_MAX_PAGE_SIZE)
        .default(DIRECTORY_MAX_PAGE_SIZE)
    ),
    /** `rating` is ignored while reviews are off. */
    sort: z.preprocess(
      emptyToUndefined,
      z.enum(['handle', 'rating']).default('handle')
    ),
  })
  .strict();

export type DirectoryQuery = z.infer<typeof directoryQuerySchema>;

/** The partner handle a query names: no leading `@`, upper case (handles are stored upper case). */
export function normalizeHandleQuery(q: string | undefined): string {
  return (q ?? '').replace(/^@+/, '').trim().toUpperCase();
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// STATUS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface ContractWindow {
  status: string;
  startDate: Date;
  endDate: Date;
}

/** A contract that authorizes sales right now: ACTIVE and inside its term. */
export function isLiveContract(contract: ContractWindow, now: Date): boolean {
  return (
    contract.status === 'ACTIVE' &&
    contract.startDate.getTime() <= now.getTime() &&
    contract.endDate.getTime() > now.getTime()
  );
}

/** Contract statuses that end a term. An ACTIVE one whose end date has passed counts too. */
const ENDED_CONTRACT_STATUSES = [
  'EXPIRED',
  'TERMINATED_CONVENIENCE',
  'TERMINATED_BREACH',
] as const;

/** Every status the directory reads: a term that is running, or one that ran. */
export const PAST_OR_LIVE_CONTRACT_STATUSES = [
  'ACTIVE',
  ...ENDED_CONTRACT_STATUSES,
] as const;

/** A term that has ended (it proves the partner WAS authorized). A future ACTIVE one has not. */
function hasEnded(contract: ContractWindow, now: Date): boolean {
  return (
    (ENDED_CONTRACT_STATUSES as readonly string[]).includes(contract.status) ||
    (contract.status === 'ACTIVE' &&
      contract.endDate.getTime() <= now.getTime())
  );
}

/**
 * The public status of a partner, or null when the directory must not claim anything: a partner
 * still being onboarded, or an ACTIVE one that never held a contract (a draft or scheduled one
 * does not authorize anybody yet).
 */
export function resolveDirectoryStatus(
  profileStatus: string,
  contracts: readonly ContractWindow[],
  now: Date
): DirectoryStatus | null {
  switch (profileStatus) {
    case 'SUSPENDED':
      return 'SUSPENDED';
    case 'TERMINATED':
      return 'NO_LONGER_AUTHORIZED';
    case 'ACTIVE': {
      if (contracts.some((contract) => isLiveContract(contract, now))) {
        return 'VERIFIED_ACTIVE';
      }
      // ACTIVE profile, no live contract: an expired or terminated term means "no longer
      // authorized"; with no term that ever ran there is nothing to verify.
      return contracts.some((contract) => hasEnded(contract, now))
        ? 'NO_LONGER_AUTHORIZED'
        : null;
    }
    default:
      return null; // PENDING_ONBOARDING and anything unknown: never listed, never "verified"
  }
}

/** `YYYY-MM` (UTC) of the earliest contract start, or undefined with no contract. */
export function verifiedSinceYearMonth(
  contracts: readonly ContractWindow[],
  now: Date
): string | undefined {
  const starts = contracts
    .filter(
      (contract) => isLiveContract(contract, now) || hasEnded(contract, now)
    )
    .map((contract) => contract.startDate.getTime());
  if (starts.length === 0) return undefined;
  const earliest = new Date(Math.min(...starts));
  const month = String(earliest.getUTCMonth() + 1).padStart(2, '0');
  return `${earliest.getUTCFullYear()}-${month}`;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// THE ALLOWLIST
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * The only columns this module reads. Adding a field here is a privacy decision: it needs the
 * confidentiality guard test and a PDPA review, not just a code change.
 */
export const DIRECTORY_PROFILE_SELECT = {
  partnerHandle: true,
  country: true,
  status: true,
  primaryPlatform: true,
  primaryChannelUrl: true,
  ratingCount: true,
  ratingSum: true,
  contracts: {
    where: { status: { in: [...PAST_OR_LIVE_CONTRACT_STATUSES] } },
    select: { status: true, startDate: true, endDate: true },
  },
  publicListing: {
    select: {
      isPublished: true,
      displayName: true,
      publicContactChannel: true,
      publicContactHandle: true,
    },
  },
} satisfies Prisma.ResellerProfileSelect;

export type DirectoryProfileRow = Prisma.ResellerProfileGetPayload<{
  select: typeof DIRECTORY_PROFILE_SELECT;
}>;

/** The average with one decimal, or null under 3 reviews. */
export function ratingAverageOf(count: number, sum: number): number | null {
  if (count < RATING_MIN_REVIEWS) return null;
  return Math.round((sum * 10) / count) / 10;
}

/**
 * The card for one partner. A partner that is not VERIFIED_ACTIVE, or whose listing is missing or
 * unpublished, gets the minimal card (handle, country, status) and never any contact data.
 */
export function buildDirectoryItem(
  row: DirectoryProfileRow,
  now: Date,
  /** Given only while reviews are on. */
  reputation?: { paidOnTimePct: number | null }
): DirectoryItem | null {
  const status = resolveDirectoryStatus(row.status, row.contracts, now);
  if (status === null) return null;

  const minimal: DirectoryItem = {
    partnerHandle: row.partnerHandle,
    country: row.country,
    status,
  };
  const listing = row.publicListing;
  if (status !== 'VERIFIED_ACTIVE' || !listing || !listing.isPublished) {
    return minimal;
  }

  const item: DirectoryItem = {
    ...minimal,
    primaryPlatform: row.primaryPlatform,
  };
  const channelUrl = parseHttpsUrl(row.primaryChannelUrl);
  if (channelUrl) item.primaryChannelUrl = channelUrl;
  if (listing.displayName) item.displayName = listing.displayName;
  if (
    listing.publicContactChannel &&
    listing.publicContactHandle &&
    (MESSAGING_CHANNELS as readonly string[]).includes(
      listing.publicContactChannel
    )
  ) {
    item.publicContactChannel = listing.publicContactChannel;
    item.publicContactHandle = listing.publicContactHandle;
  }
  const since = verifiedSinceYearMonth(row.contracts, now);
  if (since) item.verifiedSinceYearMonth = since;
  if (reputation) {
    item.ratingCount = row.ratingCount;
    const average = ratingAverageOf(row.ratingCount, row.ratingSum);
    if (average !== null) item.ratingAverage = average;
    if (reputation.paidOnTimePct !== null) {
      item.paidOnTimePct = reputation.paidOnTimePct;
    }
  }
  return item;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SELLER CARD (shown with a redeem warning)
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export type SellerCard = DirectoryItem & {
  /** Set while reviews are on for a verified, listed seller: the card links to the reviews. */
  hasReviewsPage?: true;
  /** Only for a holder of this seller's genuine code, once the seller is no longer authorized. */
  formerContact?: {
    publicContactChannel: string;
    publicContactHandle: string;
  };
};

/**
 * The directory card for the seller of a code. It is the public card, plus one exception: a buyer
 * who holds a genuine code of a suspended or former reseller still gets the business chat handle
 * of a listing that is still switched on, so they can ask for a refund (agreement v3.4 clause 4.4).
 * The database only lets a listing be published once the reseller's consent is recorded.
 */
export function buildSellerCard(
  row: DirectoryProfileRow,
  now: Date,
  opts: { holdsGenuineCode: boolean }
): SellerCard | null {
  const item = buildDirectoryItem(row, now);
  if (item === null) return null;
  if (!opts.holdsGenuineCode || item.status === 'VERIFIED_ACTIVE') return item;

  const listing = row.publicListing;
  if (
    !listing?.isPublished ||
    !listing.publicContactChannel ||
    !listing.publicContactHandle ||
    !(MESSAGING_CHANNELS as readonly string[]).includes(
      listing.publicContactChannel
    )
  ) {
    return item;
  }
  return {
    ...item,
    formerContact: {
      publicContactChannel: listing.publicContactChannel,
      publicContactHandle: listing.publicContactHandle,
    },
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SEARCH
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Partners a buyer may BROWSE: ACTIVE, a live contract, published listing. */
function browseWhere(
  country: string | undefined,
  now: Date
): Prisma.ResellerProfileWhereInput {
  return {
    status: 'ACTIVE',
    ...(country ? { country } : {}),
    publicListing: { is: { isPublished: true } },
    contracts: {
      some: {
        status: 'ACTIVE',
        startDate: { lte: now },
        endDate: { gt: now },
      },
    },
  };
}

export async function searchDirectory(
  query: DirectoryQuery,
  now: Date = new Date(),
  opts: { reviews?: boolean } = {}
): Promise<DirectoryPage> {
  const reviews = opts.reviews === true;
  const { country, page, pageSize } = query;
  const handleQuery = normalizeHandleQuery(query.q);
  const verifying = handleQuery.length > 0;

  // The exact-handle answer (any post-onboarding status), page 1 first slot.
  const exactRow = verifying
    ? await prisma.resellerProfile.findFirst({
        where: { partnerHandle: handleQuery },
        select: DIRECTORY_PROFILE_SELECT,
      })
    : null;
  const exactCount =
    exactRow && buildDirectoryItem(exactRow, now) !== null ? 1 : 0;

  // Substring matches: published, verified partners only, never the exact one again.
  let where: Prisma.ResellerProfileWhereInput = browseWhere(country, now);
  if (verifying) {
    where =
      handleQuery.length >= DIRECTORY_MIN_SUBSTRING_LENGTH
        ? {
            AND: [
              where,
              { partnerHandle: { not: handleQuery } },
              {
                OR: [
                  { partnerHandle: { contains: handleQuery } },
                  {
                    publicListing: {
                      is: {
                        displayName: {
                          contains: query.q!.replace(/^@+/, '').trim(),
                          mode: 'insensitive',
                        },
                      },
                    },
                  },
                ],
              },
            ],
          }
        : { id: { in: [] } }; // one character: the exact answer only
  }

  // The visible list is [exact?, ...rows]; page N shows indexes [(N-1)*size, N*size).
  const skip = Math.max(0, (page - 1) * pageSize - exactCount);
  const take = page === 1 ? pageSize - exactCount : pageSize;

  const [rowCount, rows] =
    take > 0 && where
      ? await Promise.all([
          prisma.resellerProfile.count({ where }),
          prisma.resellerProfile.findMany({
            where,
            select: DIRECTORY_PROFILE_SELECT,
            orderBy:
              reviews && query.sort === 'rating'
                ? [
                    { ratingRank: 'desc' },
                    { ratingCount: 'desc' },
                    { partnerHandle: 'asc' },
                  ]
                : { partnerHandle: 'asc' },
            skip,
            take,
          }),
        ])
      : [await prisma.resellerProfile.count({ where }), []];

  const shown = [...(exactCount && page === 1 ? [exactRow!] : []), ...rows];
  const shares = reviews
    ? await onTimeShareByHandle(
        shown.map((row) => row.partnerHandle),
        now
      )
    : null;
  const card = (row: DirectoryProfileRow): DirectoryItem | null =>
    buildDirectoryItem(
      row,
      now,
      shares
        ? { paidOnTimePct: shares.get(row.partnerHandle) ?? null }
        : undefined
    );

  const items: DirectoryItem[] = [];
  if (exactCount && page === 1) items.push(card(exactRow!)!);
  for (const row of rows) {
    const item = card(row);
    // A browse row is verified by construction; this only guards a status race between queries.
    if (item && item.status === 'VERIFIED_ACTIVE') items.push(item);
  }

  const total = rowCount + exactCount;
  return {
    mode: verifying ? 'verify' : 'browse',
    items,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** The countries that have at least one browsable partner (the filter dropdown's options). */
export async function listDirectoryCountries(
  now: Date = new Date()
): Promise<string[]> {
  const rows = await prisma.resellerProfile.groupBy({
    by: ['country'],
    where: browseWhere(undefined, now),
    orderBy: { country: 'asc' },
  });
  return rows.map((row) => row.country);
}
