/**
 * Safe DTO serializers for the Reseller admin console (Milestone 3, C-11, C-14).
 *
 * The one place that may read the ciphertext columns of `ResellerProfile`
 * (`payoutDetailsEncrypted`, `taxIdEncrypted`): it opens them only to build a MASKED display
 * string, and never copies them (or an object key, or a spread of the row) into a response.
 * Milestone 4 adds the Spark Ads / Partnership Ads columns of `ResellerVideoSubmission`
 * (`sparkAdsAuthCodeEncrypted`, `metaPartnershipCodeEncrypted`): the video DTO carries only the
 * booleans `hasSparkAdsCode` / `hasMetaPartnershipCode` and the expiry timestamps, and the
 * Day-30 claim DTO carries `hasScreenshot`, never the R2 key. `video-ops.ts` is the only other
 * file that names the ad-code columns (it encrypts into them and reveals one on an explicit,
 * audited request), and `retention.ts` nulls them after expiry.
 * `__tests__/lib/reseller/confidentiality-guard.test.ts` fails if any other file under `app/`,
 * `lib/` or `components/` names those columns, and these tests prove the DTOs hold none.
 *
 * Money crosses as decimal strings (Decimal(10,2)); dates as ISO strings; private R2 keys become
 * booleans (`hasSlip`, `hasSignedDocument`): the browser is never told where an object lives.
 */

import { decryptPaymentDetails } from '@/lib/affiliate/payment-details-crypto';

import { stringList } from './bonus-terms';
import {
  formatScheduleASummary,
  type ScheduleASummaryLine,
  type ScheduleATerms,
} from './agreement-template';

