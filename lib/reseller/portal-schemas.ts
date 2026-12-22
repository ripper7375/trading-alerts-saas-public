/**
 * Body validation of the self-serve reseller routes (Milestone 5). Strict: unknown keys are
 * refused, and there is no `resellerId` anywhere (the reseller comes from the session).
 */

import { z } from 'zod';

import {
  patchVideoSchema,
  reportSoldSchema,
  submitVideoSchema,
  type PatchVideoInput,
  type SubmitVideoInput,
} from './admin-schemas';
import { EVIDENCE_VIDEO_CONTENT_TYPES } from './evidence-config';
import { tronAddressSchema, usdtTxidSchema } from './usdt';

/**
 * `{ contentType, bytes }`: what the browser is about to PUT (View Bonus v2 M2). The size limit is
 * checked in the operation, so it answers 413 with the limit.
 */
export const portalEvidenceUploadSchema = z
  .object({
    contentType: z.enum(EVIDENCE_VIDEO_CONTENT_TYPES),
    bytes: z.number().int().positive(),
  })
  .strict();

/** `{ uploadId }`: file the claim on a recording already PUT. No views, no date: none is typed. */
export const portalVideoClaimSchema = z
  .object({ uploadId: z.string().trim().min(1).max(64) })
  .strict();

/** A checkout covers 1 to this many codes (the same cap money-service applies). */
export const PORTAL_CHECKOUT_MAX_CODES = 50;

export const portalCheckoutSchema = z
  .object({
    codeIds: z
      .array(z.string().trim().min(1).max(64))
      .min(1)
      .max(PORTAL_CHECKOUT_MAX_CODES),
  })
  .strict()
  .refine((value) => new Set(value.codeIds).size === value.codeIds.length, {
    message: 'A code is listed twice',
    path: ['codeIds'],
  });

/**
 * `{ codeIds, txid, sourceAddress?, remittedAt? }`: the reseller submits a USDT/TRC-20 transfer.
 * No amount: the server computes it from the contract price.
 */
export const portalUsdtSubmitSchema = z
  .object({
    codeIds: z
      .array(z.string().trim().min(1).max(64))
      .min(1)
      .max(PORTAL_CHECKOUT_MAX_CODES),
    txid: usdtTxidSchema,
    sourceAddress: tronAddressSchema.optional(),
    remittedAt: z.string().trim().min(1).pipe(z.coerce.date()).optional(),
  })
  .strict()
  .refine((value) => new Set(value.codeIds).size === value.codeIds.length, {
    message: 'A code is listed twice',
    path: ['codeIds'],
  });

/** `{ codeIds, soldAt? }`: the reseller reports unpaid codes as sold (starts the remittance SLA). */
export const portalReportSoldSchema = reportSoldSchema;

/** Everything a reseller may do to a video: draft it, publish it once approved, store ad codes. */
export const PORTAL_VIDEO_ACTIONS = [
  'submit',
  'publish',
  'set_ad_codes',
] as const;

export type PortalVideoBody =
  | { action: 'submit'; input: SubmitVideoInput }
  | { action: 'patch'; input: PatchVideoInput };

/**
 * `{ platform, title, captionText?, draftUrl }` (optionally with `action: 'submit'`) drafts a
 * video; `{ action: 'publish' | 'set_ad_codes', videoId, ... }` updates one. The admin-only
 * actions (`review`, `strike`) can never be reached from here: they are refused before parsing.
 */
export function parsePortalVideoBody(raw: unknown): PortalVideoBody {
  const body =
    raw !== null && typeof raw === 'object'
      ? (raw as Record<string, unknown>)
      : {};
  const action = body['action'];
  if (action === 'publish' || action === 'set_ad_codes') {
    return { action: 'patch', input: patchVideoSchema.parse(body) };
  }
  if (action !== undefined && action !== 'submit') {
    throw new z.ZodError([
      {
        code: z.ZodIssueCode.custom,
        path: ['action'],
        message: 'Unknown action',
      },
    ]);
  }
  const { action: _ignored, ...fields } = body;
  void _ignored;
  return { action: 'submit', input: submitVideoSchema.parse(fields) };
}

// View Bonus v2 M4: the reseller's Wise payout recipient (money-service validates it again)
export const portalWiseRecipientSchema = z
  .object({
    targetCurrency: z.string().regex(/^[A-Z]{3}$/),
    recipientCountry: z.string().regex(/^[A-Z]{2}$/),
    legalType: z.enum(['PRIVATE', 'BUSINESS']),
    accountHolderName: z.string().trim().min(1).max(255),
    requirementsType: z.string().trim().min(1).max(100),
    details: z.record(z.string(), z.unknown()),
  })
  .strict();

export const portalWiseRequirementsSchema = z.object({
  targetCurrency: z.string().regex(/^[A-Z]{3}$/),
});

export const portalWiseRefreshSchema = z
  .object({
    quoteId: z.string().min(1).max(100),
    partial: z.record(z.string(), z.unknown()),
  })
  .strict();
