/**
 * The request bodies of the Remittance Agent routes (Milestone 3). Every object is `.strict()`:
 * an unknown field is a 400, never silently dropped. Text is trimmed and amounts are plain decimal
 * text, so what reaches the strict setting parser and the database CHECKs is already clean.
 *
 * @module remittance/remittance.schemas
 */

import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

import {
  REMITTANCE_SETTING_DEFINITIONS,
  REMITTANCE_SETTING_NAMES,
  type RemittanceSettingName,
} from './remittance-config.rules';
import { CLOCK_TIME, WEEKDAY_KEYS, type WeekdayKey } from './remittance-hours';

export function parseBody<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  body: unknown
): T {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new BadRequestException({
      error: 'Invalid request body',
      code: 'INVALID_INPUT',
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
  }
  return parsed.data;
}

// ─── Building blocks ───────────────────────────────────────────────────────────

/** A trimmed, non-empty line of text without control characters. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\u0000-\u001f\u007f]+$/, 'Control characters are not allowed');

/**
 * A non-negative amount as plain decimal text ("12.5"): no sign, exponent, padding or leading
 * zero, at most `decimals` places and `intDigits` before the point (the column widths).
 */
const amount = (decimals: number, intDigits = 12) =>
  z
    .union([z.string(), z.number()])
    .transform((value) => String(value).trim())
    .pipe(
      z
        .string()
        .regex(
          new RegExp(
            `^(?:0|[1-9][0-9]{0,${intDigits - 1}})(?:\\.[0-9]{1,${decimals}})?$`
          ),
          `Not a plain amount with at most ${decimals} decimals`
        )
    );

const positiveAmount = (decimals: number, intDigits = 12) =>
  amount(decimals, intDigits).refine(
    (v) => Number(v) > 0,
    'Must be above zero'
  );

/**
 * A transaction hash or provider reference, as stored: trimmed and lower-case, with no space
 * inside (the database compares references without case and refuses spaces).
 */
export const externalReference = z
  .string()
  .trim()
  .toLowerCase()
  .min(4)
  .max(128)
  .regex(/^[!-~]+$/, 'A reference is printable characters with no spaces');

export const TRON_TX_HASH = /^[0-9a-f]{64}$/;

const id = z.string().trim().min(1).max(64);
const reason = text(500);
const currency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/);
const isoDate = z
  .string()
  .trim()
  .datetime({ offset: true })
  .transform((value) => new Date(value));

const plainObject = z
  .record(z.unknown())
  .refine((value) => JSON.stringify(value).length <= 20_000, 'Too large');

const timezone = text(64).refine((value) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, 'Not a timezone');

// ─── Operating hours ───────────────────────────────────────────────────────────

const clock = z.string().regex(CLOCK_TIME, 'A time is HH:mm');
const window = z
  .tuple([clock, clock])
  // Two-digit hours and minutes compare as text; 24:00 is the latest.
  .refine(([start, end]) => start < end, 'A window ends after it starts');

const holidayList = z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(366);

/** `{ "mon": [["09:00","18:00"]], ... }`; see remittance-hours for how it is read. */
export const operatingHoursSchema = z
  .object(
    Object.fromEntries(
      WEEKDAY_KEYS.map((day) => [day, z.array(window).max(6).optional()])
    ) as Record<WeekdayKey, z.ZodOptional<z.ZodArray<typeof window>>>
  )
  .strict();

export const availabilitySchema = z
  .object({
    isOnline: z.boolean().optional(),
    acceptsOffHours: z.boolean().optional(),
    operatingHours: operatingHoursSchema.optional(),
    holidays: holidayList.optional(),
  })
  .strict()
  .refine(
    (value) => Object.values(value).some((v) => v !== undefined),
    'Nothing to change'
  );

export type AvailabilityUpdate = z.infer<typeof availabilitySchema>;

// ─── Orders ────────────────────────────────────────────────────────────────────

/** Nothing about money is accepted from the customer: the server prices the order. */
export const orderCreateSchema = z
  .object({
    countryCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/),
    entrySource: z.enum(['FB', 'IG', 'X', 'TT', 'WEB', 'OTHER']).default('WEB'),
  })
  .strict();

