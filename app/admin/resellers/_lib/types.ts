/** Shapes of the `/api/admin/resellers/[id]` response (lib/reseller/serializers.ts). */

export interface ProfileDto {
  id: string;
  partnerHandle: string;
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
  payoutDetailsMasked: string | null;
  payoutDetailsUpdatedAt: string | null;
  registeredTronWallet?: string | null;
  payoutWalletTrc20?: string | null;
  taxDocStatus: string;
  taxIdMasked: string | null;
  hasTaxDocument: boolean;
  complianceStrikes: number;
  /** An admin's raised unpaid-code ceiling; null or absent: the contract's figure. */
  raisedUnpaidCap?: number | null;
  status: string;
  suspensionReason: string | null;
  notes: string | null;
}

export interface ContractDto {
  id: string;
  contractNumber: string;
  status: string;
  startDate: string;
  endDate: string;
  wholesalePriceUsd: string;
  retailPriceUsd: string;
  codeDurationDays: number;
  initialBatchSize: number;
  maxUnpaidCodes: number;
  pendingCodeTtlDays: number;
  remittanceSlaHours: number;
  viewBonusRatePer1kUsd: string;
  viewBonusCapUsd: string;
  viewBonusWindowDays: number;
  minGeoSharePct: string;
  eligibleCountries: string[];
  allowedPlatforms: string[];
  bonusGeoMode: string;
  bonusGeoPlatforms: string[];
  viewBonusGraceDays: number | null;
  maxBonusVideosPerContract: number | null;
  bonusPayoutTerms: string;
  bonusEvidenceMode: string;
  bonusMinPayoutUsd: string;
  agreementTemplateVersion: string;
  agreementLanguage: string;
  scheduleASha256: string;
  /** Plain-text Schedule A lines (`formatScheduleASummary`); empty if the figures are invalid. */
  scheduleASummary: Array<{ label: string; value: string }>;
  signerName: string | null;
  signedAt: string | null;
  hasSignedDocument: boolean;
  renewedFromContractId: string | null;
  terminationNoticeAt: string | null;
  terminationEffectiveAt: string | null;
  terminatingParty: string | null;
  terminationReason: string | null;
}

export interface SettlementDto {
  id: string;
  reference: string;
  contractId: string;
  paymentMethod: string;
  externalTransactionRef: string | null;
  txSourceAddress?: string | null;
  valueThb?: string | null;
  /** The 10:00 ICT activation batch of a bank or USDT remittance. */
  cutoffBatchDate?: string | null;
  codeCount: number;
  unitWholesalePriceUsd: string;
  totalAmountUsd: string;
  amountReceivedUsd: string | null;
  status: string;
  needsReviewReason: string | null;
  hasSlip: boolean;
  slipPurged: boolean;
  paidAt: string | null;
  rejectReason: string | null;
  refundReason: string | null;
  createdAt: string;
}

/** The record shown before raising a reseller's ceiling. */
export interface TrustedDto {
  noStrikes: boolean;
  neverSuspended: boolean;
  noUpheldReport: boolean;
  onTimePct: number | null;
  onTimeOk: boolean;
  minOnTimePct: number | null;
  capMax: number | null;
  ratingCount: number;
  ratingAverage: number | null;
  /** null while ratings and reviews are off. */
  ratingOk: boolean | null;
  minRating: number | null;
  minReviews: number | null;
}

export interface CodeDto {
  id: string;
  code: string;
  sequenceLabel: string;
  contractId: string;
  status: string;
  durationDays: number;
  pendingExpiresAt: string;
  /** When the sale was reported (starts the remittance SLA); null until reported. */
  soldReportedAt: string | null;
  settlementId: string | null;
  redeemedAt: string | null;
  /** When a buyer registered this code (claim on redeem); null when nobody did. */
  claimedAt?: string | null;
}

export interface AuditDto {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

export interface DetailResponse {
  reseller: ProfileDto;
  contracts: ContractDto[];
  settlements: SettlementDto[];
  codeCounts: Record<string, number>;
  audit: AuditDto[];
  trusted?: TrustedDto;
}

// ─── Milestone 4: videos and Day-30 View Bonus (lib/reseller/serializers.ts) ───────────────────

export interface VideoDto {
  id: string;
  contractId: string;
  platform: string;
  title: string;
  captionText: string | null;
  draftUrl: string | null;
  publishedUrl: string | null;
  publishedAt: string | null;
  status: string;
  prePublishApproved: boolean;
  checkEducationalFraming: boolean;
  checkNoProfitGuarantee: boolean;
  checkNoExactSlCalls: boolean;
  checkNoFakeBalancesOrAi: boolean;
  checkCommercialDisclosed: boolean;
  checkAge18PlusTargeted: boolean;
  checkUtmLinkPlaced: boolean;
  reviewedAt: string | null;
  reviewNotes: string | null;
  sparkAdsRequestedAt: string | null;
  hasSparkAdsCode: boolean;
  sparkAdsExpiresAt: string | null;
  hasMetaPartnershipCode: boolean;
  metaPartnershipExpiresAt: string | null;
  createdAt: string;
}

export interface BonusClaimDto {
  id: string;
  videoSubmissionId: string;
  videoTitle: string | null;
  contractId: string;
  analyticsCapturedAt: string;
  hasScreenshot: boolean;
  screenshotPurged: boolean;
  /** 'IMAGE' (screenshot) or 'VIDEO' (screen recording, View Bonus v2 M2). */
  evidenceType: string;
  /** null for a recording claim: nothing is typed. */
  reportedOrganicViews: number | null;
  verifiedOrganicViews: number | null;
  targetGeoSharePct: string | null;
  geoVerified: boolean;
  /** 'VIEWS_ONLY' = no target-country share is required. */
  bonusGeoMode: string;
  reviewedAt: string | null;
  botCheckPassed: boolean;
  ratePer1kUsd: string;
  capUsd: string;
  calculatedBonusUsd: string | null;
  status: string;
  rejectReason: string | null;
  payoutDueAt: string | null;
  payoutMethod: string | null;
  payoutReference: string | null;
  paidAt: string | null;
  createdAt: string;
}

export interface VideosResponse {
  videos: VideoDto[];
  bonusClaims: BonusClaimDto[];
  taxDocStatus: string;
  complianceStrikes: number;
}
