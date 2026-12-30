/**
 * Request bodies and query strings of the `/api/admin/sample-codes/**` routes.
 *
 * @module lib/sample-code/schemas
 */

import { z } from 'zod';

import { SAMPLE_CODE_SETTING_DEFINITIONS } from './config';
import { SAMPLE_CODE_STATUSES } from './types';

const { ttlDays, maxBatchSize } = SAMPLE_CODE_SETTING_DEFINITIONS;

const id = z.string().min(1).max(64);

/** Optional free text: an empty string means "none". */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => (value ? value : undefined));

export const issueSampleBatchSchema = z
  .object({
    holderType: z.enum(['ADMIN', 'RESELLER']),
    resellerId: id.optional(),
    // the configured batch limit is checked inside the transaction
    count: z.number().int().min(1).max(maxBatchSize.max),
    ttlDays: z.number().int().min(ttlDays.min).max(ttlDays.max).optional(),
    campaign: optionalText(80),
    note: optionalText(500),
  })
  .strict()
  .refine(
    (body) =>
      (body.holderType === 'RESELLER') === (body.resellerId !== undefined),
    { message: 'resellerId is required for a reseller holder only' }
  );

export type IssueSampleBatchInput = z.infer<typeof issueSampleBatchSchema>;

export const revokeSampleSchema = z
  .object({ reason: z.string().trim().min(10).max(1000) })
  .strict();

/** Ending or restoring one account's sample from a cluster finding (order T2b). */
export const sampleMemberActionSchema = z
  .object({
    userId: z.string().min(1).max(64),
    reason: z.string().trim().min(10).max(1000),
  })
  .strict();

export const handedOutSchema = z
  .object({ note: z.string().trim().max(80).optional() })
  .strict();

/** Query of `GET /api/admin/sample-codes` (and the holder filter of the batch list). */
export const sampleCodeSearchSchema = z.object({
  holderType: z.enum(['ADMIN', 'RESELLER']).optional(),
  resellerId: id.optional(),
  /** `1` = only the codes the signed-in admin holds. */
  mine: z.literal('1').optional(),
  status: z.enum(SAMPLE_CODE_STATUSES).optional(),
  batchId: id.optional(),
  last4: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[2-9A-HJKMNP-Z]{4}$/, 'Enter the last 4 characters of a code')
    .optional(),
});

export type SampleCodeSearch = z.infer<typeof sampleCodeSearchSchema>;

/** Empty query parameters are "not set". */
export function queryOf(url: URL): Record<string, string> {
  return Object.fromEntries(
    [...url.searchParams.entries()].filter(([, value]) => value !== '')
  );
}