export type OrderCreate = z.infer<typeof orderCreateSchema>;

// ─── Settings and countries ────────────────────────────────────────────────────

export const settingsPatchSchema = z
  .object({
    settings: z
      .object(
        Object.fromEntries(
          REMITTANCE_SETTING_NAMES.map((name) => [
            name,
            z.union([z.string(), z.number(), z.boolean()]).optional(),
          ])
        ) as Record<
          RemittanceSettingName,
          z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodNumber, z.ZodBoolean]>>
        >
      )
      .strict()
      .refine(
        (value) => Object.values(value).some((v) => v !== undefined),
        'Nothing to change'
      ),
    reason: reason.optional(),
  })
  .strict();

export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

const bounds = (
  name:
    | 'paymentTtlMinutes'
    | 'slaOperatingSeconds'
    | 'urgentGraceSeconds'
    | 'appealWindowBusDays'
) => {
  const { min, max } = REMITTANCE_SETTING_DEFINITIONS[name];
  return z.number().int().min(min).max(max);
};

export const countryPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    currencyCode: currency.optional(),
    fxRiskTier: z.enum(['TIER_1', 'TIER_2', 'TIER_3']).optional(),
    fxBufferPct: amount(4, 2).optional(),
    allowedSettlementRails: z
      .array(z.enum(['USDT', 'WISE_BUSINESS', 'TH_BANK_DIRECT']))
      .min(1)
      .max(3)
      .refine((v) => new Set(v).size === v.length, 'A rail is listed twice')
      .optional(),
    thailandRoutingMode: z
      .enum(['DIRECT_ONLY', 'AGENT_ONLY', 'HYBRID_OVERFLOW'])
      .nullable()
      .optional(),
    /** `null` clears it (the global fee applies). The column and this check allow 10 to 20. */
    agentFeePctOverride: amount(4, 2)
      .refine((v) => Number(v) >= 10 && Number(v) <= 20, 'Between 10 and 20')
      .nullable()
      .optional(),
    maxDeficitCapUsd: amount(2, 10).optional(),
    minTopupBatchUsd: positiveAmount(2, 10).optional(),
    paymentTtlMinutes: bounds('paymentTtlMinutes').optional(),
    slaOperatingSeconds: bounds('slaOperatingSeconds').optional(),
    urgentGraceSeconds: bounds('urgentGraceSeconds').optional(),
    appealWindowBusDays: bounds('appealWindowBusDays').optional(),
    requiresUniqueCode: z.boolean().optional(),
    newPayeeAffinityDays: z.number().int().min(0).max(30).optional(),
    railRules: plainObject.optional(),
    minHealthyAgents: z.number().int().min(1).max(100).optional(),
    reason: reason.optional(),
  })
  .strict();

export type CountryPatch = z.infer<typeof countryPatchSchema>;

// ─── Agents, reviews, rail accounts ────────────────────────────────────────────

export const agentCreateSchema = z
  .object({
    userEmail: z.string().trim().toLowerCase().email().max(254),
    countryCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/),
    agentHandle: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9_-]{2,39}$/),
    legalName: text(200),
    entityName: text(200).optional(),
    timezone,
    operatingHours: operatingHoursSchema,
    holidays: holidayList.default([]),
    maxConcurrentTickets: z.number().int().min(1).max(1000),
    hardCapPendingUsdt: positiveAmount(6),
    replenishThresholdUsdt: amount(6),
    /** Design section 7: 14 to 30 days. */
    clawbackHoldDays: z.number().int().min(14).max(30),
    agreementTemplateVersion: text(40),
    agreementLang: z.string().trim().min(2).max(10),
    kycDetails: plainObject.optional(),
  })
  .strict();

export type AgentCreate = z.infer<typeof agentCreateSchema>;

