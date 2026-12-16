/**
 * Reseller program constants for money-service (Milestone 3).
 *
 * The status words are TEXT columns with named CHECK constraints in the monolith's migration
 * (prisma/migrations/20261216000000_add_reseller_program_tables); money-service never imports a
 * Prisma enum for them. Nothing here is a commercial figure: price, duration and SLA values are
 * read from the stamped `ResellerContract` / `ResellerCode` / `ResellerSettlement` columns
 * (design A-15), never from a constant.
 */

export const CONTRACT_STATUS = {
  ACTIVE: 'ACTIVE',
  SCHEDULED: 'SCHEDULED',
  EXPIRED: 'EXPIRED',
  TERMINATED_CONVENIENCE: 'TERMINATED_CONVENIENCE',
  TERMINATED_BREACH: 'TERMINATED_BREACH',
} as const;

export const CODE_STATUS = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  ACTIVE: 'ACTIVE',
  REDEEMED: 'REDEEMED',
  REVOKED: 'REVOKED',
  EXPIRED: 'EXPIRED',
} as const;

export const SETTLEMENT_STATUS = {
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  CONFIRMED: 'CONFIRMED',
  REJECTED: 'REJECTED',
  REFUNDED: 'REFUNDED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
} as const;

/** The only `Subscription.billingProvider` value the contract lifecycle ever touches. */
export const RESELLER_COMP_PROVIDER = 'RESELLER_COMP';

export const REFUND_REASONS = [
  'TECHNICAL_DEFECT',
  'FRAUD',
  'ADMIN_ERROR',
] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

/** Clause 9.3: a convenience termination takes effect 7 days after the notice. */
export const CONVENIENCE_NOTICE_DAYS = 7;

/** A refund of a settlement whose codes were redeemed needs written evidence (Clause 4.2). */
export const MIN_REFUND_EVIDENCE_CHARS = 20;

/** Actor id the crons write to audit rows and `revokedBy` / `terminatedBy` columns. */
export const SYSTEM_CRON_ACTOR = 'SYSTEM_CRON';

/** Audit-log `action` values written by money-service. */
export const RESELLER_AUDIT_ACTION = {
  SETTLEMENT_CONFIRMED: 'SETTLEMENT_CONFIRMED',
  SETTLEMENT_REFUNDED: 'SETTLEMENT_REFUNDED',
  CONTRACT_TERMINATED_BREACH: 'CONTRACT_TERMINATED_BREACH',
  PAYOUT_DETAILS_REVEALED: 'PAYOUT_DETAILS_REVEALED',
  CONTRACT_EXPIRED: 'CONTRACT_EXPIRED',
  CONTRACT_TERMINATED_CONVENIENCE: 'CONTRACT_TERMINATED_CONVENIENCE',
  CONTRACT_RENEWAL_ACTIVATED: 'CONTRACT_RENEWAL_ACTIVATED',
  CONTRACT_NOTICE_SERVED_ACCOUNT_DELETED:
    'CONTRACT_NOTICE_SERVED_ACCOUNT_DELETED',
  CODES_EXPIRED: 'CODES_EXPIRED',
} as const;

/** Interactive-transaction limits for the multi-row unlock / expiry work. */
export const RESELLER_TX_OPTIONS = {
  maxWait: 5_000,
  timeout: 20_000,
} as const;
