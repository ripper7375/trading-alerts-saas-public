/**
 * zod schemas for the `/api/admin/resellers/**` bodies (Milestone 3). Pure: no database, no I/O.
 * The four forwarded routes validate with the SAME schemas money-service re-checks
 * (`money-service/src/reseller/reseller-admin.controller.ts`): amounts are JSON numbers with at
 * most 2 decimals, `paidAt` is an ISO date, the refund reason is one of three words.
 */

import { z } from 'zod';

import { AGREEMENT_LANGUAGES } from '@/lib/reseller/agreement-template';
import { PARTNER_HANDLE_PATTERN } from '@/lib/reseller/code-generator';
import { BONUS_BATCH_APPROVE_MAX } from '@/lib/reseller/evidence-config';
import {
  MESSAGING_CHANNELS,
  PAYOUT_METHODS,
  PRIMARY_PLATFORMS,
} from '@/lib/reseller/application-constants';
import { REVIEW_REASONS } from '@/lib/reseller/review-text';
import { parseHttpsUrl } from '@/lib/reseller/urls';
import {
  TRON_ADDRESS_PATTERN,
  USDT_TRC20_METHOD,
  normalizeTxid,
  tronAddressSchema,
} from '@/lib/reseller/usdt';

export { MESSAGING_CHANNELS, PAYOUT_METHODS, PRIMARY_PLATFORMS };
export const SETTLEMENT_METHODS = ['SKRILL', 'WISE', 'USDT_TRC20'] as const;
export const TAX_DOC_STATUSES = [
  'NOT_REQUIRED',
  'PENDING',
  'VERIFIED',
] as const;
export const REFUND_REASONS = [
  'TECHNICAL_DEFECT',
  'FRAUD',
  'ADMIN_ERROR',
] as const;

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === '' ? undefined : v));

/** A USD amount: a JSON number with at most 2 decimals. */
export const usdAmount = z
  .number()
  .finite()
  .positive()
  .max(1_000_000)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, {
    message: 'At most 2 decimals',
  });

const httpsUrl = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const parsed = parseHttpsUrl(value);
    if (!parsed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'An https:// URL is required',
      });
      return z.NEVER;
    }
    return parsed;
  });

export const onboardResellerSchema = z
  .object({
    userEmail: z.string().trim().toLowerCase().email().max(254),
    partnerHandle: z
      .string()
      .trim()
      .toUpperCase()
      .regex(PARTNER_HANDLE_PATTERN, 'Handle is 2 to 12 letters or digits'),
    fullLegalName: text(200),
    entityName: optionalText(200),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/),
    primaryChannelUrl: httpsUrl,
    primaryPlatform: z.enum(PRIMARY_PLATFORMS),
    contactEmail: z.string().trim().toLowerCase().email().max(254),
    messagingChannel: z.enum(MESSAGING_CHANNELS),
    messagingHandle: text(120),
    payoutMethod: z.enum(PAYOUT_METHODS),
    /** The Skrill e-mail or Wise recipient e-mail / id; stored encrypted only. */
    payoutAccount: text(200),
    /** Optional tax identifier; stored encrypted only. */
    taxId: optionalText(60),
    notes: optionalText(2000),
  })
  .strict()
  .superRefine((value, ctx) => {
    // for USDT the payout account IS the wallet: a wrong one would lose the money
    if (
      value.payoutMethod === USDT_TRC20_METHOD &&
      !TRON_ADDRESS_PATTERN.test(value.payoutAccount)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['payoutAccount'],
        message: 'Enter the TRC-20 wallet address (starts with T)',
      });
    }
  });
export type OnboardResellerInput = z.infer<typeof onboardResellerSchema>;

