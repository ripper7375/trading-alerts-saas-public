/**
 * The Reseller program report (Milestone 4, design 7.1): `GET /api/admin/resellers/reports/summary`.
 *
 *  - Program financials: wholesale cash received (CONFIRMED settlements, gross of nothing: a refunded
 *    settlement leaves CONFIRMED, so refunds are shown on their own line) against View Bonus payouts
 *    (PAID claims) = Net Program Contribution, all time and for the current UTC month.
 *  - The code conversion funnel (PENDING_PAYMENT -> ACTIVE -> REDEEMED, with REVOKED / EXPIRED).
 *  - The 10:00 ICT activation queue (Milestone 6a): remittances waiting for verification, by batch.
 *  - Four watchlists: unpaid codes past the remittance SLA, approved bonuses due within 2 business
 *    days or overdue (Clause 5.3: 7 business days), contracts ending within 7 days, and Spark /
 *    Partnership Ads codes expiring within 7 days.
 *
 * Money crosses as decimal strings; every sum is added in integer cents. Read-only. No ciphertext
 * column is named here (an ad code's expiry date is enough to know it is on file).
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { centsToUsdString, usdStringToCents } from './bonus-math';
import { addBusinessDaysUtc } from './business-days';
import { getResellerSettings, isResellerReviewsEnabled } from './config';
import { ratingShown } from './trusted';
import { SOURCE_WALLET_MISMATCH } from './usdt';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** An approved bonus is on the watchlist this many business days before it is due. */
export const BONUS_WATCH_BUSINESS_DAYS = 2;
/** Contracts and ad codes are on the watchlist this many days before they end. */
export const EXPIRY_WATCH_DAYS = 7;
const WATCHLIST_LIMIT = 50;
const ACTIVATION_QUEUE_LIMIT = 200;

type DecimalLike = { toString(): string } | null | undefined;

const cents = (value: DecimalLike): number =>
  value === null || value === undefined
    ? 0
    : (usdStringToCents(value.toString()) ?? 0);

export interface ProgramFinancials {
  /** Cash received on CONFIRMED wholesale settlements. */
  wholesaleCashUsd: string;
  /** Cash received on settlements that were refunded afterwards (Clause 4.2): not in the line above. */
  refundedUsd: string;
  /** View Bonuses actually paid (PAID claims). */
  viewBonusPaidUsd: string;
  /** wholesaleCashUsd - viewBonusPaidUsd. */
  netContributionUsd: string;
  /** Approved but not yet paid, a liability (APPROVED claims). */
  viewBonusApprovedUnpaidUsd: string;
}

export interface ResellerReport {
  generatedAt: string;
  financials: { allTime: ProgramFinancials; monthToDate: ProgramFinancials };
  funnel: {
    counts: Record<
      'PENDING_PAYMENT' | 'ACTIVE' | 'REDEEMED' | 'REVOKED' | 'EXPIRED',
      number
    >;
    total: number;
    /** funded (ACTIVE + REDEEMED) as a share of all codes, 0 to 100 with 1 decimal. */
    fundedPct: number;
    /** redeemed as a share of funded codes, 0 to 100 with 1 decimal. */
    redeemedPct: number;
  };
  /** PENDING_VERIFICATION remittances with a batch time, oldest batch first. */
  activationQueue: Array<{
    settlementId: string;
    resellerId: string;
    partnerHandle: string;
    reference: string;
    paymentMethod: string;
    externalTransactionRef: string | null;
    codeCount: number;
    totalUsd: string;
    cutoffBatchDate: string;
    /** The batch time has passed: this one should be checked now. */
    due: boolean;
    sourceWalletMismatch: boolean;
    /** Buyers who registered a code on this payment and wait for it. */
    waitingBuyers: number;
  }>;
  /** Resellers with a raised ceiling whose rating is now under the minimum (flag only, 4.8). */
  raisedBelowRating: Array<{
    resellerId: string;
    partnerHandle: string;
    raisedUnpaidCap: number;
    ratingAverage: number;
    ratingCount: number;
  }>;
  /** Registered codes nobody has paid for yet, longest waiting first. */
  claimedUnpaid: Array<{
    codeId: string;
    resellerId: string;
    partnerHandle: string;
    sequenceLabel: string;
    claimedAt: string;
  }>;
  watchlists: {
    remittance: Array<{
      codeId: string;
      resellerId: string;
      partnerHandle: string;
      sequenceLabel: string;
      soldReportedAt: string;
      slaHours: number;
      deadlineAt: string;
      overdueHours: number;
      overdue: boolean;
    }>;
    bonusPayouts: Array<{
      claimId: string;
      resellerId: string;
      partnerHandle: string;
      calculatedBonusUsd: string | null;
      payoutDueAt: string;
      overdue: boolean;
    }>;
    bonusReviewQueue: { submitted: number; underReview: number };
    contractsExpiring: Array<{
      contractId: string;
      contractNumber: string;
      resellerId: string;
      partnerHandle: string;
      endDate: string;
      daysLeft: number;
    }>;
    adCodesExpiring: Array<{
      videoId: string;
      resellerId: string;
      partnerHandle: string;
      title: string;
      kind: 'SPARK' | 'META_PARTNERSHIP';
      expiresAt: string;
    }>;
  };
}