export const creditReviewSchema = z
  .object({
    reviewType: z.enum(['ONBOARDING', 'PERIODIC', 'DYNAMIC_ALERT']),
    staticScore: z.number().int().min(0).max(100).optional(),
    dynamicScore: z.number().int().min(0).max(100).optional(),
    scoreBreakdown: plainObject,
    creditBureauName: text(120).optional(),
    bureauRefHash: z
      .string()
      .trim()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    videoCallCompletedAt: isoDate.optional(),
    decision: z.enum([
      'APPROVED_A',
      'APPROVED_B',
      'APPROVED_C',
      'HOLD',
      'REJECT',
    ]),
    notes: text(2000).optional(),
  })
  .strict();

export type CreditReviewInput = z.infer<typeof creditReviewSchema>;

export const agentStatusSchema = z
  .object({
    action: z.enum(['activate', 'suspend', 'terminate']),
    reason,
  })
  .strict();

export type AgentStatusInput = z.infer<typeof agentStatusSchema>;

export const railAccountAdminSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('verify'),
      /** The admin sent the micro-test transfer and saw it arrive under the right name. */
      microTestPassed: z.literal(true),
      reason,
    })
    .strict(),
  z.object({ action: z.literal('freeze'), reason }).strict(),
  z.object({ action: z.literal('retire'), reason }).strict(),
  z.object({ action: z.literal('reveal'), reason }).strict(),
]);

export type RailAccountAdminInput = z.infer<typeof railAccountAdminSchema>;

export const agentRailAccountSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('add'),
      railCode: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9_]{2,40}$/),
      bankOrWalletName: text(120),
      holderNameLegal: text(200),
      accountIdentifier: text(200),
      extraMeta: plainObject.optional(),
      kycTierLabel: text(60).optional(),
      accountAgeMonths: z.number().int().min(0).max(1200).optional(),
      dailyReceiveLimitLocal: positiveAmount(2, 14).optional(),
      monthlyReceiveLimitLocal: positiveAmount(2, 14).optional(),
    })
    .strict(),
  z.object({ action: z.literal('pause'), railAccountId: id }).strict(),
]);

export type AgentRailAccountInput = z.infer<typeof agentRailAccountSchema>;

// ─── Top-ups ───────────────────────────────────────────────────────────────────

export const topupSubmitSchema = z
  .object({
    rail: z.enum(['USDT', 'WISE_BUSINESS', 'TH_BANK_DIRECT']),
    network: z.enum(['TRC20', 'BEP20', 'ARBITRUM', 'POLYGON']).optional(),
    txHashOrProviderRef: externalReference,
    sourceAddressOrAccount: text(200).optional(),
    expectedUsdValue: positiveAmount(2),
    localAmountSent: positiveAmount(2, 14).optional(),
    localCurrency: currency.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    // Same rule as the database: USDT names its network, nothing else may.
    if (value.rail === 'USDT' && !value.network) {
      issue('network', 'USDT needs a network');
    }
    if (value.rail !== 'USDT' && value.network) {
      issue('network', 'Only USDT has a network');
    }
    if (
      value.rail === 'USDT' &&
      value.network === 'TRC20' &&
      !TRON_TX_HASH.test(value.txHashOrProviderRef)
    ) {
      issue(
        'txHashOrProviderRef',
        'A TRON transaction hash is 64 hex characters'
      );
    }
  });

export type TopupSubmit = z.infer<typeof topupSubmitSchema>;

export const topupConfirmSchema = z
  .object({
    netReceivedUsdt: positiveAmount(6),
    allocatedToLockedUsdt: amount(6),
    allocatedToFloatUsdt: amount(6),
    /** Stated by the admin, also when there was none: no figure is assumed. */
    transferFeeUsd: amount(2, 10),
    appliedFxRate: positiveAmount(8, 10).optional(),
    confirmations: z.number().int().min(0).max(1_000_000_000).optional(),
    /** USDT only: the KYT screening result. FLAGGED holds the money, crediting nothing. */
    kytResult: z.enum(['CLEAN', 'FLAGGED']).optional(),
    note: reason.optional(),
  })
  .strict();

export type TopupConfirm = z.infer<typeof topupConfirmSchema>;

export const reasonSchema = z.object({ reason }).strict();

// ─── Withdrawals ───────────────────────────────────────────────────────────────