export const patchResellerSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('suspend'), reason: text(1000) }).strict(),
  z.object({ action: z.literal('reactivate') }).strict(),
  z
    .object({
      action: z.literal('set_tax_status'),
      taxDocStatus: z.enum(TAX_DOC_STATUSES),
    })
    .strict(),
  z
    .object({
      action: z.literal('set_notes'),
      notes: z.string().trim().max(2000),
    })
    .strict(),
  /**
   * The wallet the reseller PAYS FROM (matched against USDT transfers); `''` clears it. The wallet
   * the View Bonus is paid TO (`payoutWalletTrc20`) is NOT editable here: the schema is strict, so
   * a client that still sends it is refused, and it changes only through
   * `payoutWalletUpdateSchema` behind the Step-Up (hardening 2026-12-21).
   */
  z
    .object({
      action: z.literal('set_tron_wallets'),
      registeredTronWallet: z.union([z.literal(''), tronAddressSchema]),
    })
    .strict(),
  /** Raise (or, with null, drop) the unpaid-code ceiling; the maximum is a setting. */
  z
    .object({
      action: z.literal('set_raised_cap'),
      cap: z.number().int().min(1).nullable(),
      reason: text(1000),
    })
    .strict(),
]);
export type PatchResellerInput = z.infer<typeof patchResellerSchema>;

/**
 * Change (or, with `''`, clear) the View Bonus wallet. Forwarded to money-service behind the
 * Step-Up (`POST /api/admin/resellers/[id]/payout-wallet`); money-service checks it again.
 */
export const payoutWalletUpdateSchema = z
  .object({ payoutWalletTrc20: z.union([z.literal(''), tronAddressSchema]) })
  .strict();
export type PayoutWalletUpdateInput = z.infer<typeof payoutWalletUpdateSchema>;

const isoDate = z.coerce.date();

export const createDraftContractSchema = z
  .object({
    startDate: isoDate,
    endDate: isoDate,
    agreementLanguage: z.enum(AGREEMENT_LANGUAGES),
    governingJurisdiction: text(200),
    localCourtVenue: text(200),
    renewedFromContractId: optionalText(60),
    addendumRef: optionalText(120),
  })
  .strict()
  .refine((v) => v.endDate.getTime() > v.startDate.getTime(), {
    message: 'endDate must be after startDate',
    path: ['endDate'],
  });
export type CreateDraftContractInput = z.infer<
  typeof createDraftContractSchema
>;

export const activateContractSchema = z
  .object({
    contractId: text(60),
    signedAt: isoDate,
    signerName: text(200),
    signerEmail: z.string().trim().toLowerCase().email().max(254),
    agreementTemplateVersion: text(40),
    /** The Schedule A SHA-256 printed on the signed document. */
    scheduleASha256: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[0-9a-f]{64}$/),
  })
  .strict();
export type ActivateContractInput = z.infer<typeof activateContractSchema>;

export const serveNoticeSchema = z
  .object({ terminatingParty: z.enum(['COMPANY', 'RESELLER']) })
  .strict();

export const terminateBreachSchema = z
  .object({
    reason: z.string().trim().min(10).max(2000),
    revokeUnredeemedActive: z.boolean().default(false),
  })
  .strict();

export const issueBatchSchema = z
  .object({
    contractId: text(60),
    count: z.number().int().min(5).max(10),
    notes: optionalText(500),
  })
  .strict();

export const createSettlementSchema = z
  .object({
    contractId: text(60),
    paymentMethod: z.enum(SETTLEMENT_METHODS),
    /**
     * The Skrill / Wise transaction reference, or the USDT TXID (required, 64 hex): the
     * anti-replay anchor if no slip is sent.
     */
    externalTransactionRef: optionalText(120),
    /** USDT only: the sending wallet. */
    sourceAddress: tronAddressSchema.optional(),
    /** 1..N PENDING_PAYMENT codes to bind (their ids). */
    codeIds: z.array(text(60)).min(1).max(50),
    notes: optionalText(1000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.paymentMethod === USDT_TRC20_METHOD) {
      if (!normalizeTxid(value.externalTransactionRef ?? '')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['externalTransactionRef'],
          message: 'A TXID is 64 hexadecimal characters',
        });
      }
    } else if (value.sourceAddress !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sourceAddress'],
        message: 'A sending wallet applies to USDT only',
      });
    }
  })
  // one spelling per TXID, so the unique index refuses a second use
  .transform((value) =>
    value.paymentMethod === USDT_TRC20_METHOD && value.externalTransactionRef
      ? {
          ...value,
          externalTransactionRef: value.externalTransactionRef.toLowerCase(),
        }
      : value
  );

