/**
 * Cloudflare R2 access for the multi-timeframe chart renders.
 *
 * The bucket is PRIVATE. That is the whole point: the object names are
 * deterministic (`mtf_render_xauusd_m5_m15_overlay.png`), so a public bucket
 * would make the PRO gate on the download route cosmetic -- anyone told the URL
 * could fetch it. Instead the gated route mints a short-lived presigned URL and
 * redirects to it, which keeps egress on R2 while making a leaked link expire in
 * about a minute.
 *
 * Deliberately narrow. This is not a general storage abstraction:
 * `lib/marketing-resources/storage.ts` remains the Vercel Blob path for media
 * assets, which are public by design. Two providers is a real cost, recorded in
 * the delivery plan, but they have genuinely different access models.
 *
 * Object naming lives in `chart-keys.ts` so callers that only need to parse a
 * variant do not load the AWS SDK.
 *
 * View Bonus v2 M2 adds a SECOND store, `evidence`: the reseller screen recordings, in their own
 * private bucket behind their own token (`R2_RESELLER_*`). The chart bucket's key lives on the MT5
 * VPS, so evidence never falls back to it: with the evidence variables unset, every evidence call
 * throws.
 *
 * The Remittance Agent (M3) adds a THIRD store, `remittance`: agent KYC files, payment proofs and
 * statements, in their own private bucket behind their own token (`R2_REMITTANCE_*`). It refuses the
 * bucket or token of either of the other two, and has no fallback.
 *
 * @module lib/storage/r2
 */

import 'server-only';

import {
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import {
  chartObjectKey,
  parseChartStamp,
  type ChartStamp,
  type ChartVariant,
} from './chart-keys';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. The chart download requires R2 credentials; ` +
        'see the delivery plan for the five R2_* keys.'
    );
  }
  return value;
}

let client: S3Client | null = null;

function getClient(): S3Client {
  if (client) return client;

  client = new S3Client({
    // R2 ignores region but the SDK requires one.
    region: 'auto',
    endpoint: `https://${requireEnv('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requireEnv('R2_ACCESS_KEY_ID'),
      secretAccessKey: requireEnv('R2_SECRET_ACCESS_KEY'),
    },
    // Connect and socket-inactivity timeouts only. A wall-clock
    // AbortSignal.timeout on send() would also cut getChartImage's
    // transformToByteArray() stream mid-download on a slow cold start.
    // requestTimeout is the idle time on the socket, not the total duration,
    // so a slow but progressing stream survives. (Passed as the handler's
    // options object, which the SDK turns into a NodeHttpHandler.)
    requestHandler: {
      connectionTimeout: 3_000,
      requestTimeout: 10_000,
    },
  });
  return client;
}

function signedUrlTtlSeconds(): number {
  const raw = process.env['R2_SIGNED_URL_TTL_SECONDS'];
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
}

// ─── The evidence store (reseller screen recordings) ─────────────────────────

/**
 * `main` is the chart bucket (also slips, screenshots, documents); `evidence` the recordings;
 * `remittance` the Remittance Agent's KYC files, proofs and statements.
 */
export type ObjectStore = 'main' | 'evidence' | 'remittance';

const EVIDENCE_ENV = [
  'R2_ACCOUNT_ID',
  'R2_RESELLER_BUCKET',
  'R2_RESELLER_ACCESS_KEY_ID',
  'R2_RESELLER_SECRET_ACCESS_KEY',
] as const;

/** Why the evidence store cannot be used, or `null` when it can. */
function evidenceStorageProblem(): string | null {
  const missing = EVIDENCE_ENV.filter((name) => !process.env[name]);
  if (missing.length > 0) return `${missing.join(', ')} not set`;
  if (process.env['R2_RESELLER_BUCKET'] === process.env['R2_BUCKET']) {
    return 'R2_RESELLER_BUCKET must not be the R2_BUCKET bucket';
  }
  if (
    process.env['R2_RESELLER_ACCESS_KEY_ID'] === process.env['R2_ACCESS_KEY_ID']
  ) {
    return 'R2_RESELLER_ACCESS_KEY_ID must be its own token, not R2_ACCESS_KEY_ID';
  }
  return null;
}