export const withdrawalRequestSchema = z
  .object({
    amountUsdt: positiveAmount(6),
    rail: z.enum(['USDT', 'WISE_BUSINESS']),
    network: z.enum(['TRC20', 'BEP20', 'ARBITRUM', 'POLYGON']).optional(),
    /** A TRON address, or the Wise recipient's e-mail or account reference. */
    destination: text(200),
  })
  .strict()
  .superRefine((value, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (value.rail === 'USDT' && !value.network) {
      issue('network', 'USDT needs a network');
    }
    if (value.rail !== 'USDT' && value.network) {
      issue('network', 'Only USDT has a network');
    }
  });

export type WithdrawalRequest = z.infer<typeof withdrawalRequestSchema>;

export const withdrawalMarkPaidSchema = z
  .object({
    txHashOrRef: externalReference,
    /** The network or provider fee, stated also when there was none. */
    feeUsdt: amount(6),
  })
  .strict();

export type WithdrawalMarkPaid = z.infer<typeof withdrawalMarkPaidSchema>;

// ─── Treasury import ───────────────────────────────────────────────────────────

const treasuryRowSchema = z
  .object({
    direction: z.enum([
      'DEPOSIT',
      'OFFRAMP_OUT',
      'EXCHANGE_TRANSFER',
      'WISE_IN',
      'WISE_OUT',
    ]),
    rail: z.enum(['USDT', 'WISE_BUSINESS', 'TH_BANK']),
    network: z.enum(['TRC20', 'BEP20', 'ARBITRUM', 'POLYGON']).optional(),
    asset: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,10}$/),
    amount: positiveAmount(8),
    fee: amount(8).optional(),
    txHashOrRef: externalReference,
    valueThb: amount(2).optional(),
    valueUsd: amount(2).optional(),
    txDateUtc: isoDate,
  })
  .strict()
  .superRefine((value, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['network'],
        message,
      });
    if (value.rail === 'USDT' && !value.network) issue('USDT needs a network');
    if (value.rail !== 'USDT' && value.network)
      issue('Only USDT has a network');
  });

/**
 * The most rows of one request. The service keeps Nest's 100 KB body limit (its webhooks share the
 * parser), and this many of the longest rows fit under it; a longer export is sent in parts, which
 * is safe because repeats are dropped.
 */
export const TREASURY_IMPORT_MAX_ROWS = 200;

export const treasuryImportSchema = z
  .object({
    rows: z.array(treasuryRowSchema).min(1).max(TREASURY_IMPORT_MAX_ROWS),
  })
  .strict();

export type TreasuryRow = z.infer<typeof treasuryRowSchema>;

// ─── Deciding an order (Milestone 4c) ──────────────────────────────────────────

/** How long a slow bank rail may hold a ticket (design section 3.3, step 7). */
export const PENDING_CLEARING_HOURS = { min: 24, max: 48 } as const;

/** The agent states that they looked at their own bank app. */
export const agentConfirmSchema = z
  .object({ bankChecked: z.literal(true) })
  .strict();

export const agentPendingClearingSchema = z
  .object({
    hours: z
      .number()
      .int()
      .min(PENDING_CLEARING_HOURS.min)
      .max(PENDING_CLEARING_HOURS.max),
  })
  .strict();

export type AgentPendingClearing = z.infer<typeof agentPendingClearingSchema>;

export const agentRejectSchema = z
  .object({
    reasonCode: z.enum([
      'NOT_RECEIVED',
      'SENDER_MISMATCH',
      'SUSPECTED_FAKE',
      'OTHER',
    ]),
    notes: text(500).optional(),
  })
  .strict();

export type AgentReject = z.infer<typeof agentRejectSchema>;

export const agentAmountMismatchSchema = z
  .object({
    actualReceivedLocal: positiveAmount(2, 14),
    notes: text(500).optional(),
  })
  .strict();

export type AgentAmountMismatch = z.infer<typeof agentAmountMismatchSchema>;

export const adminDecisionSchema = z
  .object({
    action: z.enum(['confirm', 'reject']),
    reason,
    /** With `reject`: record the proof as fake. */
    fraud: z.boolean().optional(),
  })
  .strict();

export type AdminDecision = z.infer<typeof adminDecisionSchema>;
