/**
 * Private R2 storage for the Reseller program (Milestone 3): a prefix-enforcing wrapper over
 * `lib/storage/r2.ts`. Every key a Reseller route touches lives under one of these prefixes, and
 * every read, signed URL and delete asserts that prefix first, so a tampered column (a profile
 * pointing at `transfer-slips/...` or `../`) can never make an admin route sign or delete
 * somebody else's object (C-07, C-08).
 *
 *   reseller-slips/       payment proof images (<= 4 MB JPEG / PNG / WebP; deleted after 90 days)
 *   reseller-analytics/   Day-30 Audience Analytics screenshots (Milestone 4; deleted 90 days after the decision)
 *   reseller-evidence/    screen recordings (View Bonus v2 M2), in the DEDICATED evidence bucket
 *   reseller-contracts/   signed agreement PDFs (kept 7 years)
 *   reseller-tax-docs/    W-8BEN PDFs (kept 7 years)
 *   reseller-kyc-id/      applicant ID or passport (Milestone 6c; purged 90 days after a rejection)
 *   reseller-kyc-bank/    bank book cover or digital-bank profile (same rule)
 *   reseller-kyc-poa/     utility bill (same rule)
 *
 * Content type always comes from the bytes (magic numbers), never from the browser.
 */

import { createHash } from 'crypto';

import {
  deleteObject,
  getObjectRange,
  getObjectStream,
  getSignedEvidenceUploadUrl,
  getSignedObjectUrl,
  headPrivateObject,
  putPrivateObject,
} from '@/lib/storage/r2';
import { checkSlipImage, slipSha256 } from '@/lib/transfer/slip-image';

export const RESELLER_PREFIXES = {
  slips: 'reseller-slips/',
  // a buyer's proof of payment on a problem case, not a reseller's remittance slip
  problemSlips: 'reseller-problem-slips/',
  analytics: 'reseller-analytics/',
  evidence: 'reseller-evidence/',
  contracts: 'reseller-contracts/',
  taxDocs: 'reseller-tax-docs/',
  kycId: 'reseller-kyc-id/',
  kycBank: 'reseller-kyc-bank/',
  kycPoa: 'reseller-kyc-poa/',
} as const;

export type ResellerPrefix =
  (typeof RESELLER_PREFIXES)[keyof typeof RESELLER_PREFIXES];

export const MAX_PDF_BYTES = 4 * 1024 * 1024;

export class ResellerStorageKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResellerStorageKeyError';
  }
}

const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/;

/**
 * Throws unless `key` is a plain key under `prefix`: no traversal, no empty segment, no leading
 * slash, nothing outside `[A-Za-z0-9._-/]`.
 */
export function assertKeyUnderPrefix(
  key: unknown,
  prefix: ResellerPrefix
): asserts key is string {
  if (typeof key !== 'string' || !key.startsWith(prefix)) {
    throw new ResellerStorageKeyError('Key is outside the allowed prefix');
  }
  if (
    !SAFE_KEY.test(key) ||
    key.includes('..') ||
    key.includes('//') ||
    key.endsWith('/') ||
    key.length > 300
  ) {
    throw new ResellerStorageKeyError('Key is not a plain object key');
  }
}

export type PdfCheck =
  | { ok: true; contentType: 'application/pdf'; extension: 'pdf' }
  | { ok: false; reason: 'TOO_LARGE' | 'NOT_A_PDF' };

/** `%PDF-` magic and at most 4 MB. */
export function checkPdf(bytes: Uint8Array): PdfCheck {
  if (bytes.length > MAX_PDF_BYTES) return { ok: false, reason: 'TOO_LARGE' };
  const magic = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
  if (bytes.length < magic.length || !magic.every((b, i) => bytes[i] === b)) {
    return { ok: false, reason: 'NOT_A_PDF' };
  }
  return { ok: true, contentType: 'application/pdf', extension: 'pdf' };
}

export { checkSlipImage, slipSha256 };

/** First 16 hex characters of a SHA-256 (the `<sha16>` of the key layouts). */
export function sha16(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 16);
}

