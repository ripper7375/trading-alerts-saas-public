/**
 * The reseller's own dashboard (Milestone 5, design 7.1 `GET /api/reseller/dashboard`).
 *
 * Everything is scoped by the `resellerId` that `requireReseller()` derived from the session; this
 * module has no other entry point. The DTOs are written for the partner, not borrowed from the admin
 * console, so they cannot leak what only an admin sees:
 *  - the code DTO is ANONYMIZED: id, sequence label, status, the code itself only while it is
 *    PENDING_PAYMENT or ACTIVE, and the redemption DATE. Never the redeemer's user id, country,
 *    email, name or subscription;
 *  - ciphertext columns are never selected (a video shows `hasSparkAdsCode` / expiry only);
 *  - admin identities (`reviewedBy`, `verifiedBy`, `paidBy`), R2 keys, hashes and internal notes
 *    are left out;
 *  - the contract block carries the partner's OWN contracted terms, under neutral field names
 *    (`codePriceUsd`, ...), so the wholesale-figure guard on `app/` and `components/` stays strict.
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { claimWindow, stringList } from './bonus-terms';
import {
  isResellerClaimEnabled,
  isResellerReviewsEnabled,
  isResellerStripeCheckoutEnabled,
} from './config';
import {
  RESELLER_BONUS_CLAIM_SELECT,
  RESELLER_VIDEO_SELECT,
  serializeResellerBonusClaim,
  serializeResellerVideo,
} from './serializers';
import type { ResellerContext } from './guard';
import { SOURCE_WALLET_MISMATCH } from './usdt';

const DAY_MS = 86_400_000;
const CODE_LIST_LIMIT = 300;
const SETTLEMENT_LIST_LIMIT = 50;
const VIDEO_LIST_LIMIT = 100;

/** Statuses in which the reseller may see (and copy) the code itself. */
const CODE_VISIBLE_STATUSES = ['PENDING_PAYMENT', 'ACTIVE'] as const;

export interface PortalCodeDto {
  id: string;
  sequenceLabel: string;
  status: string;
  /** null once the code is REDEEMED, REVOKED or EXPIRED. */
  code: string | null;
  redeemedAt: string | null;
  pendingExpiresAt: string;
  /** The checkout this code is bound to, while one is open. */
  settlementId: string | null;
  unlockedAt: string | null;
  /** When the reseller reported the sale (the remittance-SLA anchor); null until reported. */
  soldReportedAt: string | null;
  /** Since when a buyer who registered this code has been waiting; never who. */
  customerWaitingSince: string | null;
}

export function serializePortalCode(row: {
  id: string;
  sequenceLabel: string;
  status: string;
  code: string;
  redeemedAt: Date | null;
  pendingExpiresAt: Date;
  settlementId: string | null;
  unlockedAt: Date | null;
  soldReportedAt: Date | null;
  claimedAt?: Date | null;
}): PortalCodeDto {
  return {
    id: row.id,
    sequenceLabel: row.sequenceLabel,
    status: row.status,
    code: (CODE_VISIBLE_STATUSES as readonly string[]).includes(row.status)
      ? row.code
      : null,
    redeemedAt: row.redeemedAt ? row.redeemedAt.toISOString() : null,
    pendingExpiresAt: row.pendingExpiresAt.toISOString(),
    settlementId: row.settlementId,
    unlockedAt: row.unlockedAt ? row.unlockedAt.toISOString() : null,
    soldReportedAt: row.soldReportedAt
      ? row.soldReportedAt.toISOString()
      : null,
    // the two statuses in which the code still waits to be used
    customerWaitingSince:
      row.claimedAt &&
      (CODE_VISIBLE_STATUSES as readonly string[]).includes(row.status)
        ? row.claimedAt.toISOString()
        : null,
  };
}

type VideoDto = ReturnType<typeof serializeResellerVideo>;

/** What the claim rules need to know about one video's contract and earlier claims. */
export interface PortalVideoBonus {
  windowDays: number | null;
  graceDays: number | null;
  /** The contract's cap on bonus videos is used up. */
  capReached: boolean;
  /** The evidence this video's contract asks for (View Bonus v2 M2). */
  evidenceMode: string | null;
  priorClaims: ReadonlyArray<{ status: string; reviewedAt: Date | null }>;
}