export const confirmSettlementSchema = z
  .object({
    expectedUnitPriceUsd: usdAmount,
    amountReceivedUsd: usdAmount,
    /** The THB value of the sale, for the tax export. Recorded only; no amount depends on it. */
    valueThb: z
      .number()
      .finite()
      .positive()
      .max(9_999_999_999)
      .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-4, {
        message: 'At most 2 decimals',
      })
      .optional(),
    paidAt: isoDate,
    receivedCurrency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/),
  })
  .strict();

export const rejectSettlementSchema = z
  .object({ reason: z.string().trim().min(3).max(1000) })
  .strict();

export const refundSettlementSchema = z
  .object({
    reason: z.enum(REFUND_REASONS),
    refundNotes: z.string().trim().min(1).max(2000),
  })
  .strict();

export const revokeCodeSchema = z
  .object({
    reason: z.string().trim().min(10).max(1000),
    /** An ACTIVE (paid) code may only be revoked for a verified defect or fraud. */
    basis: z
      .enum(['UNPAID_STOCK', 'VERIFIED_DEFECT', 'VERIFIED_FRAUD'])
      .default('UNPAID_STOCK'),
  })
  .strict();

/** A report-sold call covers 1 to this many codes (the same cap as a checkout). */
export const REPORT_SOLD_MAX_CODES = 50;

/**
 * "These codes were sold and the money is in my hands": starts the remittance-SLA clock
 * (`ResellerCode.soldReportedAt`). `soldAt` is the collection date/time and defaults to now; the
 * range check (not in the future, not older than 90 days / the contract start) is made in
 * `reportCodesSold`, which knows the clock and the contract.
 */
export const reportSoldSchema = z
  .object({
    codeIds: z
      .array(z.string().trim().min(1).max(64))
      .min(1)
      .max(REPORT_SOLD_MAX_CODES),
    soldAt: z
      .string()
      .trim()
      .min(1)
      .pipe(z.coerce.date())
      // a dirty (empty) string can reach here un-piped: never call a Date method on it
      .refine((d) => d instanceof Date && !Number.isNaN(d.getTime()), {
        message: 'Invalid date',
      })
      .optional(),
  })
  .strict()
  .refine((value) => new Set(value.codeIds).size === value.codeIds.length, {
    message: 'A code is listed twice',
    path: ['codeIds'],
  });

export type ReportSoldInput = z.infer<typeof reportSoldSchema>;

// ─── Milestone 4: video compliance, ad codes and the Day-30 View Bonus ──────────────────────────

export const VIDEO_PLATFORMS = PRIMARY_PLATFORMS;
export const VIDEO_REVIEW_DECISIONS = [
  'APPROVE',
  'REQUEST_CHANGES',
  'REJECT',
] as const;
/** The four decisions of the Step-Up View Bonus endpoint (money-service re-validates the same). */
export const BONUS_ACTIONS = [
  'UNDER_REVIEW',
  'APPROVE',
  'PAY',
  'REJECT',
] as const;
export const AD_CODE_KINDS = ['SPARK', 'META_PARTNERSHIP'] as const;

/** A date typed as text: `null` and `''` are refused (a bare `z.coerce.date()` turns null into 1970). */
const isoDateText = z.string().trim().min(1).pipe(z.coerce.date());

const wholeCount = (max: number) => z.number().int().min(0).max(max);

export const submitVideoSchema = z
  .object({
    platform: z.enum(VIDEO_PLATFORMS),
    title: text(200),
    captionText: optionalText(5000),
    draftUrl: httpsUrl,
  })
  .strict();
