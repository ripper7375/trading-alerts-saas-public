/**
 * Safe DTO serializers for the Reseller admin console (Milestone 3, C-11, C-14).
 *
 * The one place that may read the ciphertext columns of `ResellerProfile`
 * (`payoutDetailsEncrypted`, `taxIdEncrypted`): it opens them only to build a MASKED display
 * string, and never copies them (or an object key, or a spread of the row) into a response.
 * `__tests__/lib/reseller/confidentiality-guard.test.ts` fails if any other file under `app/`,
 * `lib/` or `components/` names those columns, and these tests prove the DTOs hold none.
 *
 * Money crosses as decimal strings (Decimal(10,2)); dates as ISO strings; private R2 keys become
 * booleans (`hasSlip`, `hasSignedDocument`): the browser is never told where an object lives.
 */

import { decryptPaymentDetails } from '@/lib/affiliate/payment-details-crypto';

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
  taxDocStatus: true,
  taxIdEncrypted: true,
  taxDocKey: true,
  status: true,
  complianceStrikes: true,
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
  taxDocStatus: string;
  taxIdEncrypted: string | null;
  taxDocKey: string | null;
  status: string;
  complianceStrikes: number;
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
  taxDocStatus: string;
  /** Masked, e.g. `••••1234`; null when no tax id is on file. */
  taxIdMasked: string | null;
  hasTaxDocument: boolean;
  status: string;
  complianceStrikes: number;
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
    taxDocStatus: row.taxDocStatus,
    taxIdMasked: maskedFromCiphertext(row.taxIdEncrypted, 'taxId'),
    hasTaxDocument: row.taxDocKey !== null,
    status: row.status,
    complianceStrikes: row.complianceStrikes,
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
    agreementTemplateVersion: row.agreementTemplateVersion,
    agreementLanguage: row.agreementLanguage,
    scheduleASha256: row.scheduleASha256,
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
