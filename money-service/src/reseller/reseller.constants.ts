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

export const BONUS_CLAIM_STATUS = {
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  APPROVED: 'APPROVED',
  PAID: 'PAID',
  REJECTED: 'REJECTED',
} as const;

/** The only `Subscription.billingProvider` value the contract lifecycle ever touches. */
export const RESELLER_COMP_PROVIDER = 'RESELLER_COMP';

export const REFUND_REASONS = [
  'TECHNICAL_DEFECT',
  'FRAUD',
  'ADMIN_ERROR',
] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

/** Clause 5.3: an approved View Bonus is paid within 7 business days (Mon to Fri, UTC). */
export const BONUS_PAYOUT_BUSINESS_DAYS = 7;

/** The claim stamp that waives the target-country share (the other value is VIEWS_AND_GEO). */
export const BONUS_GEO_MODE_VIEWS_ONLY = 'VIEWS_ONLY';

/** The rails a View Bonus can be paid through (Clause 5.3; USDT added in Milestone 6a). */
/** Most claims one batch approval carries: well inside the monolith's 15 s write timeout. */
export const BONUS_BATCH_APPROVE_MAX = 50;

export const BONUS_PAYOUT_METHODS = ['SKRILL', 'WISE', 'USDT_TRC20'] as const;

export const USDT_TRC20_METHOD = 'USDT_TRC20';
/** A USDT/TRC-20 payout reference is the 64-hex TXID (mirrors lib/reseller/usdt.ts). */
export const USDT_TXID_PATTERN = /^[0-9a-f]{64}$/i;

/** W-8BEN states under which a bonus may be paid (`ResellerProfile.taxDocStatus`). */
export const TAX_DOC_PAYABLE = ['VERIFIED', 'NOT_REQUIRED'] as const;

/** SLA alert windows: an APPROVED bonus is flagged this many business days before it is due. */
export const SLA_BONUS_LEAD_BUSINESS_DAYS = 2;
/** SLA alert window: an ACTIVE contract is flagged this many days before its end date. */
export const SLA_CONTRACT_EXPIRY_DAYS = 7;

/** `ReminderSend.kind` values written by the `reseller-sla-alerts` job (one row per alert). */
export const SLA_ALERT_KIND = {
  REMITTANCE: 'RESELLER_SLA_REMITTANCE',
  BONUS_PAYOUT: 'RESELLER_SLA_BONUS_PAYOUT',
  BONUS_PAYOUT_OVERDUE: 'RESELLER_SLA_BONUS_PAYOUT_OVERDUE',
  CONTRACT_EXPIRY: 'RESELLER_SLA_CONTRACT_EXPIRY',
  // View Bonus v2 M4: the monthly Wise payout
  PAYOUT_BATCH_OVERDUE: 'RESELLER_SLA_PAYOUT_BATCH_OVERDUE',
  WISE_TRANSFER_STUCK: 'RESELLER_SLA_WISE_TRANSFER_STUCK',
} as const;

/** A batch not yet funded is flagged this long before its pay-by date. */
export const SLA_BATCH_LEAD_DAYS = 2;
/** A transfer with no progress for this long after funding is flagged (Wise usually takes hours). */
export const SLA_WISE_STUCK_HOURS = 72;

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
  // Hardening 2026-12-21: the View Bonus wallet changes only behind a Step-Up
  PAYOUT_WALLET_UPDATED: 'PAYOUT_WALLET_UPDATED',
  CONTRACT_EXPIRED: 'CONTRACT_EXPIRED',
  CONTRACT_TERMINATED_CONVENIENCE: 'CONTRACT_TERMINATED_CONVENIENCE',
  CONTRACT_RENEWAL_ACTIVATED: 'CONTRACT_RENEWAL_ACTIVATED',
  CONTRACT_NOTICE_SERVED_ACCOUNT_DELETED:
    'CONTRACT_NOTICE_SERVED_ACCOUNT_DELETED',
  CODES_EXPIRED: 'CODES_EXPIRED',
  BONUS_CLAIM_UNDER_REVIEW: 'BONUS_CLAIM_UNDER_REVIEW',
  BONUS_CLAIM_APPROVED: 'BONUS_CLAIM_APPROVED',
  BONUS_CLAIM_PAID: 'BONUS_CLAIM_PAID',
  BONUS_CLAIM_REJECTED: 'BONUS_CLAIM_REJECTED',
  SLA_ALERT_TRIGGERED: 'SLA_ALERT_TRIGGERED',
  // Milestone 5: card-only Stripe Checkout and its lockstep webhook (H-18)
  SETTLEMENT_CREATED: 'SETTLEMENT_CREATED',
  SETTLEMENT_CHECKOUT_RELEASED: 'SETTLEMENT_CHECKOUT_RELEASED',
  SETTLEMENT_NEEDS_REVIEW: 'SETTLEMENT_NEEDS_REVIEW',
  SETTLEMENT_DISPUTED: 'SETTLEMENT_DISPUTED',
  SETTLEMENT_PARTIAL_REFUND: 'SETTLEMENT_PARTIAL_REFUND',
} as const;

/**
 * Milestone 5 (design 5.3.E, H-18). `metadata.kind` of a wholesale Checkout Session: the webhook
 * routes on it BEFORE the `userId` guard, because these sessions belong to a reseller, not a user.
 * Repeated verbatim in lib/reseller/stripe-wholesale.ts (the monolith's live webhook); the parity
 * suite fails when the two drift.
 */
export const RESELLER_WHOLESALE_KIND = 'reseller_wholesale';

/** `ResellerSettlement.paymentMethod` of a card-only Checkout settlement. */
export const STRIPE_CHECKOUT_METHOD = 'STRIPE_CHECKOUT';

/** Actor id and role the lockstep webhook writes to `verifiedBy`, `unlockedBy` and audit rows. */
export const WEBHOOK_ACTOR_ID = 'WEBHOOK:STRIPE';
export const WEBHOOK_ACTOR_ROLE = 'WEBHOOK';

/**
 * A Checkout Session lives 23 hours (Stripe's maximum is 24). Past that the session can no longer
 * be paid, so an unpaid settlement older than this is released (codes unbound) the next time its
 * reseller opens a checkout.
 */
export const CHECKOUT_SESSION_TTL_SECONDS = 23 * 3600;

/** A checkout covers 1 to this many codes (one batch is 5 to 10; the cap only bounds the body). */
export const CHECKOUT_MAX_CODES = 50;

/** Interactive-transaction limits for the multi-row unlock / expiry work. */
export const RESELLER_TX_OPTIONS = {
  maxWait: 5_000,
  timeout: 20_000,
} as const;