/** The video as its owner sees it: no admin identity, no internal ids. */
export function serializePortalVideo(
  dto: VideoDto,
  bonus: PortalVideoBonus,
  now: Date
) {
  const publishedAt = dto.publishedAt ? new Date(dto.publishedAt) : null;
  const period =
    publishedAt && bonus.windowDays !== null
      ? claimWindow({
          publishedAt,
          windowDays: bonus.windowDays,
          graceDays: bonus.graceDays,
          priorClaims: bonus.priorClaims,
        })
      : null;
  const hasOpenClaim = bonus.priorClaims.some((c) => c.status !== 'REJECTED');
  return {
    id: dto.id,
    platform: dto.platform,
    title: dto.title,
    captionText: dto.captionText,
    draftUrl: dto.draftUrl,
    publishedUrl: dto.publishedUrl,
    publishedAt: dto.publishedAt,
    status: dto.status,
    prePublishApproved: dto.prePublishApproved,
    checks: {
      educationalFraming: dto.checkEducationalFraming,
      noProfitGuarantee: dto.checkNoProfitGuarantee,
      noExactSlCalls: dto.checkNoExactSlCalls,
      noFakeBalancesOrAi: dto.checkNoFakeBalancesOrAi,
      commercialDisclosed: dto.checkCommercialDisclosed,
      age18PlusTargeted: dto.checkAge18PlusTargeted,
      utmLinkPlaced: dto.checkUtmLinkPlaced,
    },
    reviewedAt: dto.reviewedAt,
    reviewNotes: dto.reviewNotes,
    hasSparkAdsCode: dto.hasSparkAdsCode,
    sparkAdsExpiresAt: dto.sparkAdsExpiresAt,
    hasMetaPartnershipCode: dto.hasMetaPartnershipCode,
    metaPartnershipExpiresAt: dto.metaPartnershipExpiresAt,
    createdAt: dto.createdAt,
    claimOpensAt: period ? period.opensAt.toISOString() : null,
    claimEvidenceMode: bonus.evidenceMode,
    /** null = the contract sets no claim deadline. */
    claimClosesAt: period?.closesAt ? period.closesAt.toISOString() : null,
    canClaimBonus:
      dto.status === 'PUBLISHED' &&
      dto.prePublishApproved &&
      period !== null &&
      period.opensAt.getTime() <= now.getTime() &&
      (period.closesAt === null ||
        now.getTime() <= period.closesAt.getTime()) &&
      !hasOpenClaim &&
      !bonus.capReached,
  };
}

type ClaimDto = ReturnType<typeof serializeResellerBonusClaim>;

export type PortalVideoDto = ReturnType<typeof serializePortalVideo>;
export type PortalClaimDto = ReturnType<typeof serializePortalClaim>;
export interface PortalSettlementDto {
  id: string;
  reference: string;
  paymentMethod: string;
  status: string;
  codeCount: number;
  totalUsd: string;
  hasSlip: boolean;
  /** The 10:00 ICT activation batch of a bank or USDT remittance. */
  cutoffBatchDate: string | null;
  /** The declared sending wallet differs from the registered one; an admin will check. */
  sourceWalletMismatch: boolean;
  paidAt: string | null;
  createdAt: string;
}

export function serializePortalClaim(dto: ClaimDto) {
  return {
    id: dto.id,
    videoSubmissionId: dto.videoSubmissionId,
    videoTitle: dto.videoTitle,
    videoPlatform: dto.videoPlatform,
    analyticsCapturedAt: dto.analyticsCapturedAt,
    evidenceType: dto.evidenceType,
    reportedOrganicViews: dto.reportedOrganicViews,
    verifiedOrganicViews: dto.verifiedOrganicViews,
    calculatedBonusUsd: dto.calculatedBonusUsd,
    status: dto.status,
    rejectReason: dto.rejectReason,
    payoutDueAt: dto.payoutDueAt,
    payoutMethod: dto.payoutMethod,
    payoutReference: dto.payoutReference,
    paidAt: dto.paidAt,
    createdAt: dto.createdAt,
  };
}