function financials(input: {
  confirmed: DecimalLike;
  refunded: DecimalLike;
  paid: DecimalLike;
  approved: DecimalLike;
}): ProgramFinancials {
  const cash = cents(input.confirmed);
  const paid = cents(input.paid);
  return {
    wholesaleCashUsd: centsToUsdString(cash),
    refundedUsd: centsToUsdString(cents(input.refunded)),
    viewBonusPaidUsd: centsToUsdString(paid),
    netContributionUsd: centsToUsdString(cash - paid),
    viewBonusApprovedUnpaidUsd: centsToUsdString(cents(input.approved)),
  };
}

const pct = (part: number, whole: number): number =>
  whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10;

/** Nothing is lowered automatically: the admin sees who to look at. Empty while reviews are off. */
async function raisedBelowRatingList(): Promise<
  ResellerReport['raisedBelowRating']
> {
  if (!(await isResellerReviewsEnabled())) return [];
  const [{ settings }, raised] = await Promise.all([
    getResellerSettings(),
    prisma.resellerProfile.findMany({
      where: { raisedUnpaidCap: { not: null }, ratingCount: { gt: 0 } },
      select: {
        id: true,
        partnerHandle: true,
        raisedUnpaidCap: true,
        ratingCount: true,
        ratingSum: true,
      },
      orderBy: { partnerHandle: 'asc' },
    }),
  ]);
  const min = settings.trustedMinRating.value;
  return raised.flatMap((row) =>
    min !== null && row.ratingSum / row.ratingCount < min
      ? [
          {
            resellerId: row.id,
            partnerHandle: row.partnerHandle,
            raisedUnpaidCap: row.raisedUnpaidCap!,
            ratingAverage: ratingShown(row.ratingCount, row.ratingSum)!,
            ratingCount: row.ratingCount,
          },
        ]
      : []
  );
}

