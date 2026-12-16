/**
 * zod schemas for the `/api/admin/resellers/**` bodies (Milestone 3). Pure: no database, no I/O.
 * The four forwarded routes validate with the SAME schemas money-service re-checks
 * (`money-service/src/reseller/reseller-admin.controller.ts`): amounts are JSON numbers with at
 * most 2 decimals, `paidAt` is an ISO date, the refund reason is one of three words.
 */

import { z } from 'zod';

import { AGREEMENT_LANGUAGES } from '@/lib/reseller/agreement-template';
import { PARTNER_HANDLE_PATTERN } from '@/lib/reseller/code-generator';
import { parseHttpsUrl } from '@/lib/reseller/urls';

export const PRIMARY_PLATFORMS = [
  'TIKTOK',
  'INSTAGRAM_REELS',
  'YOUTUBE_SHORTS',
] as const;
export const MESSAGING_CHANNELS = [
  'LINE',
  'TELEGRAM',
  'WHATSAPP',
  'ZALO',
  'MESSENGER',
] as const;
/** Phase 1 payout and remittance rails (`STRIPE_CHECKOUT` is a Phase 2 settlement method only). */
export const PAYOUT_METHODS = ['SKRILL', 'WISE'] as const;
export const SETTLEMENT_METHODS = ['SKRILL', 'WISE'] as const;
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
  .strict();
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
]);
export type PatchResellerInput = z.infer<typeof patchResellerSchema>;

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
    /** The Skrill / Wise transaction reference (the anti-replay anchor if no slip is sent). */
    externalTransactionRef: optionalText(120),
    /** 1..N PENDING_PAYMENT codes to bind (their ids). */
    codeIds: z.array(text(60)).min(1).max(50),
    notes: optionalText(1000),
  })
  .strict();

export const confirmSettlementSchema = z
  .object({
    expectedUnitPriceUsd: usdAmount,
    amountReceivedUsd: usdAmount,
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