export function evidenceStorageConfigured(): boolean {
  return evidenceStorageProblem() === null;
}

let evidenceClient: S3Client | null = null;

function getEvidenceClient(): S3Client {
  const problem = evidenceStorageProblem();
  if (problem) {
    throw new Error(`Reseller evidence storage is not configured: ${problem}`);
  }
  if (evidenceClient) return evidenceClient;

  evidenceClient = new S3Client({
    region: 'auto',
    endpoint: `https://${requireEnv('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requireEnv('R2_RESELLER_ACCESS_KEY_ID'),
      secretAccessKey: requireEnv('R2_RESELLER_SECRET_ACCESS_KEY'),
    },
    // The SDK default signs the CRC32 of an EMPTY body into a presigned PUT
    // (x-amz-checksum-crc32=AAAAAA==), which the browser's real file cannot match.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: {
      connectionTimeout: 3_000,
      requestTimeout: 10_000,
    },
  });
  return evidenceClient;
}

// ─── The remittance store (agent KYC, payment proofs, statements) ─────────────

const REMITTANCE_ENV = [
  'R2_ACCOUNT_ID',
  'R2_REMITTANCE_BUCKET',
  'R2_REMITTANCE_ACCESS_KEY_ID',
  'R2_REMITTANCE_SECRET_ACCESS_KEY',
] as const;

/** Why the remittance store cannot be used, or `null` when it can. */
function remittanceStorageProblem(): string | null {
  const missing = REMITTANCE_ENV.filter((name) => !process.env[name]);
  if (missing.length > 0) return `${missing.join(', ')} not set`;
  for (const other of ['R2_BUCKET', 'R2_RESELLER_BUCKET']) {
    if (process.env['R2_REMITTANCE_BUCKET'] === process.env[other]) {
      return `R2_REMITTANCE_BUCKET must not be the ${other} bucket`;
    }
  }
  for (const other of ['R2_ACCESS_KEY_ID', 'R2_RESELLER_ACCESS_KEY_ID']) {
    if (process.env['R2_REMITTANCE_ACCESS_KEY_ID'] === process.env[other]) {
      return `R2_REMITTANCE_ACCESS_KEY_ID must be its own token, not ${other}`;
    }
  }
  return null;
}

export function remittanceStorageConfigured(): boolean {
  return remittanceStorageProblem() === null;
}

let remittanceClient: S3Client | null = null;

function getRemittanceClient(): S3Client {
  const problem = remittanceStorageProblem();
  if (problem) {
    throw new Error(`Remittance storage is not configured: ${problem}`);
  }
  if (remittanceClient) return remittanceClient;

  remittanceClient = new S3Client({
    region: 'auto',
    endpoint: `https://${requireEnv('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requireEnv('R2_REMITTANCE_ACCESS_KEY_ID'),
      secretAccessKey: requireEnv('R2_REMITTANCE_SECRET_ACCESS_KEY'),
    },
    // As for the evidence store: a presigned PUT must not sign the CRC32 of an empty body.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    requestHandler: {
      connectionTimeout: 3_000,
      requestTimeout: 10_000,
    },
  });
  return remittanceClient;
}

function storeOf(store: ObjectStore): { client: S3Client; bucket: string } {
  if (store === 'evidence') {
    return {
      client: getEvidenceClient(),
      bucket: requireEnv('R2_RESELLER_BUCKET'),
    };
  }
  if (store === 'remittance') {
    return {
      client: getRemittanceClient(),
      bucket: requireEnv('R2_REMITTANCE_BUCKET'),
    };
  }
  return { client: getClient(), bucket: requireEnv('R2_BUCKET') };
}

interface SignedUploadInput {
  key: string;
  contentType: string;
  contentLength: number;
  expiresInSeconds: number;
}

/**
 * A presigned PUT. `Content-Type`, `Content-Length` and `If-None-Match: *` are part of the
 * signature: the browser must send exactly that type and that many bytes, and a second PUT to the
 * same key is refused, so a committed object can never be overwritten while the URL still lives.
 */