export async function buildResellerReport(
  now: Date = new Date()
): Promise<ResellerReport> {
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  );
  const bonusWatchUntil = addBusinessDaysUtc(now, BONUS_WATCH_BUSINESS_DAYS);
  const soon = new Date(now.getTime() + EXPIRY_WATCH_DAYS * DAY_MS);

  const sumConfirmed = (since?: Date) =>
    prisma.resellerSettlement.aggregate({
      where: {
        status: 'CONFIRMED',
        ...(since ? { paidAt: { gte: since } } : {}),
      },
      _sum: { amountReceivedUsd: true },
    });
  const sumRefunded = (since?: Date) =>
    prisma.resellerSettlement.aggregate({
      where: {
        status: 'REFUNDED',
        ...(since ? { refundedAt: { gte: since } } : {}),
      },
      _sum: { amountReceivedUsd: true },
    });
  const sumClaims = (status: 'PAID' | 'APPROVED', since?: Date) =>
    prisma.resellerViewBonusClaim.aggregate({
      where: {
        status,
        ...(since && status === 'PAID' ? { paidAt: { gte: since } } : {}),
      },
      _sum: { calculatedBonusUsd: true },
    });

  const [
    confirmedAll,
    confirmedMtd,
    refundedAll,
    refundedMtd,
    paidAll,
    paidMtd,
    approvedAll,
    codeGroups,
    unpaidCodes,
    approvedClaims,
    submitted,
    underReview,
    endingContracts,
    sparkVideos,
    metaVideos,
    queued,
  ] = await Promise.all([
    sumConfirmed(),
    sumConfirmed(monthStart),
    sumRefunded(),
    sumRefunded(monthStart),
    sumClaims('PAID'),
    sumClaims('PAID', monthStart),
    sumClaims('APPROVED'),
    prisma.resellerCode.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.resellerCode.findMany({
      where: {
        status: 'PENDING_PAYMENT',
        soldReportedAt: { not: null, lte: now },
        contract: { status: 'ACTIVE' },
      },
      orderBy: { soldReportedAt: 'asc' },
      take: 500,
      select: {
        id: true,
        resellerId: true,
        sequenceLabel: true,
        soldReportedAt: true,
        contract: { select: { remittanceSlaHours: true } },
        reseller: { select: { partnerHandle: true } },
      },
    }),
    prisma.resellerViewBonusClaim.findMany({
      where: {
        status: 'APPROVED',
        payoutDueAt: { not: null, lte: bonusWatchUntil },
      },
      orderBy: { payoutDueAt: 'asc' },
      take: WATCHLIST_LIMIT,
      select: {
        id: true,
        resellerId: true,
        calculatedBonusUsd: true,
        payoutDueAt: true,
        reseller: { select: { partnerHandle: true } },
      },
    }),
    prisma.resellerViewBonusClaim.count({ where: { status: 'SUBMITTED' } }),
    prisma.resellerViewBonusClaim.count({ where: { status: 'UNDER_REVIEW' } }),
    prisma.resellerContract.findMany({
      where: { status: 'ACTIVE', endDate: { gt: now, lte: soon } },
      orderBy: { endDate: 'asc' },
      take: WATCHLIST_LIMIT,
      select: {
        id: true,
        contractNumber: true,
        resellerId: true,
        endDate: true,
        reseller: { select: { partnerHandle: true } },
      },
    }),
    prisma.resellerVideoSubmission.findMany({
      where: { sparkAdsExpiresAt: { gt: now, lte: soon } },
      orderBy: { sparkAdsExpiresAt: 'asc' },
      take: WATCHLIST_LIMIT,
      select: {
        id: true,
        resellerId: true,
        title: true,
        sparkAdsExpiresAt: true,
        reseller: { select: { partnerHandle: true } },
      },
    }),
    prisma.resellerVideoSubmission.findMany({
      where: { metaPartnershipExpiresAt: { gt: now, lte: soon } },
      orderBy: { metaPartnershipExpiresAt: 'asc' },
      take: WATCHLIST_LIMIT,
      select: {
        id: true,
        resellerId: true,
        title: true,
        metaPartnershipExpiresAt: true,
        reseller: { select: { partnerHandle: true } },
      },
    }),
    prisma.resellerSettlement.findMany({
      where: {
        status: 'PENDING_VERIFICATION',
        cutoffBatchDate: { not: null },
      },
      orderBy: [{ cutoffBatchDate: 'asc' }, { createdAt: 'asc' }],
      take: ACTIVATION_QUEUE_LIMIT,
      select: {
        id: true,
        resellerId: true,
        reference: true,
        paymentMethod: true,
        externalTransactionRef: true,
        codeCount: true,
        totalAmountUsd: true,
        cutoffBatchDate: true,
        needsReviewReason: true,
        reseller: { select: { partnerHandle: true } },
        // the codes bound to this payment (the relation is named for what confirming does)
        unlockedCodes: {
          where: { claimedByUserId: { not: null } },
          select: { id: true },
        },
      },
    }),
  ]);

  const waiting = await prisma.resellerCode.findMany({
    where: { status: 'PENDING_PAYMENT', claimedByUserId: { not: null } },
    orderBy: { claimedAt: 'asc' },
    take: WATCHLIST_LIMIT,
    select: {
      id: true,
      resellerId: true,
      sequenceLabel: true,
      claimedAt: true,
      reseller: { select: { partnerHandle: true } },
    },
  });

  const counts = {
    PENDING_PAYMENT: 0,
    ACTIVE: 0,
    REDEEMED: 0,
    REVOKED: 0,
    EXPIRED: 0,
  };
  for (const group of codeGroups) {
    if (group.status in counts) {
      counts[group.status as keyof typeof counts] = group._count._all;
    }
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const funded = counts.ACTIVE + counts.REDEEMED;

  const remittance = unpaidCodes
    .flatMap((code) => {
      if (!code.soldReportedAt) return [];
      const deadline = new Date(
        code.soldReportedAt.getTime() +
          code.contract.remittanceSlaHours * HOUR_MS
      );
      if (deadline.getTime() > now.getTime()) return [];
      return [
        {
          codeId: code.id,
          resellerId: code.resellerId,
          partnerHandle: code.reseller.partnerHandle,
          sequenceLabel: code.sequenceLabel,
          soldReportedAt: code.soldReportedAt.toISOString(),
          slaHours: code.contract.remittanceSlaHours,
          deadlineAt: deadline.toISOString(),
          overdueHours: Math.floor(
            (now.getTime() - deadline.getTime()) / HOUR_MS
          ),
          overdue: true as const,
        },
      ];
    })
    .slice(0, WATCHLIST_LIMIT);

  const raisedBelowRating = await raisedBelowRatingList();

  return {
    generatedAt: now.toISOString(),
    raisedBelowRating,
    financials: {
      allTime: financials({
        confirmed: confirmedAll._sum.amountReceivedUsd,
        refunded: refundedAll._sum.amountReceivedUsd,
        paid: paidAll._sum.calculatedBonusUsd,
        approved: approvedAll._sum.calculatedBonusUsd,
      }),
      monthToDate: financials({
        confirmed: confirmedMtd._sum.amountReceivedUsd,
        refunded: refundedMtd._sum.amountReceivedUsd,
        paid: paidMtd._sum.calculatedBonusUsd,
        approved: approvedAll._sum.calculatedBonusUsd,
      }),
    },
    funnel: {
      counts,
      total,
      fundedPct: pct(funded, total),
      redeemedPct: pct(counts.REDEEMED, funded),
    },
    activationQueue: queued.flatMap((row) =>
      row.cutoffBatchDate
        ? [
            {
              settlementId: row.id,
              resellerId: row.resellerId,
              partnerHandle: row.reseller.partnerHandle,
              reference: row.reference,
              paymentMethod: row.paymentMethod,
              externalTransactionRef: row.externalTransactionRef,
              codeCount: row.codeCount,
              totalUsd: row.totalAmountUsd.toString(),
              cutoffBatchDate: row.cutoffBatchDate.toISOString(),
              due: row.cutoffBatchDate.getTime() <= now.getTime(),
              sourceWalletMismatch:
                row.needsReviewReason === SOURCE_WALLET_MISMATCH,
              waitingBuyers: row.unlockedCodes?.length ?? 0,
            },
          ]
        : []
    ),
    claimedUnpaid: waiting.flatMap((code) =>
      code.claimedAt
        ? [
            {
              codeId: code.id,
              resellerId: code.resellerId,
              partnerHandle: code.reseller.partnerHandle,
              sequenceLabel: code.sequenceLabel,
              claimedAt: code.claimedAt.toISOString(),
            },
          ]
        : []
    ),
    watchlists: {
      remittance,
      bonusPayouts: approvedClaims.flatMap((claim) =>
        claim.payoutDueAt
          ? [
              {
                claimId: claim.id,
                resellerId: claim.resellerId,
                partnerHandle: claim.reseller.partnerHandle,
                calculatedBonusUsd:
                  claim.calculatedBonusUsd?.toString() ?? null,
                payoutDueAt: claim.payoutDueAt.toISOString(),
                overdue: claim.payoutDueAt.getTime() <= now.getTime(),
              },
            ]
          : []
      ),
      bonusReviewQueue: { submitted, underReview },
      contractsExpiring: endingContracts.map((contract) => ({
        contractId: contract.id,
        contractNumber: contract.contractNumber,
        resellerId: contract.resellerId,
        partnerHandle: contract.reseller.partnerHandle,
        endDate: contract.endDate.toISOString(),
        daysLeft: Math.ceil(
          (contract.endDate.getTime() - now.getTime()) / DAY_MS
        ),
      })),
      adCodesExpiring: [
        ...sparkVideos.flatMap((video) =>
          video.sparkAdsExpiresAt
            ? [
                {
                  videoId: video.id,
                  resellerId: video.resellerId,
                  partnerHandle: video.reseller.partnerHandle,
                  title: video.title,
                  kind: 'SPARK' as const,
                  expiresAt: video.sparkAdsExpiresAt.toISOString(),
                },
              ]
            : []
        ),
        ...metaVideos.flatMap((video) =>
          video.metaPartnershipExpiresAt
            ? [
                {
                  videoId: video.id,
                  resellerId: video.resellerId,
                  partnerHandle: video.reseller.partnerHandle,
                  title: video.title,
                  kind: 'META_PARTNERSHIP' as const,
                  expiresAt: video.metaPartnershipExpiresAt.toISOString(),
                },
              ]
            : []
        ),
      ].sort((a, b) => a.expiresAt.localeCompare(b.expiresAt)),
    },
  };
}
