/**
 * The signal envelope (design v1.2 §8.1): one record an emitter publishes to the `ub:sig` stream.
 * It carries RAW identifiers (ip, did, fp); the engine HMACs them on ingestion (UB-D9), so only
 * `operation-service` holds the hashing key. Emitters in all four runtimes validate against this
 * one schema (a parity test replaces copy-paste, UB-F5).
 *
 * The shape is strict on purpose: an unknown key or an unknown `v` is rejected, because a new
 * field means a new version, and the evidence is hostile text by construction (design §8.10).
 */

import { z } from 'zod';

import { isUbRuleId, type UbRuleId } from './rules';

/** The envelope version this build reads and writes. */
export const UB_ENVELOPE_VERSION = 1 as const;

/** The four emitting runtimes (design §7.1). */
export const UB_SIGNAL_SOURCES = [
  'proxy',
  'web-api',
  'operation-service',
  'money-service',
] as const;

export type UbSignalSource = (typeof UB_SIGNAL_SOURCES)[number];

export const UB_AUTH_KINDS = ['cookie', 'bearer', 'none'] as const;

export type UbAuthKind = (typeof UB_AUTH_KINDS)[number];

/** `Sec-Fetch-Site` values (the header can also be absent: leave `fetchSite` out). */
export const UB_FETCH_SITES = [
  'same-origin',
  'same-site',
  'cross-site',
  'none',
] as const;

export type UbFetchSite = (typeof UB_FETCH_SITES)[number];

/** Design §8.10: the sanitised excerpt is at most 200 characters. */
export const UB_EXCERPT_MAX_CHARS = 200;

/** Design §8.10: at most 2 KB per signal. Checked on the JSON text, in characters. */
export const UB_SIGNAL_MAX_JSON_CHARS = 2048;

const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

// Control characters (C0, DEL, C1) and bidirectional or invisible formatting characters. The
// emitter strips them (design §8.10); a signal that still carries one is refused.
const FORBIDDEN_EXCERPT_CHARS =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/;

// The same characters for removal, the Arabic letter mark (a direction mark) too, and half of a
// surrogate pair.
const EXCERPT_REMOVALS =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** What `evidence.excerpt` and `evidence.field` may hold of a hostile value (design §8.10). */
export function toUbExcerpt(
  value: string,
  max: number = UB_EXCERPT_MAX_CHARS
): string {
  const clean = value.replace(EXCERPT_REMOVALS, '');
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1) : cut;
}

const shortText = (max: number) => z.string().min(1).max(max);

const ulidSchema = z.string().regex(ULID_PATTERN, 'must be a ULID');

const ruleIdSchema = z.custom<UbRuleId>((value) => isUbRuleId(value), {
  message: 'unknown ruleId',
});

const ctxSchema = z
  .object({
    method: z
      .string()
      .regex(/^[A-Z]{3,10}$/, 'must be an upper-case HTTP method'),
    /** The route template (`/api/alerts/[id]`), never the raw URL. */
    route: shortText(512),
    status: z.number().int().min(100).max(599).optional(),
    requestId: shortText(128).optional(),
    fetchSite: z.enum(UB_FETCH_SITES).optional(),
  })
  .strict();

const netSchema = z
  .object({
    /** Raw address, hashed by the engine. `null` when no trustworthy address exists. */
    ip: shortText(64).nullable(),
    /** The header the address came from (`resolveClientIp().source`). */
    ipSource: shortText(64).nullable(),
    asn: z.number().int().min(0).max(4294967295).nullable().optional(),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/, 'must be an ISO 3166-1 alpha-2 code')
      .nullable()
      .optional(),
  })
  .strict();

const deviceSchema = z
  .object({
    /** Device-cookie id, hashed by the engine. */
    did: shortText(128).nullable().optional(),
    /** Client fingerprint hash, hashed again by the engine. */
    fp: shortText(128).nullable().optional(),
    os: shortText(64).nullable().optional(),
    osMajor: shortText(32).nullable().optional(),
    browser: shortText(64).nullable().optional(),
    uaHash: shortText(128).nullable().optional(),
  })
  .strict();

const evidenceSchema = z
  .object({
    field: shortText(128).optional(),
    matchClass: shortText(64).optional(),
    excerpt: z
      .string()
      .max(UB_EXCERPT_MAX_CHARS)
      .refine((text) => !FORBIDDEN_EXCERPT_CHARS.test(text), {
        message: 'excerpt must not contain control or bidirectional characters',
      })
      .optional(),
    valueSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/, 'must be a lower-case SHA-256 hex digest')
      .optional(),
  })
  .strict();

export const ubSignalEnvelopeSchema = z
  .object({
    v: z.literal(UB_ENVELOPE_VERSION),
    id: ulidSchema,
    ts: z.string().datetime(),
    src: z.enum(UB_SIGNAL_SOURCES),
    ruleId: ruleIdSchema,
    /** The verified user id, or null. Never a claimed id from an unverified token (§8.2 rule 1). */
    userId: shortText(64).nullable(),
    attributable: z.boolean(),
    authKind: z.enum(UB_AUTH_KINDS),
    ctx: ctxSchema,
    net: netSchema,
    device: deviceSchema.optional(),
    evidence: evidenceSchema.optional(),
  })
  .strict()
  .refine((envelope) => !envelope.attributable || envelope.userId !== null, {
    message: 'an attributable signal needs a userId',
    path: ['userId'],
  })
  .refine(
    (envelope) => JSON.stringify(envelope).length <= UB_SIGNAL_MAX_JSON_CHARS,
    {
      message: `signal exceeds ${UB_SIGNAL_MAX_JSON_CHARS} characters`,
    }
  );

export type UbSignalEnvelope = z.infer<typeof ubSignalEnvelopeSchema>;

export type UbSignalContext = z.infer<typeof ctxSchema>;
export type UbSignalNet = z.infer<typeof netSchema>;
export type UbSignalDevice = z.infer<typeof deviceSchema>;
export type UbSignalEvidence = z.infer<typeof evidenceSchema>;

export function parseUbSignalEnvelope(input: unknown) {
  return ubSignalEnvelopeSchema.safeParse(input);
}