async function signedUploadUrl(
  store: ObjectStore,
  input: SignedUploadInput
): Promise<string> {
  const { client: s3, bucket } = storeOf(store);
  return getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: bucket,
      Key: input.key,
      ContentType: input.contentType,
      ContentLength: input.contentLength,
      IfNoneMatch: '*',
    }),
    {
      expiresIn: input.expiresInSeconds,
      signableHeaders: new Set(['content-type', 'if-none-match']),
    }
  );
}

/** One screen recording into the evidence store. */
export async function getSignedEvidenceUploadUrl(
  input: SignedUploadInput
): Promise<string> {
  return signedUploadUrl('evidence', input);
}

/** One payment proof into the remittance store (Remittance Agent M4b). */
export async function getSignedRemittanceUploadUrl(
  input: SignedUploadInput
): Promise<string> {
  return signedUploadUrl('remittance', input);
}

/** Size and type of a stored object, or `null` when it does not exist. */
export async function headPrivateObject(
  key: string,
  options: { store: ObjectStore }
): Promise<{ contentLength: number; contentType: string | null } | null> {
  const { client: s3, bucket } = storeOf(options.store);
  try {
    const head = await s3.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key })
    );
    return {
      contentLength: head.ContentLength ?? 0,
      contentType: head.ContentType ?? null,
    };
  } catch (error) {
    if (isObjectNotFound(error)) return null;
    throw error;
  }
}

/** Bytes `start` to `end` (inclusive) of a stored object. */
export async function getObjectRange(
  key: string,
  start: number,
  end: number,
  options: { store: ObjectStore }
): Promise<Uint8Array> {
  const { client: s3, bucket } = storeOf(options.store);
  const response = await s3.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      Range: `bytes=${start}-${end}`,
    })
  );
  if (!response.Body) throw new Error('the object has no body');
  return response.Body.transformToByteArray();
}

/** A stored object as a stream of chunks, for hashing or downloading without one big buffer. */
export async function getObjectStream(
  key: string,
  options: { store: ObjectStore }
): Promise<AsyncIterable<Uint8Array>> {
  const { client: s3, bucket } = storeOf(options.store);
  const response = await s3.send(
    new GetObjectCommand({ Bucket: bucket, Key: key })
  );
  if (!response.Body) throw new Error('the object has no body');
  return response.Body as AsyncIterable<Uint8Array>;
}

/**
 * Presigned GET URL for one variant, valid for `R2_SIGNED_URL_TTL_SECONDS`.
 *
 * Signing does not check that the object exists -- a URL for a missing key
 * signs fine and 404s when followed. The render service may legitimately not
 * have run yet, so the caller decides how to present that.
 */
export async function getSignedChartUrl(
  variant: ChartVariant
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: requireEnv('R2_BUCKET'),
    Key: chartObjectKey(variant),
  });

  return getSignedUrl(getClient(), command, {
    expiresIn: signedUrlTtlSeconds(),
  });
}

/** The SDK's "no such object" in all the shapes it takes (HEAD has no body, so no error code). */
function isObjectNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    e.name === 'NotFound' ||
    e.name === 'NoSuchKey' ||
    e.Code === 'NoSuchKey' ||
    e.$metadata?.httpStatusCode === 404
  );
}

/**
 * The stamp of the render stored for a variant (rule 8, ADR-014): which cycle slot it
 * was drawn for, its last closed bar, the indicators it shows and its variant, read from
 * the object's metadata with a HEAD request (no image bytes move).
 *
 * `null` when the object does not exist (the renderer has not run yet) and when its
 * metadata is missing or cannot be trusted (an image from before stamping, or a
 * corrupt one): both mean "no stamp", and the caller still serves the image. Any other
 * failure (credentials, network, R2 down) is thrown, not hidden as "no stamp", so the
 * caller can tell "this image has no stamp" from "I could not look".
 */
export async function getChartStamp(
  variant: ChartVariant
): Promise<ChartStamp | null> {
  const command = new HeadObjectCommand({
    Bucket: requireEnv('R2_BUCKET'),
    Key: chartObjectKey(variant),
  });

  try {
    const head = await getClient().send(command);
    return parseChartStamp(head.Metadata, variant);
  } catch (error) {
    if (isObjectNotFound(error)) return null;
    throw error;
  }
}

