/**
 * zod schemas of the reseller application (Milestone 6c): the public form and the admin actions.
 * Pure: no database, no I/O (the browser form imports the constants).
 *
 * @module lib/reseller/application-schemas
 */

import { z } from 'zod';

import {
  APPLICATION_STATUSES,
  DOCUMENT_KINDS,
  MAX_DOCUMENT_BYTES,
  MAX_SOCIAL_URLS,
  MESSAGING_CHANNELS,
  OPEN_APPLICATION_STATUSES,
  PAYOUT_METHODS,
  PHONE_VERIFICATION_METHODS,
  PRIMARY_PLATFORMS,
  type DocumentKind,
} from '@/lib/reseller/application-constants';
import {
  ADMIN_CHECK_ITEM_IDS,
  CHECK_ITEMS,
  CHECK_RESULTS,
  normalizeIdNumber,
  type CheckItemId,
} from '@/lib/reseller/application-scoring';
import { parseHttpsUrl } from '@/lib/reseller/urls';
import { tronAddressSchema } from '@/lib/reseller/usdt';

export const PDPA_CONSENT_VERSION = '2026-12-20-v1';

export {
  APPLICATION_STATUSES,
  DOCUMENT_KINDS,
  MAX_DOCUMENT_BYTES,
  MAX_SOCIAL_URLS,
  OPEN_APPLICATION_STATUSES,
  PHONE_VERIFICATION_METHODS,
  type DocumentKind,
};

const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === '' ? undefined : v));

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

/** Spaces, dashes, dots and brackets are dropped before the E.164 check. */
export const e164PhoneSchema = z
  .string()
  .trim()
  .max(30)
  .transform((value) => value.replace(/[\s().-]/g, ''))
  .refine((value) => /^\+[1-9]\d{6,14}$/.test(value), {
    message: 'Enter the number with its country code, for example +66812345678',
  });

const channel = z.enum(MESSAGING_CHANNELS);
const uploadId = z.string().uuid();

/**
 * The submit body. Unknown keys are dropped (zod's default), so a `contactEmail`, a score or a
 * status sent by a client is never read: the e-mail comes from the session.
 */
export const submitApplicationSchema = z
  .object({
    fullLegalName: text(200),
    residentialAddress: text(500),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/),
    phone: e164PhoneSchema,
    messagingChannel: channel,
    messagingHandle: text(120),
    secondaryMessagingChannel: z
      .union([channel, z.literal('')])
      .optional()
      .transform((v) => (v === '' ? undefined : v)),
    secondaryMessagingHandle: optionalText(120),
    idNumber: text(40).refine((v) => normalizeIdNumber(v).length >= 5, {
      message: 'Enter the ID or passport number',
    }),
    socialChannelUrls: z.array(httpsUrl).min(1).max(MAX_SOCIAL_URLS),
    registeredTronWallet: tronAddressSchema,
    bankName: text(120),
    bankBranch: text(120),
    bankAccountHolder: text(200),
    bankAccountNumber: text(64).refine(
      (v) => v.replace(/\D/g, '').length >= 4,
      { message: 'Enter the account number' }
    ),
    wiseAccount: optionalText(200),
    skrillAccount: optionalText(200),
    publicDirectoryConsent: z.boolean().default(false),
    publicContactChannel: z
      .union([channel, z.literal('')])
      .optional()
      .transform((v) => (v === '' ? undefined : v)),
    publicContactHandle: optionalText(120),
    idUploadId: uploadId,
    bankUploadId: uploadId,
    poaUploadId: uploadId,
    utilityBillIssuedOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date on the bill')
      .refine(
        (v) =>
          !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) &&
          new Date(`${v}T00:00:00Z`).toISOString().startsWith(v),
        { message: 'Enter the date on the bill' }
      ),
    pdpaConsentAccepted: z.literal(true),
    turnstileToken: z.string().max(2048).optional(),
  })
  .superRefine((value, ctx) => {
    if (
      Boolean(value.secondaryMessagingChannel) !==
      Boolean(value.secondaryMessagingHandle)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['secondaryMessagingHandle'],
        message: 'Give both the second app and the handle, or neither',
      });
    }
  });
export type SubmitApplicationInput = z.infer<typeof submitApplicationSchema>;

export const verifyPhoneSchema = z.object({
  method: z.enum(PHONE_VERIFICATION_METHODS),
  note: optionalText(500),
});

const checklistItemInput = z.object({
  result: z.enum(CHECK_RESULTS),
  note: optionalText(500),
});

/**
 * Only the lines an admin decides. Automatic lines and unknown lines are refused; any other key in
 * the body (a score, a tier, a gate flag) is dropped.
 */
export const updateChecklistSchema = z.object({
  items: z.record(z.string(), checklistItemInput).superRefine((items, ctx) => {
    const keys = Object.keys(items);
    if (keys.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Nothing to change',
      });
    }
    for (const key of keys) {
      if (!(ADMIN_CHECK_ITEM_IDS as string[]).includes(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: 'Not a line an admin sets',
        });
      } else if (
        items[key]?.result === 'PARTIAL' &&
        CHECK_ITEMS[key as CheckItemId].partial === null
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: 'This line has no partial score',
        });
      }
    }
  }),
});

export const decideApplicationSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('APPROVE'),
    decisionNote: optionalText(1000),
  }),
  z.object({
    decision: z.literal('REJECT'),
    rejectionReason: text(1000),
    decisionNote: optionalText(1000),
  }),
]);

/** The fields an admin adds to turn an approved application into a reseller profile. */
export const onboardApplicationSchema = z.object({
  partnerHandle: text(12),
  primaryPlatform: z.enum(PRIMARY_PLATFORMS),
  payoutMethod: z.enum(PAYOUT_METHODS),
  payoutAccount: optionalText(200),
});