export type SubmitVideoInput = z.infer<typeof submitVideoSchema>;

/** The 7 pre-publish checks of Clauses 5.1 and 7 (every one must be true to approve). */
export const VIDEO_CHECK_KEYS = [
  'checkEducationalFraming',
  'checkNoProfitGuarantee',
  'checkNoExactSlCalls',
  'checkNoFakeBalancesOrAi',
  'checkCommercialDisclosed',
  'checkAge18PlusTargeted',
  'checkUtmLinkPlaced',
] as const;
export type VideoCheckKey = (typeof VIDEO_CHECK_KEYS)[number];

const reviewVideoSchema = z
  .object({
    action: z.literal('review'),
    videoId: text(60),
    decision: z.enum(VIDEO_REVIEW_DECISIONS),
    checkEducationalFraming: z.boolean(),
    checkNoProfitGuarantee: z.boolean(),
    checkNoExactSlCalls: z.boolean(),
    checkNoFakeBalancesOrAi: z.boolean(),
    checkCommercialDisclosed: z.boolean(),
    checkAge18PlusTargeted: z.boolean(),
    checkUtmLinkPlaced: z.boolean(),
    /** X only: the post is a video, not a text or image post (required to approve). */
    checkXVideoPost: z.boolean().optional(),
    reviewNotes: optionalText(2000),
  })
  .strict();

const publishVideoSchema = z
  .object({
    action: z.literal('publish'),
    videoId: text(60),
    publishedUrl: httpsUrl,
    publishedAt: isoDateText,
  })
  .strict();

const adCodesSchema = z
  .object({
    action: z.literal('set_ad_codes'),
    videoId: text(60),
    sparkAdsAuthCode: z.string().trim().min(6).max(500).optional(),
    sparkAdsRequestedAt: isoDateText.optional(),
    sparkAdsExpiresAt: isoDateText.optional(),
    metaPartnershipCode: z.string().trim().min(6).max(500).optional(),
    metaPartnershipExpiresAt: isoDateText.optional(),
  })
  .strict();

const strikeVideoSchema = z
  .object({
    action: z.literal('strike'),
    videoId: text(60),
    reason: z.string().trim().min(10).max(1000),
  })
  .strict();

export const patchVideoSchema = z
  .discriminatedUnion('action', [
    reviewVideoSchema,
    publishVideoSchema,
    adCodesSchema,
    strikeVideoSchema,
  ])
  .superRefine((value, ctx) => {
    if (value.action === 'review') {
      const allChecked = VIDEO_CHECK_KEYS.every((key) => value[key] === true);
      if (value.decision === 'APPROVE' && !allChecked) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['decision'],
          message:
            'All 7 compliance checks must pass before a video is approved',
        });
      }
      if (
        value.decision !== 'APPROVE' &&
        (value.reviewNotes ?? '').length < 10
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['reviewNotes'],
          message: 'Say what has to change (at least 10 characters)',
        });
      }
    }
    if (value.action === 'set_ad_codes') {
      const spark = value.sparkAdsAuthCode !== undefined;
      const meta = value.metaPartnershipCode !== undefined;
      if (!spark && !meta) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sparkAdsAuthCode'],
          message: 'Enter a Spark Ads or a Partnership Ads code',
        });
      }
      if (spark && value.sparkAdsExpiresAt === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sparkAdsExpiresAt'],
          message: 'The Spark Ads code needs its expiry date',
        });
      }
      if (meta && value.metaPartnershipExpiresAt === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['metaPartnershipExpiresAt'],
          message: 'The Partnership Ads code needs its expiry date',
        });
      }
    }
  });
export type PatchVideoInput = z.infer<typeof patchVideoSchema>;

export const revealAdCodeSchema = z
  .object({ kind: z.enum(AD_CODE_KINDS) })
  .strict();