/** The `select` that loads a profile for a DTO. Routes pass it; they never name a ciphertext. */
export const RESELLER_PROFILE_SELECT = {
  id: true,
  userId: true,
  partnerHandle: true,
  nextCodeSequence: true,
  fullLegalName: true,
  entityName: true,
  country: true,
  primaryChannelUrl: true,
  primaryPlatform: true,
  contactEmail: true,
  messagingChannel: true,
  messagingHandle: true,
  utmUrl: true,
  payoutMethod: true,
  payoutDetailsEncrypted: true,
  payoutDetailsUpdatedAt: true,
  registeredTronWallet: true,
  payoutWalletTrc20: true,
  taxDocStatus: true,
  taxIdEncrypted: true,
  taxDocKey: true,
  status: true,
  complianceStrikes: true,
  raisedUnpaidCap: true,
  suspendedAt: true,
  suspensionReason: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const;

type DecimalLike = { toString(): string };

export interface ResellerProfileRow {
  id: string;
  userId: string;
  partnerHandle: string;
  nextCodeSequence: number;
  fullLegalName: string;
  entityName: string | null;
  country: string;
  primaryChannelUrl: string;
  primaryPlatform: string;
  contactEmail: string;
  messagingChannel: string;
  messagingHandle: string;
  utmUrl: string;
  payoutMethod: string;
  payoutDetailsEncrypted: string | null;
  payoutDetailsUpdatedAt: Date | null;
  registeredTronWallet?: string | null;
  payoutWalletTrc20?: string | null;
  taxDocStatus: string;
  taxIdEncrypted: string | null;
  taxDocKey: string | null;
  status: string;
  complianceStrikes: number;
  raisedUnpaidCap?: number | null;
  suspendedAt: Date | null;
  suspensionReason: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ResellerProfileDto {
  id: string;
  userId: string;
  partnerHandle: string;
  nextCodeSequence: number;
  fullLegalName: string;
  entityName: string | null;
  country: string;
  primaryChannelUrl: string;
  primaryPlatform: string;
  contactEmail: string;
  messagingChannel: string;
  messagingHandle: string;
  utmUrl: string;
  payoutMethod: string;
  /** Masked, e.g. `c***@g***.com`; null when no payout details are on file. */
  payoutDetailsMasked: string | null;
  payoutDetailsUpdatedAt: string | null;
  /** TRC-20 wallets: public chain addresses, shown to the admin in full. */
  registeredTronWallet: string | null;
  payoutWalletTrc20: string | null;
  taxDocStatus: string;
  /** Masked, e.g. `••••1234`; null when no tax id is on file. */
  taxIdMasked: string | null;
  hasTaxDocument: boolean;
  status: string;
  complianceStrikes: number;
  raisedUnpaidCap: number | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const money = (d: DecimalLike | null): string | null =>
  d === null ? null : d.toString();

/** `creator@gmail.com` -> `c***@g***.com`; anything else -> `••••` + last 4 characters. */
export function maskAccount(value: string): string {
  const text = value.trim();
  const at = text.indexOf('@');
  if (at > 0 && at < text.length - 1) {
    const local = text.slice(0, at);
    const domain = text.slice(at + 1);
    const dot = domain.lastIndexOf('.');
    const host = dot > 0 ? domain.slice(0, dot) : domain;
    const tld = dot > 0 ? domain.slice(dot) : '';
    return `${local.charAt(0)}***@${host.charAt(0)}***${tld}`;
  }
  return text.length <= 4 ? '••••' : `••••${text.slice(-4)}`;
}

/** The masked display of one encrypted JSON blob (`{ account }` or `{ taxId }`), never the value. */
function maskedFromCiphertext(
  blob: string | null,
  field: 'account' | 'taxId'
): string | null {
  if (blob === null) return null;
  try {
    const value = decryptPaymentDetails(blob);
    const inner =
      value !== null && typeof value === 'object'
        ? (value as Record<string, unknown>)[field]
        : undefined;
    return typeof inner === 'string' && inner.length > 0
      ? maskAccount(inner)
      : '••••';
  } catch {
    // unreadable (wrong key, tampered): say that something is on file, show nothing of it
    return '••••';
  }
}

export function serializeResellerProfile(
  row: ResellerProfileRow
): ResellerProfileDto {
  return {
    id: row.id,
    userId: row.userId,
    partnerHandle: row.partnerHandle,
    nextCodeSequence: row.nextCodeSequence,
    fullLegalName: row.fullLegalName,
    entityName: row.entityName,
    country: row.country,
    primaryChannelUrl: row.primaryChannelUrl,
    primaryPlatform: row.primaryPlatform,
    contactEmail: row.contactEmail,
    messagingChannel: row.messagingChannel,
    messagingHandle: row.messagingHandle,
    utmUrl: row.utmUrl,
    payoutMethod: row.payoutMethod,
    payoutDetailsMasked: maskedFromCiphertext(
      row.payoutDetailsEncrypted,
      'account'
    ),
    payoutDetailsUpdatedAt: iso(row.payoutDetailsUpdatedAt),
    registeredTronWallet: row.registeredTronWallet ?? null,
    payoutWalletTrc20: row.payoutWalletTrc20 ?? null,
    taxDocStatus: row.taxDocStatus,
    taxIdMasked: maskedFromCiphertext(row.taxIdEncrypted, 'taxId'),
    hasTaxDocument: row.taxDocKey !== null,
    status: row.status,
    complianceStrikes: row.complianceStrikes,
    raisedUnpaidCap: row.raisedUnpaidCap ?? null,
    suspendedAt: iso(row.suspendedAt),
    suspensionReason: row.suspensionReason,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// ─── contract ────────────────────────────────────────────────────────────────

export interface ResellerContractRow {
  id: string;
  contractNumber: string;
  resellerId: string;
  startDate: Date;
  endDate: Date;
  status: string;
  pricingMode: string;
  wholesalePriceUsd: DecimalLike;
  retailPriceUsd: DecimalLike;
  codeDurationDays: number;
  initialBatchSize: number;
  maxUnpaidCodes: number;
  pendingCodeTtlDays: number;
  remittanceSlaHours: number;
  viewBonusRatePer1kUsd: DecimalLike;
  viewBonusCapUsd: DecimalLike;
  viewBonusWindowDays: number;
  minGeoSharePct: DecimalLike;
  eligibleCountries: unknown;
  governingJurisdiction: string;
  localCourtVenue: string;
  allowedPlatforms: unknown;
  bonusGeoMode: string;
  bonusGeoPlatforms: unknown;
  viewBonusGraceDays: number | null;
  maxBonusVideosPerContract: number | null;
  bonusPayoutTerms: string;
  bonusEvidenceMode: string;
  bonusMinPayoutUsd: DecimalLike;
  agreementTemplateVersion: string;
  agreementLanguage: string;
  scheduleASha256: string;
  signerName: string | null;
  signerEmail: string | null;
  signedAt: Date | null;
  signedDocumentKey: string | null;
  compProGrantedAt: Date | null;
  compProRevokedAt: Date | null;
  renewedFromContractId: string | null;
  addendumRef: string | null;
  activatedAt: Date | null;
  terminationNoticeAt: Date | null;
  terminationEffectiveAt: Date | null;
  terminatingParty: string | null;
  terminatedAt: Date | null;
  terminationReason: string | null;
  createdAt: Date;
}

/**
 * The plain-text Schedule A summary the admin checks before activating (what the signer is bound
 * to). A row whose figures Schedule A refuses yields an empty summary rather than breaking the page.
 */
function scheduleASummaryOf(row: ResellerContractRow): ScheduleASummaryLine[] {
  try {
    return formatScheduleASummary({
      agreementTemplateVersion: row.agreementTemplateVersion,
      agreementLanguage:
        row.agreementLanguage as ScheduleATerms['agreementLanguage'],
      pricingMode: 'CONTRACT_LOCKED',
      startDate: row.startDate,
      endDate: row.endDate,
      wholesalePriceUsd: row.wholesalePriceUsd.toString(),
      retailPriceUsd: row.retailPriceUsd.toString(),
      codeDurationDays: row.codeDurationDays,
      initialBatchSize: row.initialBatchSize,
      maxUnpaidCodes: row.maxUnpaidCodes,
      pendingCodeTtlDays: row.pendingCodeTtlDays,
      remittanceSlaHours: row.remittanceSlaHours,
      viewBonusRatePer1kUsd: row.viewBonusRatePer1kUsd.toString(),
      viewBonusCapUsd: row.viewBonusCapUsd.toString(),
      viewBonusWindowDays: row.viewBonusWindowDays,
      minGeoSharePct: row.minGeoSharePct.toString(),
      eligibleCountries: Array.isArray(row.eligibleCountries)
        ? (row.eligibleCountries as unknown[]).filter(
            (c): c is string => typeof c === 'string'
          )
        : [],
      governingJurisdiction: row.governingJurisdiction,
      localCourtVenue: row.localCourtVenue,
      allowedPlatforms: stringList(row.allowedPlatforms),
      bonusGeoMode: row.bonusGeoMode,
      bonusGeoPlatforms: stringList(row.bonusGeoPlatforms),
      viewBonusGraceDays: row.viewBonusGraceDays,
      maxBonusVideosPerContract: row.maxBonusVideosPerContract,
      bonusPayoutTerms: row.bonusPayoutTerms,
      bonusEvidenceMode: row.bonusEvidenceMode,
      bonusMinPayoutUsd: row.bonusMinPayoutUsd?.toString(),
    });
  } catch {
    return [];
  }
}

export function serializeResellerContract(row: ResellerContractRow) {
  return {
    id: row.id,
    contractNumber: row.contractNumber,
    resellerId: row.resellerId,
    startDate: row.startDate.toISOString(),
    endDate: row.endDate.toISOString(),
    status: row.status,
    pricingMode: row.pricingMode,
    wholesalePriceUsd: money(row.wholesalePriceUsd),
    retailPriceUsd: money(row.retailPriceUsd),
    codeDurationDays: row.codeDurationDays,
    initialBatchSize: row.initialBatchSize,
    maxUnpaidCodes: row.maxUnpaidCodes,
    pendingCodeTtlDays: row.pendingCodeTtlDays,
    remittanceSlaHours: row.remittanceSlaHours,
    viewBonusRatePer1kUsd: money(row.viewBonusRatePer1kUsd),
    viewBonusCapUsd: money(row.viewBonusCapUsd),
    viewBonusWindowDays: row.viewBonusWindowDays,
    minGeoSharePct: money(row.minGeoSharePct),
    eligibleCountries: Array.isArray(row.eligibleCountries)
      ? (row.eligibleCountries as unknown[]).filter(
          (c): c is string => typeof c === 'string'
        )
      : [],
    governingJurisdiction: row.governingJurisdiction,
    localCourtVenue: row.localCourtVenue,
    allowedPlatforms: stringList(row.allowedPlatforms),
    bonusGeoMode: row.bonusGeoMode,
    bonusGeoPlatforms: stringList(row.bonusGeoPlatforms),
    viewBonusGraceDays: row.viewBonusGraceDays,
    maxBonusVideosPerContract: row.maxBonusVideosPerContract,
    bonusPayoutTerms: row.bonusPayoutTerms,
    bonusEvidenceMode: row.bonusEvidenceMode,
    bonusMinPayoutUsd: money(row.bonusMinPayoutUsd ?? null),
    agreementTemplateVersion: row.agreementTemplateVersion,
    agreementLanguage: row.agreementLanguage,
    scheduleASha256: row.scheduleASha256,
    scheduleASummary: scheduleASummaryOf(row),
    signerName: row.signerName,
    signerEmail: row.signerEmail,
    signedAt: iso(row.signedAt),
    hasSignedDocument: row.signedDocumentKey !== null,
    compProGrantedAt: iso(row.compProGrantedAt),
    compProRevokedAt: iso(row.compProRevokedAt),
    renewedFromContractId: row.renewedFromContractId,
    addendumRef: row.addendumRef,
    activatedAt: iso(row.activatedAt),
    terminationNoticeAt: iso(row.terminationNoticeAt),
    terminationEffectiveAt: iso(row.terminationEffectiveAt),
    terminatingParty: row.terminatingParty,
    terminatedAt: iso(row.terminatedAt),
    terminationReason: row.terminationReason,
    createdAt: row.createdAt.toISOString(),
  };
}

// ─── code ────────────────────────────────────────────────────────────────────

export interface ResellerCodeRow {
  id: string;
  code: string;
  sequenceLabel: string;
  contractId: string;
  batchId: string;
  status: string;
  durationDays: number;
  pendingExpiresAt: Date;
  soldReportedAt: Date | null;
  settlementId: string | null;
  unlockedAt: Date | null;
  redeemedAt: Date | null;
  redeemerCountry: string | null;
  revokedAt: Date | null;
  revokeReason: string | null;
  expiredAt: Date | null;
  createdAt: Date;
  /** When a buyer registered the code (claim on redeem). */
  claimedAt?: Date | null;
}

/** The admin sees the full code (it is the stock he hands over); no redeemer identity ever. */
export function serializeResellerCode(row: ResellerCodeRow) {
  return {
    id: row.id,
    code: row.code,
    sequenceLabel: row.sequenceLabel,
    contractId: row.contractId,
    batchId: row.batchId,
    status: row.status,
    durationDays: row.durationDays,
    pendingExpiresAt: row.pendingExpiresAt.toISOString(),
    soldReportedAt: iso(row.soldReportedAt),
    settlementId: row.settlementId,
    unlockedAt: iso(row.unlockedAt),
    redeemedAt: iso(row.redeemedAt),
    redeemerCountry: row.redeemerCountry,
    revokedAt: iso(row.revokedAt),
    revokeReason: row.revokeReason,
    expiredAt: iso(row.expiredAt),
    createdAt: row.createdAt.toISOString(),
    claimedAt: iso(row.claimedAt ?? null),
  };
}

// ─── settlement ──────────────────────────────────────────────────────────────

export interface ResellerSettlementRow {
  id: string;
  reference: string;
  resellerId: string;
  contractId: string;
  paymentMethod: string;
  externalTransactionRef: string | null;
  cryptoNetwork?: string | null;
  txSourceAddress?: string | null;
  valueThb?: DecimalLike | null;
  cutoffBatchDate?: Date | null;
  codeCount: number;
  unitWholesalePriceUsd: DecimalLike;
  totalAmountUsd: DecimalLike;
  currency: string;
  priceSource: string;
  amountReceivedUsd: DecimalLike | null;
  receivedCurrency: string | null;
  status: string;
  needsReviewReason: string | null;
  proofSlipKey: string | null;
  proofSlipSha256: string | null;
  retentionPurgedAt: Date | null;
  paidAt: Date | null;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  rejectReason: string | null;
  refundedAt: Date | null;
  refundReason: string | null;
  refundNotes: string | null;
  notes: string | null;
  createdAt: Date;
}

export function serializeResellerSettlement(row: ResellerSettlementRow) {
  return {
    id: row.id,
    reference: row.reference,
    resellerId: row.resellerId,
    contractId: row.contractId,
    paymentMethod: row.paymentMethod,
    externalTransactionRef: row.externalTransactionRef,
    cryptoNetwork: row.cryptoNetwork ?? null,
    txSourceAddress: row.txSourceAddress ?? null,
    valueThb: money(row.valueThb ?? null),
    cutoffBatchDate: iso(row.cutoffBatchDate ?? null),
    codeCount: row.codeCount,
    unitWholesalePriceUsd: money(row.unitWholesalePriceUsd),
    totalAmountUsd: money(row.totalAmountUsd),
    currency: row.currency,
    priceSource: row.priceSource,
    amountReceivedUsd: money(row.amountReceivedUsd),
    receivedCurrency: row.receivedCurrency,
    status: row.status,
    needsReviewReason: row.needsReviewReason,
    hasSlip: row.proofSlipKey !== null,
    hasSlipHash: row.proofSlipSha256 !== null,
    slipPurged: row.retentionPurgedAt !== null,
    paidAt: iso(row.paidAt),
    verifiedBy: row.verifiedBy,
    verifiedAt: iso(row.verifiedAt),
    rejectReason: row.rejectReason,
    refundedAt: iso(row.refundedAt),
    refundReason: row.refundReason,
    refundNotes: row.refundNotes,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
  };
}

// ─── audit ───────────────────────────────────────────────────────────────────

export interface ResellerAuditRow {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata: unknown;
  createdAt: Date;
}

/** The audit row without `ipAddress` (it is purged after 90 days and is not for display). */
export function serializeResellerAudit(row: ResellerAuditRow) {
  return {
    id: row.id,
    actorId: row.actorId,
    actorRole: row.actorRole,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    metadata: row.metadata ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

// ─── video submission (Milestone 4) ──────────────────────────────────────────────────────────

/** The `select` that loads a video for a DTO. Routes pass it; they never name a ciphertext. */
export const RESELLER_VIDEO_SELECT = {
  id: true,
  resellerId: true,
  contractId: true,
  platform: true,
  title: true,
  captionText: true,
  draftUrl: true,
  publishedUrl: true,
  publishedAt: true,
  status: true,
  prePublishApproved: true,
  checkEducationalFraming: true,
  checkNoProfitGuarantee: true,
  checkNoExactSlCalls: true,
  checkNoFakeBalancesOrAi: true,
  checkCommercialDisclosed: true,
  checkAge18PlusTargeted: true,
  checkUtmLinkPlaced: true,
  reviewedBy: true,
  reviewedAt: true,
  reviewNotes: true,
  sparkAdsRequestedAt: true,
  sparkAdsAuthCodeEncrypted: true,
  sparkAdsExpiresAt: true,
  metaPartnershipCodeEncrypted: true,
  metaPartnershipExpiresAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export interface ResellerVideoRow {
  id: string;
  resellerId: string;
  contractId: string;
  platform: string;
  title: string;
  captionText: string | null;
  draftUrl: string | null;
  publishedUrl: string | null;
  publishedAt: Date | null;
  status: string;
  prePublishApproved: boolean;
  checkEducationalFraming: boolean;
  checkNoProfitGuarantee: boolean;
  checkNoExactSlCalls: boolean;
  checkNoFakeBalancesOrAi: boolean;
  checkCommercialDisclosed: boolean;
  checkAge18PlusTargeted: boolean;
  checkUtmLinkPlaced: boolean;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  reviewNotes: string | null;
  sparkAdsRequestedAt: Date | null;
  sparkAdsAuthCodeEncrypted: string | null;
  sparkAdsExpiresAt: Date | null;
  metaPartnershipCodeEncrypted: string | null;
  metaPartnershipExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The video as the console sees it. The two ad-authorization ciphertexts become the booleans
 * `hasSparkAdsCode` / `hasMetaPartnershipCode` (an expired code is nulled by the retention job, so
 * a `true` is a code that is still on file); the plaintext is only ever returned by the explicit,
 * audited reveal route.
 */
export function serializeResellerVideo(row: ResellerVideoRow) {
  return {
    id: row.id,
    resellerId: row.resellerId,
    contractId: row.contractId,
    platform: row.platform,
    title: row.title,
    captionText: row.captionText,
    draftUrl: row.draftUrl,
    publishedUrl: row.publishedUrl,
    publishedAt: iso(row.publishedAt),
    status: row.status,
    prePublishApproved: row.prePublishApproved,
    checkEducationalFraming: row.checkEducationalFraming,
    checkNoProfitGuarantee: row.checkNoProfitGuarantee,
    checkNoExactSlCalls: row.checkNoExactSlCalls,
    checkNoFakeBalancesOrAi: row.checkNoFakeBalancesOrAi,
    checkCommercialDisclosed: row.checkCommercialDisclosed,
    checkAge18PlusTargeted: row.checkAge18PlusTargeted,
    checkUtmLinkPlaced: row.checkUtmLinkPlaced,
    reviewedBy: row.reviewedBy,
    reviewedAt: iso(row.reviewedAt),
    reviewNotes: row.reviewNotes,
    sparkAdsRequestedAt: iso(row.sparkAdsRequestedAt),
    hasSparkAdsCode: row.sparkAdsAuthCodeEncrypted !== null,
    sparkAdsExpiresAt: iso(row.sparkAdsExpiresAt),
    hasMetaPartnershipCode: row.metaPartnershipCodeEncrypted !== null,
    metaPartnershipExpiresAt: iso(row.metaPartnershipExpiresAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// ─── Day-30 View Bonus claim (Milestone 4) ───────────────────────────────────────────────────

export const RESELLER_BONUS_CLAIM_SELECT = {
  id: true,
  videoSubmissionId: true,
  resellerId: true,
  contractId: true,
  analyticsCapturedAt: true,
  screenshotKey: true,
  retentionPurgedAt: true,
  evidenceType: true,
  reportedOrganicViews: true,
  verifiedOrganicViews: true,
  targetGeoSharePct: true,
  geoVerified: true,
  botCheckPassed: true,
  bonusGeoMode: true,
  ratePer1kUsd: true,
  capUsd: true,
  calculatedBonusUsd: true,
  status: true,
  reviewedBy: true,
  reviewedAt: true,
  rejectReason: true,
  payoutDueAt: true,
  payoutMethod: true,
  payoutReference: true,
  paidAt: true,
  paidBy: true,
  createdAt: true,
  videoSubmission: { select: { title: true, platform: true } },
} as const;

export interface ResellerBonusClaimRow {
  id: string;
  videoSubmissionId: string;
  resellerId: string;
  contractId: string;
  analyticsCapturedAt: Date;
  screenshotKey: string | null;
  retentionPurgedAt: Date | null;
  /** 'IMAGE' | 'VIDEO' (View Bonus v2 M2). */
  evidenceType: string;
  /** NULL for a recording claim: nothing is typed. */
  reportedOrganicViews: number | null;
  verifiedOrganicViews: number | null;
  targetGeoSharePct: DecimalLike | null;
  geoVerified: boolean;
  botCheckPassed: boolean;
  /** 'VIEWS_ONLY' | 'VIEWS_AND_GEO', stamped at creation. */
  bonusGeoMode: string;
  ratePer1kUsd: DecimalLike;
  capUsd: DecimalLike;
  calculatedBonusUsd: DecimalLike | null;
  status: string;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  rejectReason: string | null;
  payoutDueAt: Date | null;
  payoutMethod: string | null;
  payoutReference: string | null;
  paidAt: Date | null;
  paidBy: string | null;
  createdAt: Date;
  videoSubmission?: { title: string; platform: string } | null;
}

/** The claim without its R2 key (`hasScreenshot`: the evidence still exists) and without its hash. */
export function serializeResellerBonusClaim(row: ResellerBonusClaimRow) {
  return {
    id: row.id,
    videoSubmissionId: row.videoSubmissionId,
    videoTitle: row.videoSubmission?.title ?? null,
    videoPlatform: row.videoSubmission?.platform ?? null,
    resellerId: row.resellerId,
    contractId: row.contractId,
    analyticsCapturedAt: row.analyticsCapturedAt.toISOString(),
    hasScreenshot: row.screenshotKey !== null,
    screenshotPurged: row.retentionPurgedAt !== null,
    evidenceType: row.evidenceType,
    reportedOrganicViews: row.reportedOrganicViews,
    verifiedOrganicViews: row.verifiedOrganicViews,
    targetGeoSharePct: money(row.targetGeoSharePct),
    geoVerified: row.geoVerified,
    botCheckPassed: row.botCheckPassed,
    bonusGeoMode: row.bonusGeoMode,
    ratePer1kUsd: money(row.ratePer1kUsd),
    capUsd: money(row.capUsd),
    calculatedBonusUsd: money(row.calculatedBonusUsd),
    status: row.status,
    reviewedBy: row.reviewedBy,
    reviewedAt: iso(row.reviewedAt),
    rejectReason: row.rejectReason,
    payoutDueAt: iso(row.payoutDueAt),
    payoutMethod: row.payoutMethod,
    payoutReference: row.payoutReference,
    paidAt: iso(row.paidAt),
    paidBy: row.paidBy,
    createdAt: row.createdAt.toISOString(),
  };
}