/** `reseller-slips/<settlementRef>/<sha16>.<ext>` */
export function slipKey(
  settlementReference: string,
  bytes: Uint8Array,
  extension: string
): string {
  return `${RESELLER_PREFIXES.slips}${settlementReference}/${sha16(bytes)}.${extension}`;
}

/** `reseller-analytics/<videoId>/<sha16>.<ext>` (a Day-30 Audience Analytics screenshot). */
export function analyticsKey(
  videoId: string,
  bytes: Uint8Array,
  extension: string
): string {
  return `${RESELLER_PREFIXES.analytics}${videoId}/${sha16(bytes)}.${extension}`;
}

/** `reseller-contracts/<contractId>/<sha16>.pdf` */
export function contractKey(contractId: string, bytes: Uint8Array): string {
  return `${RESELLER_PREFIXES.contracts}${contractId}/${sha16(bytes)}.pdf`;
}

/** `reseller-tax-docs/<resellerId>/<sha16>.pdf` */
export function taxDocKey(resellerId: string, bytes: Uint8Array): string {
  return `${RESELLER_PREFIXES.taxDocs}${resellerId}/${sha16(bytes)}.pdf`;
}

/** Stores bytes under `key`, after asserting the prefix. */
export async function putResellerObject(input: {
  key: string;
  prefix: ResellerPrefix;
  body: Uint8Array;
  contentType: string;
}): Promise<void> {
  assertKeyUnderPrefix(input.key, input.prefix);
  await putPrivateObject({
    key: input.key,
    body: input.body,
    contentType: input.contentType,
  });
}

/**
 * A presigned URL, after asserting the prefix: 60 seconds unless `expiresInSeconds` says otherwise
 * (recordings get longer, because seeking makes new range requests). PDFs are signed as an
 * attachment.
 */
export async function signResellerObject(input: {
  key: string;
  prefix: ResellerPrefix;
  attachmentFilename?: string;
  expiresInSeconds?: number;
}): Promise<string> {
  assertKeyUnderPrefix(input.key, input.prefix);
  return getSignedObjectUrl(input.key, {
    ...(input.attachmentFilename
      ? { attachmentFilename: input.attachmentFilename }
      : {}),
    ...(input.expiresInSeconds
      ? { expiresInSeconds: input.expiresInSeconds }
      : {}),
    ...(input.prefix === RESELLER_PREFIXES.evidence
      ? { store: 'evidence' as const }
      : {}),
  });
}

/** Deletes an object, after asserting the prefix (the retention cron, a refused upload). */
export async function deleteResellerObject(input: {
  key: string;
  prefix: ResellerPrefix;
}): Promise<void> {
  assertKeyUnderPrefix(input.key, input.prefix);
  if (input.prefix === RESELLER_PREFIXES.evidence) {
    await deleteObject(input.key, { store: 'evidence' });
    return;
  }
  await deleteObject(input.key);
}

// ─── Screen recordings (evidence store only) ────────────────────────────────

/** `reseller-evidence/<videoId>/<random>.<ext>`: unique per upload intent, never reused. */
export function evidenceKey(
  videoId: string,
  unique: string,
  extension: string
): string {
  return `${RESELLER_PREFIXES.evidence}${videoId}/${unique}.${extension}`;
}

export async function signEvidenceUpload(input: {
  key: string;
  contentType: string;
  contentLength: number;
  expiresInSeconds: number;
}): Promise<string> {
  assertKeyUnderPrefix(input.key, RESELLER_PREFIXES.evidence);
  return getSignedEvidenceUploadUrl(input);
}

export async function headEvidence(
  key: string
): Promise<{ contentLength: number; contentType: string | null } | null> {
  assertKeyUnderPrefix(key, RESELLER_PREFIXES.evidence);
  return headPrivateObject(key, { store: 'evidence' });
}

export async function readEvidenceRange(
  key: string,
  start: number,
  end: number
): Promise<Uint8Array> {
  assertKeyUnderPrefix(key, RESELLER_PREFIXES.evidence);
  return getObjectRange(key, start, end, { store: 'evidence' });
}

export async function streamEvidence(
  key: string
): Promise<AsyncIterable<Uint8Array>> {
  assertKeyUnderPrefix(key, RESELLER_PREFIXES.evidence);
  return getObjectStream(key, { store: 'evidence' });
}