export async function buildResellerDashboard(
  context: ResellerContext,
  now: Date = new Date()
) {
  const { reseller } = context;
  const resellerId = reseller.id;

  const [
    contractRow,
    grouped,
    codeRows,
    settlementRows,
    videoRows,
    claimRows,
    waitingCustomers,
    openProblemCases,
  ] = await Promise.all([
    // the live contract if there is one, else the latest by start date
    prisma.resellerContract.findFirst({
      where: { resellerId, status: { in: ['ACTIVE', 'SCHEDULED'] } },
      orderBy: [{ status: 'asc' }, { startDate: 'desc' }],
    }),
    prisma.resellerCode.groupBy({
      by: ['status'],
      where: { resellerId },
      _count: { _all: true },
    }),
    prisma.resellerCode.findMany({
      where: { resellerId },
      orderBy: { createdAt: 'desc' },
      take: CODE_LIST_LIMIT,
      select: {
        id: true,
        sequenceLabel: true,
        status: true,
        code: true,
        redeemedAt: true,
        pendingExpiresAt: true,
        settlementId: true,
        unlockedAt: true,
        soldReportedAt: true,
        claimedAt: true,
      },
    }),
    prisma.resellerSettlement.findMany({
      where: { resellerId },
      orderBy: { createdAt: 'desc' },
      take: SETTLEMENT_LIST_LIMIT,
      select: {
        id: true,
        reference: true,
        paymentMethod: true,
        status: true,
        codeCount: true,
        totalAmountUsd: true,
        proofSlipKey: true,
        cutoffBatchDate: true,
        needsReviewReason: true,
        paidAt: true,
        createdAt: true,
      },
    }),
    prisma.resellerVideoSubmission.findMany({
      where: { resellerId },
      orderBy: { createdAt: 'desc' },
      take: VIDEO_LIST_LIMIT,
      select: RESELLER_VIDEO_SELECT,
    }),
    prisma.resellerViewBonusClaim.findMany({
      where: { resellerId },
      orderBy: { createdAt: 'desc' },
      take: VIDEO_LIST_LIMIT,
      select: RESELLER_BONUS_CLAIM_SELECT,
    }),
    prisma.resellerCode.count({
      where: {
        resellerId,
        claimedByUserId: { not: null },
        status: { in: [...CODE_VISIBLE_STATUSES] },
      },
    }),
    // How many buyers have an open problem with a code of theirs: a count, never who.
    prisma.resellerProblemCase.count({
      where: { resellerId, status: { in: ['OPEN', 'APPEALED'] } },
    }),
  ]);

  const counts: Record<string, number> = {
    PENDING_PAYMENT: 0,
    ACTIVE: 0,
    REDEEMED: 0,
    REVOKED: 0,
    EXPIRED: 0,
  };
  for (const row of grouped) counts[row.status] = row._count._all;

  // non-rejected claims per contract: what the bonus-video cap counts
  const usedByContract = new Map<string, number>(
    (
      await prisma.resellerViewBonusClaim.groupBy({
        by: ['contractId'],
        where: { resellerId, status: { not: 'REJECTED' } },
        _count: { _all: true },
      })
    ).map((row) => [row.contractId, row._count._all])
  );

  const contract = contractRow
    ? {
        contractNumber: contractRow.contractNumber,
        status: contractRow.status,
        startDate: contractRow.startDate.toISOString(),
        endDate: contractRow.endDate.toISOString(),
        daysRemaining: Math.max(
          0,
          Math.ceil((contractRow.endDate.getTime() - now.getTime()) / DAY_MS)
        ),
        codeDurationDays: contractRow.codeDurationDays,
        // the partner's own contracted price per code (never another reseller's, never a default)
        codePriceUsd: contractRow.wholesalePriceUsd.toString(),
        maxUnpaidCodes: contractRow.maxUnpaidCodes,
        remittanceSlaHours: contractRow.remittanceSlaHours,
        bonusRatePer1kUsd: contractRow.viewBonusRatePer1kUsd.toString(),
        bonusCapUsd: contractRow.viewBonusCapUsd.toString(),
        bonusWindowDays: contractRow.viewBonusWindowDays,
        minGeoSharePct: contractRow.minGeoSharePct.toString(),
        allowedPlatforms: stringList(contractRow.allowedPlatforms),
        bonusGeoMode: contractRow.bonusGeoMode,
        bonusGeoPlatforms: stringList(contractRow.bonusGeoPlatforms),
        bonusGraceDays: contractRow.viewBonusGraceDays,
        maxBonusVideos: contractRow.maxBonusVideosPerContract,
        bonusVideosUsed: usedByContract.get(contractRow.id) ?? 0,
        eligibleCountries: Array.isArray(contractRow.eligibleCountries)
          ? (contractRow.eligibleCountries as unknown[]).filter(
              (c): c is string => typeof c === 'string'
            )
          : [],
        terminationEffectiveAt: contractRow.terminationEffectiveAt
          ? contractRow.terminationEffectiveAt.toISOString()
          : null,
      }
    : null;

  const videoContracts = await prisma.resellerContract.findMany({
    where: { id: { in: [...new Set(videoRows.map((v) => v.contractId))] } },
    select: {
      id: true,
      viewBonusWindowDays: true,
      viewBonusGraceDays: true,
      maxBonusVideosPerContract: true,
      bonusEvidenceMode: true,
    },
  });
  const termsByContract = new Map(videoContracts.map((c) => [c.id, c]));
  const videoBonus = (row: {
    id: string;
    contractId: string;
  }): PortalVideoBonus => {
    const terms = termsByContract.get(row.contractId);
    const max = terms?.maxBonusVideosPerContract ?? null;
    return {
      windowDays: terms?.viewBonusWindowDays ?? null,
      graceDays: terms?.viewBonusGraceDays ?? null,
      evidenceMode: terms?.bonusEvidenceMode ?? null,
      capReached:
        max !== null && (usedByContract.get(row.contractId) ?? 0) >= max,
      priorClaims: claimRows.filter((c) => c.videoSubmissionId === row.id),
    };
  };

  return {
    reseller: {
      partnerHandle: reseller.partnerHandle,
      status: reseller.status,
      complianceStrikes: reseller.complianceStrikes,
      taxDocStatus: reseller.taxDocStatus,
      utmUrl: reseller.utmUrl,
      registeredTronWallet: reseller.registeredTronWallet ?? null,
    },
    contract,
    inventory: {
      pendingPayment: counts['PENDING_PAYMENT'] ?? 0,
      active: counts['ACTIVE'] ?? 0,
      redeemed: counts['REDEEMED'] ?? 0,
      revoked: counts['REVOKED'] ?? 0,
      expired: counts['EXPIRED'] ?? 0,
      waitingCustomers,
      openProblemCases,
    },
    canPayByCard:
      contract?.status === 'ACTIVE' && (counts['PENDING_PAYMENT'] ?? 0) > 0,
    stripeCheckoutEnabled: await isResellerStripeCheckoutEnabled(),
    /** Buyers may register an unpaid code, so it may be handed over before payment. */
    claimsEnabled: await isResellerClaimEnabled(),
    /** Ratings and reviews are on: the portal offers its Reviews tab. */
    reviewsEnabled: await isResellerReviewsEnabled(),
    codes: codeRows.map(serializePortalCode),
    settlements: settlementRows.map(
      (row): PortalSettlementDto => ({
        id: row.id,
        reference: row.reference,
        paymentMethod: row.paymentMethod,
        status: row.status,
        codeCount: row.codeCount,
        totalUsd: row.totalAmountUsd.toString(),
        hasSlip: row.proofSlipKey !== null,
        cutoffBatchDate: row.cutoffBatchDate
          ? row.cutoffBatchDate.toISOString()
          : null,
        sourceWalletMismatch: row.needsReviewReason === SOURCE_WALLET_MISMATCH,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      })
    ),
    videos: videoRows.map((row) =>
      serializePortalVideo(serializeResellerVideo(row), videoBonus(row), now)
    ),
    bonusClaims: claimRows.map((row) =>
      serializePortalClaim(serializeResellerBonusClaim(row))
    ),
  };
}

export type ResellerDashboardDto = Awaited<
  ReturnType<typeof buildResellerDashboard>
>;
