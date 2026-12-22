/**
 * Shapes of the `/api/admin/sample-codes/**` answers, shared by the server and the admin page
 * (no server imports here). Redeemer identity and hashes never appear in them.
 */

export type SampleCodeHolderType = 'ADMIN' | 'RESELLER';

/** `EXPIRED` is derived (an `ACTIVE` row past `expiresAt`); it is never stored. */
export const SAMPLE_CODE_STATUSES = [
  'ACTIVE',
  'REDEEMED',
  'REVOKED',
  'EXPIRED',
] as const;
export type SampleCodeStatus = (typeof SAMPLE_CODE_STATUSES)[number];

export interface SampleCodeCounts {
  available: number;
  redeemed: number;
  expired: number;
  revoked: number;
}

export interface SampleBatchDto {
  id: string;
  batchNumber: string;
  holderType: SampleCodeHolderType;
  holderResellerId: string | null;
  /** Partner handle of a reseller holder; the admin's name or e-mail otherwise. */
  holderLabel: string;
  issuedByLabel: string;
  codeCount: number;
  trialDays: number;
  expiresAt: string;
  campaign: string | null;
  note: string | null;
  createdAt: string;
  counts: SampleCodeCounts;
}

export interface SampleCodeDto {
  id: string;
  sequenceLabel: string;
  code: string;
  batchId: string;
  holderType: SampleCodeHolderType;
  holderResellerId: string | null;
  status: SampleCodeStatus;
  trialDays: number;
  expiresAt: string;
  handedOutAt: string | null;
  handedOutNote: string | null;
  redeemedAt: string | null;
  redeemerCountry: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
}

export interface SamplePagination {
  page: number;
  pageSize: number;
  pages: number;
  total: number;
}

export interface SampleBatchListDto {
  batches: SampleBatchDto[];
  pagination: SamplePagination;
  /** Over every code ever issued, not only this page. */
  totals: SampleCodeCounts & { issued: number };
}

export interface SampleCodeListDto {
  codes: SampleCodeDto[];
  pagination: SamplePagination;
}

/** A reseller who may be issued codes now, with their cap. */
export interface SampleHolderDto {
  resellerId: string;
  partnerHandle: string;
  fullLegalName: string;
  outstanding: number;
  cap: number;
}

export interface SampleHolderListDto {
  holders: SampleHolderDto[];
  program: { enabled: boolean; envKillSwitch: boolean };
  limits: { maxBatchSize: number; ttlDays: number; trialDays: number };
}