/**
 * The most bytes of a chart image the reply path will read (the renders are a few hundred
 * kilobytes; a larger object is something else and is refused, not buffered).
 */
export const MAX_CHART_IMAGE_BYTES = 8 * 1024 * 1024;

/** An image read server-side, with the stamp of the very object that was downloaded. */
export interface ChartImageObject {
  bytes: Uint8Array;
  contentType: string;
  /** parsed from this object's own metadata: `null` when there is none or it cannot be trusted */
  stamp: ChartStamp | null;
}

/**
 * The bytes of the render stored for a variant, for the reply path (architecture 5.3 and 5.11:
 * the chart goes to the model only when its stamp says it is the cycle's own). The stamp comes
 * back WITH the bytes, from the same GET, so an image the renderer replaced between a HEAD and
 * this read is judged by what it really is.
 *
 * `null` when the object does not exist. An object over `MAX_CHART_IMAGE_BYTES`, one with no body
 * and any other failure (credentials, network, R2 down) are thrown: "I could not look" is not
 * "there is no chart".
 */
export async function getChartImage(
  variant: ChartVariant
): Promise<ChartImageObject | null> {
  const command = new GetObjectCommand({
    Bucket: requireEnv('R2_BUCKET'),
    Key: chartObjectKey(variant),
  });

  try {
    const response = await getClient().send(command);
    if (
      typeof response.ContentLength === 'number' &&
      response.ContentLength > MAX_CHART_IMAGE_BYTES
    ) {
      throw new Error(
        `the chart object is ${response.ContentLength} bytes; the most read is ${MAX_CHART_IMAGE_BYTES}`
      );
    }
    if (!response.Body) throw new Error('the chart object has no body');
    const bytes = await response.Body.transformToByteArray();
    if (bytes.byteLength > MAX_CHART_IMAGE_BYTES) {
      throw new Error(
        `the chart object is ${bytes.byteLength} bytes; the most read is ${MAX_CHART_IMAGE_BYTES}`
      );
    }
    return {
      bytes,
      contentType: response.ContentType ?? 'image/png',
      stamp: parseChartStamp(response.Metadata, variant),
    };
  } catch (error) {
    if (isObjectNotFound(error)) return null;
    throw error;
  }
}

/**
 * Store an object in the private bucket (WP-B2: payment slips, under
 * `transfer-slips/`). The bucket is private; nothing here makes an object
 * public. Content type is set from what the caller verified, never from a
 * client header. `store` picks the bucket; without it the object goes to `main`.
 */
export async function putPrivateObject(
  input: { key: string; body: Uint8Array; contentType: string },
  options: { store?: ObjectStore } = {}
): Promise<void> {
  const { client: s3, bucket } = storeOf(options.store ?? 'main');
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: input.key,
      Body: input.body,
      ContentType: input.contentType,
    })
  );
}

/**
 * A short-lived presigned GET URL for any object key (the admin slip view, WP-B3). With
 * `attachmentFilename` the URL answers `Content-Disposition: attachment` (a signed agreement or tax
 * document is downloaded, never rendered in the browser; Reseller Milestone 3).
 */
export async function getSignedObjectUrl(
  key: string,
  options: {
    attachmentFilename?: string;
    /** Overrides `R2_SIGNED_URL_TTL_SECONDS` for this URL only. */
    expiresInSeconds?: number;
    store?: ObjectStore;
  } = {}
): Promise<string> {
  const { client: s3, bucket } = storeOf(options.store ?? 'main');
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ...(options.attachmentFilename
        ? {
            ResponseContentDisposition: `attachment; filename="${options.attachmentFilename}"`,
          }
        : {}),
    }),
    { expiresIn: options.expiresInSeconds ?? signedUrlTtlSeconds() }
  );
}

/** Removes an object. A key that is already gone is not an error in S3 or R2. */
export async function deleteObject(
  key: string,
  options: { store?: ObjectStore } = {}
): Promise<void> {
  const { client: s3, bucket } = storeOf(options.store ?? 'main');
  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}
