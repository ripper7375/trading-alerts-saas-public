/**
 * Every status word the portal shows, as [dictionary key, English fallback] pairs written out as
 * literals (not built with a template), so the translation-coverage scan sees each key.
 */

export type LabelPair = readonly [key: string, fallback: string];
export type LabelMap = Record<string, LabelPair>;

type Translate = (key: string, fallback?: string) => string;

/** The translated label for `value`, or the raw value for a status this map does not know. */
export function labelOf(t: Translate, map: LabelMap, value: string): string {
  const pair = map[value];
  return pair ? t(pair[0], pair[1]) : value;
}

export const CONTRACT_STATUS_LABELS: LabelMap = {
  ACTIVE: ['reseller.contract_status.ACTIVE', 'Active'],
  SCHEDULED: ['reseller.contract_status.SCHEDULED', 'Starts later'],
};

export const TAX_STATUS_LABELS: LabelMap = {
  NOT_REQUIRED: ['reseller.tax.NOT_REQUIRED', 'Not required'],
  PENDING: ['reseller.tax.PENDING', 'Waiting for your form'],
  VERIFIED: ['reseller.tax.VERIFIED', 'Form verified'],
};

export const CODE_STATUS_LABELS: LabelMap = {
  PENDING_PAYMENT: ['reseller.status.PENDING_PAYMENT', 'Waiting for payment'],
  ACTIVE: ['reseller.status.ACTIVE', 'Active'],
  REDEEMED: ['reseller.status.REDEEMED', 'Redeemed'],
  REVOKED: ['reseller.status.REVOKED', 'Revoked'],
  EXPIRED: ['reseller.status.EXPIRED', 'Code expired'],
};

export const SETTLEMENT_STATUS_LABELS: LabelMap = {
  PENDING_VERIFICATION: [
    'reseller.payment_status.PENDING_VERIFICATION',
    'Waiting for payment',
  ],
  CONFIRMED: ['reseller.payment_status.CONFIRMED', 'Confirmed'],
  REJECTED: ['reseller.payment_status.REJECTED', 'Rejected'],
  REFUNDED: ['reseller.payment_status.REFUNDED', 'Refunded'],
  NEEDS_REVIEW: ['reseller.payment_status.NEEDS_REVIEW', 'Under review'],
};

export const PAYMENT_METHOD_LABELS: LabelMap = {
  STRIPE_CHECKOUT: ['reseller.method.STRIPE_CHECKOUT', 'Card (Stripe)'],
  USDT_TRC20: ['reseller.method.USDT_TRC20', 'USDT (TRC-20)'],
};

export const VIDEO_STATUS_LABELS: LabelMap = {
  DRAFT_SUBMITTED: ['reseller.video_status.DRAFT_SUBMITTED', 'In review'],
  CHANGES_REQUESTED: [
    'reseller.video_status.CHANGES_REQUESTED',
    'Changes requested',
  ],
  APPROVED: ['reseller.video_status.APPROVED', 'Approved'],
  PUBLISHED: ['reseller.video_status.PUBLISHED', 'Published'],
  REJECTED: ['reseller.video_status.REJECTED', 'Rejected'],
  COMPLIANCE_STRIKE: [
    'reseller.video_status.COMPLIANCE_STRIKE',
    'Compliance strike',
  ],
};

export const PLATFORM_LABELS: LabelMap = {
  TIKTOK: ['reseller.platform.TIKTOK', 'TikTok'],
  INSTAGRAM_REELS: ['reseller.platform.INSTAGRAM_REELS', 'Instagram Reels'],
  FACEBOOK_REELS: ['reseller.platform.FACEBOOK_REELS', 'Facebook Reels'],
  YOUTUBE_SHORTS: ['reseller.platform.YOUTUBE_SHORTS', 'YouTube Shorts'],
  X: ['reseller.platform.X', 'X'],
};

export const CLAIM_STATUS_LABELS: LabelMap = {
  SUBMITTED: ['reseller.claim_status.SUBMITTED', 'Submitted'],
  UNDER_REVIEW: ['reseller.claim_status.UNDER_REVIEW', 'Under review'],
  APPROVED: ['reseller.claim_status.APPROVED', 'Approved'],
  PAID: ['reseller.claim_status.PAID', 'Paid'],
  REJECTED: ['reseller.claim_status.REJECTED', 'Rejected'],
};

/** The seven pre-publish checks, in the order the admin reviews them. */
export const CHECK_LABELS: Array<readonly [string, LabelPair]> = [
  ['educationalFraming', ['reseller.check.educational', 'Educational framing']],
  ['noProfitGuarantee', ['reseller.check.no_guarantee', 'No profit guarantee']],
  [
    'noExactSlCalls',
    ['reseller.check.no_exact_calls', 'No exact entry or stop-loss calls'],
  ],
  [
    'noFakeBalancesOrAi',
    ['reseller.check.no_fake', 'No fake balances or AI claims'],
  ],
  [
    'commercialDisclosed',
    ['reseller.check.disclosed', 'Commercial relationship disclosed'],
  ],
  ['age18PlusTargeted', ['reseller.check.age', 'Audience aged 18 and over']],
  ['utmLinkPlaced', ['reseller.check.link', 'Your bio link is placed']],
];