/** The text fields of the multipart Day-30 claim upload (the screenshot is the `file` part). */
export const submitBonusClaimSchema = z
  .object({
    reportedOrganicViews: z
      .string()
      .trim()
      .regex(/^\d{1,10}$/, 'A whole number of views')
      .transform(Number)
      .pipe(wholeCount(2_000_000_000)),
    analyticsCapturedAt: isoDateText,
  })
  .strict();
export type SubmitBonusClaimInput = z.infer<typeof submitBonusClaimSchema>;

const sharePct = z
  .number()
  .finite()
  .min(0)
  .max(100)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, {
    message: 'At most 2 decimals',
  });

/**
 * `POST /api/admin/resellers/bonus-claims/batch-decide` (View Bonus v2 M2): APPROVE only, 1 to 50
 * distinct claims, each with the values the admin reviewed. money-service validates the same.
 */
export const bonusBatchDecisionSchema = z
  .object({
    action: z.literal('APPROVE'),
    claims: z
      .array(
        z
          .object({
            claimId: z.string().trim().min(1).max(64),
            expectedViews: wholeCount(2_000_000_000),
            expectedTargetGeoSharePct: sharePct.optional(),
            expectedBotCheckPassed: z.boolean(),
          })
          .strict()
      )
      .min(1)
      .max(BONUS_BATCH_APPROVE_MAX),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.claims.map((c) => c.claimId)).size === value.claims.length,
    { message: 'A claim is listed twice', path: ['claims'] }
  );

/**
 * The body of `PATCH /api/admin/resellers/bonus-claims/[claimId]`, validated here and then forwarded
 * (validated) to money-service, which re-validates the same rules and owns the decision.
 */
export const bonusDecisionSchema = z
  .object({
    action: z.enum(BONUS_ACTIONS),
    verifiedOrganicViews: wholeCount(2_000_000_000).optional(),
    targetGeoSharePct: sharePct.optional(),
    botCheckPassed: z.boolean().optional(),
    payoutMethod: z.enum(PAYOUT_METHODS).optional(),
    payoutReference: z.string().trim().min(3).max(120).optional(),
    paidAt: isoDateText.optional(),
    rejectReason: z.string().trim().min(10).max(1000).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const need = (field: keyof typeof value) => {
      if (value[field] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: `${field} is required for ${value.action}`,
        });
      }
    };
    if (value.action === 'APPROVE') {
      need('verifiedOrganicViews');
      // targetGeoSharePct is required only for a VIEWS_AND_GEO claim: money-service decides that
      // from the claim's stamp, which this schema cannot see
      need('botCheckPassed');
    }
    if (value.action === 'PAY') {
      need('payoutMethod');
      need('payoutReference');
      need('paidAt');
    }
    if (value.action === 'REJECT') need('rejectReason');
    if (
      value.payoutMethod === USDT_TRC20_METHOD &&
      value.payoutReference !== undefined &&
      !normalizeTxid(value.payoutReference)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['payoutReference'],
        message: 'For USDT the reference is the 64-hex TXID',
      });
    }
  })
  .transform((value) =>
    value.payoutMethod === USDT_TRC20_METHOD && value.payoutReference
      ? { ...value, payoutReference: value.payoutReference.toLowerCase() }
      : value
  );
export type BonusDecisionInput = z.infer<typeof bonusDecisionSchema>;

// View Bonus v2 M4: the admin's statement that a payout batch was funded at the bank
export const payoutBatchFundedSchema = z
  .object({
    fundedAt: z.string().datetime({ offset: true }),
    bankReference: z.string().trim().max(255).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict();

/** Admin moderation of a review: a hide needs one of the four reasons and a note. */
export const reviewDecisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('APPROVE') }).strict(),
  z
    .object({
      action: z.literal('HIDE'),
      reason: z.enum(REVIEW_REASONS),
      note: z.string().trim().min(10).max(500),
    })
    .strict(),
  z.object({ action: z.literal('RESTORE') }).strict(),
  z.object({ action: z.literal('DISMISS_REPORT') }).strict(),
]);
