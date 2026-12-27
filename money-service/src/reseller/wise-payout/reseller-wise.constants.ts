/**
 * Monthly Wise payouts of the View Bonus (View Bonus v2 M4, addendum §3.4). The statuses are TEXT
 * columns with CHECK constraints in the monolith's migration
 * `20261222030000_reseller_view_bonus_v2_m4`.
 *
 * The whole feature is OFF unless `RESELLER_WISE_PAYOUT_ENABLED` is exactly `true`: Pre-M4 (the
 * Thailand Wise Business account funding USD batch groups by hand) is not confirmed yet. The
 * monolith reads the same variable (lib/reseller/wise-payout-config.ts).
 */

export function isResellerWisePayoutEnabled(): boolean {
  return process.env['RESELLER_WISE_PAYOUT_ENABLED'] === 'true';
}

export const PAYOUT_BATCH_STATUS = {
  /** Created by the cron: claims are linked, nothing exists at Wise yet. */
  DRAFT: 'DRAFT',
  /** A Wise batch group holds the drafted transfers. */
  NEW: 'NEW',
  AWAITING_MANUAL_FUNDING: 'AWAITING_MANUAL_FUNDING',
  FUNDED: 'FUNDED',
  CANCELLED: 'CANCELLED',
} as const;

export const PAYOUT_ITEM_STATUS = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  PAID: 'PAID',
  FAILED: 'FAILED',
  REVERSED: 'REVERSED',
  CANCELLED: 'CANCELLED',
} as const;

/** Money may still be moving for these: the claims on them are off limits to every other path. */
export const PAYOUT_ITEM_IN_FLIGHT: readonly string[] = [
  PAYOUT_ITEM_STATUS.PENDING,
  PAYOUT_ITEM_STATUS.PROCESSING,
];

/** Why a reseller with approved claims is not in this month's batch. Claims stay unlinked. */
export const PAYOUT_HELD_REASON = {
  NOT_ACTIVE: 'HELD_NOT_ACTIVE',
  TAX_DOC: 'HELD_TAX_DOC',
  NO_RECIPIENT: 'HELD_NO_RECIPIENT',
  BANK_CHANGE_72H: 'HELD_BANK_CHANGE_72H',
  BOUNCE_UNRESOLVED: 'HELD_BOUNCE_UNRESOLVED',
  BELOW_MIN: 'ROLLED_OVER_BELOW_MIN',
} as const;

export type PayoutHeldReason =
  (typeof PAYOUT_HELD_REASON)[keyof typeof PAYOUT_HELD_REASON];

/** The payout terms a v3.3 contract is signed with; only these claims are batched. */
export const MONTHLY_PAYOUT_TERMS = 'MONTHLY_5TH_BY_10TH';

export const WISE_PAYOUT_METHOD = 'WISE';

/** The platform's fixed source currency (4A-W1); every bonus is earned in USD. */
export const PAYOUT_SOURCE_CURRENCY = 'USD';

/** Wise may still deliver a bounced transfer, or refund it. Until then its money is unaccounted. */
export const WISE_BOUNCED_STATE = 'bounced_back';

/**
 * The states of a Wise batch group whose cancellation matters here. A PATCH may only ask for
 * `CANCELLED`; the other two are what the group reports while its transfers are being cancelled.
 * Only `CANCELLED` means nothing of the group can still be paid.
 */
export const WISE_GROUP_CANCELLED = 'CANCELLED';
export const WISE_GROUP_CANCELLING: readonly string[] = [
  'MARKED_FOR_CANCELLATION',
  'PROCESSING_CANCEL',
];

/** A transfer row whose create call Wise refused outright: nothing exists at Wise for it. */
export const WISE_TRANSFER_REJECTED_STATE = 'rejected';

/** Transfer states in which no money has left the platform's side yet. */
export const WISE_UNMOVED_STATES: readonly string[] = [
  'created',
  'incoming_payment_waiting',
  'cancelled',
  WISE_TRANSFER_REJECTED_STATE,
];

/** `paidBy` / `actorId` of rows written because Wise said so. */
export const WISE_WEBHOOK_ACTOR = 'WISE_WEBHOOK';

export const PAYOUT_AUDIT_ACTION = {
  BATCHED: 'BONUS_PAYOUT_BATCHED',
  HELD: 'BONUS_PAYOUT_HELD',
  REVERSED: 'BONUS_PAYOUT_REVERSED',
  RELEASED: 'BONUS_PAYOUT_RELEASED',
  MISMATCH: 'BONUS_PAYOUT_MISMATCH',
} as const;
