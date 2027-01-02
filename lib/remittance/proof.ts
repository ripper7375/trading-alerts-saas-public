/**
 * The web side of a payment proof (Remittance Agent M4b, design rev 5.3, section 3.3 step 5).
 *
 * 1. `createUploadIntent`: a single-use, ten-minute right to PUT one file of a stated type and size
 *    into the staging prefix of the private remittance bucket.
 * 2. `commitProof`: reads that file back, checks and cleans it, stores the clean copy under a new
 *    key, states what it saw in a signed ticket and hands the ticket to money-service, which alone
 *    moves the order. The staging object goes only once money-service has taken the proof.
 *
 * Every lookup is by the signed-in owner, so another customer's order or upload is a 404.
 *
 * @module lib/remittance/proof
 */

import 'server-only';

import { createHash, randomUUID } from 'crypto';

import { z } from 'zod';

import { prisma } from '@/lib/db/prisma';
import { MoneyServiceError } from '@/lib/money-service/client';
import {
  deleteObject,
  getObjectRange,
  getSignedRemittanceUploadUrl,
  headPrivateObject,
  putPrivateObject,
  remittanceStorageConfigured,
} from '@/lib/storage/r2';

import {
  LATE_PROOF_WINDOW_MS,
  PROOF_MAX_BYTES,
  PROOF_MIME_TYPES,
  type ProofPurpose,
} from './proof-contract';
import {
  inspectProof,
  PROOF_EXTENSIONS,
  ProofRejectedError,
  type ProofRejection,
} from './proof-inspect';
import { proofTicketSecret, signProofTicket } from './proof-ticket';

const STAGING_PREFIX = 'remittance-staging';
const PROOF_PREFIX = 'remittance-proofs';
const INTENT_TTL_SECONDS = 10 * 60;
/** A customer's clock may run a little ahead. */
const CLOCK_TOLERANCE_MS = 5 * 60_000;

export class ProofError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'ProofError';
  }
}

const notFound = () =>
  new ProofError(404, 'REMITTANCE_ORDER_NOT_FOUND', 'Order not found');

const notAccepted = () =>
  new ProofError(
    409,
    'REMITTANCE_PROOF_NOT_ACCEPTED',
    'This order no longer accepts a payment proof'
  );

const invalid = () =>
  new ProofError(400, 'INVALID_INPUT', 'Invalid request body');

const REJECTIONS: Record<ProofRejection, [code: string, message: string]> = {
  UNSUPPORTED_TYPE: [
    'REMITTANCE_PROOF_TYPE',
    'Upload a JPEG, PNG, WebP or PDF file',
  ],
  UNREADABLE: ['REMITTANCE_PROOF_UNREADABLE', 'The file cannot be read'],
  UNSAFE_PDF: [
    'REMITTANCE_PROOF_UNSAFE_PDF',
    'This PDF contains scripts or attachments. Upload a screenshot instead.',
  ],
  ENCRYPTED_PDF: [
    'REMITTANCE_PROOF_ENCRYPTED_PDF',
    'This PDF is password-protected. Upload a screenshot instead.',
  ],
};

function requireTicketSecret(): string {
  const secret = proofTicketSecret();
  if (!secret || !remittanceStorageConfigured()) {
    console.error('[remittance] proof upload is not configured', {
      ticketSecret: secret !== null,
      storage: remittanceStorageConfigured(),
    });
    throw new ProofError(
      503,
      'REMITTANCE_PROOF_UNAVAILABLE',
      'Proof upload is not available right now'
    );
  }
  return secret;
}

function loadOrder(userId: string, reference: string) {
  return prisma.remittanceOrder.findFirst({
    where: { reference, userId },
    select: {
      id: true,
      status: true,
      paymentExpiresAt: true,
      createdAt: true,
      assignedRailAccount: { select: { railCode: true } },
      country: { select: { railRulesJson: true } },
    },
  });
}

interface OrderTimes {
  status: string;
  paymentExpiresAt: Date;
}

const inLateWindow = (order: OrderTimes, now: Date): boolean =>
  order.status === 'EXPIRED' &&
  now.getTime() - order.paymentExpiresAt.getTime() <= LATE_PROOF_WINDOW_MS;

/** What an upload opened now would be, or `null` when the order takes no proof. */
export function proofPurposeFor(
  order: OrderTimes,
  now: Date
): ProofPurpose | null {
  // Until the expiry job has ended it, an unpaid order takes an ordinary proof.
  if (order.status === 'WAITING_PAYMENT') return 'CUSTOMER_PROOF';
  return inLateWindow(order, now) ? 'LATE_PROOF' : null;
}

// ─── Upload intent ───────────────────────────────────────────────────────────

const uploadSchema = z
  .object({
    contentType: z.enum(PROOF_MIME_TYPES),
    byteSize: z.number().int().positive().max(PROOF_MAX_BYTES),
  })
  .strict();

export interface UploadTicket {
  intentId: string;
  uploadUrl: string;
  /** Send exactly these with the PUT; the browser adds the signed length itself. */
  headers: Record<string, string>;
  expiresAt: string;
  purpose: ProofPurpose;
}

export async function createUploadIntent(input: {
  userId: string;
  reference: string;
  body: unknown;
  now?: Date;
}): Promise<UploadTicket> {
  const now = input.now ?? new Date();
  requireTicketSecret();
  const parsed = uploadSchema.safeParse(input.body);
  if (!parsed.success) throw invalid();
  const { contentType, byteSize } = parsed.data;

  const order = await loadOrder(input.userId, input.reference);
  if (!order) throw notFound();
  const purpose = proofPurposeFor(order, now);
  if (!purpose) throw notAccepted();

  const id = randomUUID();
  const objectKey = `${STAGING_PREFIX}/${id}`;
  const expiresAt = new Date(now.getTime() + INTENT_TTL_SECONDS * 1000);
  await prisma.remittanceProofUploadIntent.create({
    data: {
      id,
      orderId: order.id,
      uploaderUserId: input.userId,
      purpose,
      objectKey,
      contentType,
      declaredBytes: byteSize,
      expiresAt,
    },
    select: { id: true },
  });
  const uploadUrl = await getSignedRemittanceUploadUrl({
    key: objectKey,
    contentType,
    contentLength: byteSize,
    expiresInSeconds: INTENT_TTL_SECONDS,
  });
  return {
    intentId: id,
    uploadUrl,
    headers: { 'Content-Type': contentType, 'If-None-Match': '*' },
    expiresAt: expiresAt.toISOString(),
    purpose,
  };
}

// ─── Commit ──────────────────────────────────────────────────────────────────

const commitSchema = z
  .object({
    intentId: z.string().min(1).max(64),
    referenceId: z
      .string()
      .trim()
      .min(4)
      .max(64)
      .regex(/^[^\u0000-\u001f\u007f]+$/),
    declaredPaidAt: z.string().datetime({ offset: true }),
    consent: z.literal(true),
  })
  .strict();

/**
 * The reference as it is compared: upper case, letters and digits only. A rail may narrow it with
 * `railRulesJson.<railCode>.referencePattern`, a regular expression over that form.
 * `null` when it does not match.
 */
export function normalizedReference(
  raw: string,
  railRulesJson: unknown,
  railCode: string
): string | null {
  const normalized = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-Z0-9]{4,64}$/.test(normalized)) return null;
  const rules = railRulesJson as Record<
    string,
    { referencePattern?: unknown } | undefined
  > | null;
  const pattern = rules?.[railCode]?.referencePattern;
  if (typeof pattern !== 'string') return normalized;
  try {
    return new RegExp(`^(?:${pattern})$`).test(normalized) ? normalized : null;
  } catch {
    // A mistyped rule must not stop a customer who has paid.
    console.error('[remittance] invalid referencePattern', { railCode });
    return normalized;
  }
}

async function remove(key: string): Promise<void> {
  try {
    await deleteObject(key, { store: 'remittance' });
  } catch (error) {
    console.error('[remittance] a proof object was not deleted', {
      key,
      error: error instanceof Error ? error.name : 'unknown',
    });
  }
}

export interface AttachResult {
  reference: string;
  status: string;
}

export async function commitProof(input: {
  userId: string;
  reference: string;
  /** Which route was called: `/proof` or `/late-proof`. */
  purpose: ProofPurpose;
  body: unknown;
  /** Hands the ticket to money-service. */
  attach: (ticket: string) => Promise<AttachResult>;
  now?: Date;
}): Promise<AttachResult> {
  const now = input.now ?? new Date();
  const secret = requireTicketSecret();
  const parsed = commitSchema.safeParse(input.body);
  if (!parsed.success) throw invalid();
  const { intentId, referenceId, declaredPaidAt } = parsed.data;
  const paidAt = new Date(declaredPaidAt);
  if (paidAt.getTime() > now.getTime() + CLOCK_TOLERANCE_MS) throw invalid();

  const order = await loadOrder(input.userId, input.reference);
  if (!order) throw notFound();
  const intent = await prisma.remittanceProofUploadIntent.findFirst({
    where: { id: intentId, orderId: order.id, uploaderUserId: input.userId },
  });
  if (!intent) {
    throw new ProofError(
      404,
      'REMITTANCE_UPLOAD_NOT_FOUND',
      'Upload not found'
    );
  }
  if (intent.consumedAt) {
    throw new ProofError(
      409,
      'REMITTANCE_PROOF_ALREADY_SUBMITTED',
      'This proof has already been submitted'
    );
  }
  if (intent.expiresAt.getTime() <= now.getTime()) {
    throw new ProofError(
      409,
      'REMITTANCE_UPLOAD_EXPIRED',
      'The upload has expired. Choose the file again.'
    );
  }
  // An ordinary proof whose order has just expired is still taken, as a late one.
  const open = proofPurposeFor(order, now);
  if (
    intent.purpose !== input.purpose ||
    open === null ||
    (input.purpose === 'LATE_PROOF' && open !== 'LATE_PROOF')
  ) {
    throw notAccepted();
  }
  const normalized = normalizedReference(
    referenceId,
    order.country.railRulesJson,
    order.assignedRailAccount.railCode
  );
  if (!normalized) {
    throw new ProofError(
      400,
      'REMITTANCE_REFERENCE_INVALID',
      'Check the transaction reference'
    );
  }

  const head = await headPrivateObject(intent.objectKey, {
    store: 'remittance',
  });
  if (!head) {
    throw new ProofError(
      409,
      'REMITTANCE_PROOF_NOT_UPLOADED',
      'The file did not arrive. Choose it again.'
    );
  }
  if (
    head.contentLength > PROOF_MAX_BYTES ||
    head.contentLength !== intent.declaredBytes
  ) {
    await remove(intent.objectKey);
    throw new ProofError(
      400,
      'REMITTANCE_PROOF_TOO_LARGE',
      'The file is not the size that was announced'
    );
  }
  const uploaded = await getObjectRange(
    intent.objectKey,
    0,
    head.contentLength - 1,
    { store: 'remittance' }
  );

  let inspected;
  try {
    inspected = await inspectProof(uploaded);
  } catch (error) {
    if (!(error instanceof ProofRejectedError)) throw error;
    await remove(intent.objectKey);
    throw new ProofError(400, ...REJECTIONS[error.reason]);
  }

  const objectKey = `${PROOF_PREFIX}/${now.toISOString().slice(0, 7)}/${order.id}/${randomUUID()}.${PROOF_EXTENSIONS[inspected.mimeType]}`;
  await putPrivateObject(
    { key: objectKey, body: inspected.bytes, contentType: inspected.mimeType },
    { store: 'remittance' }
  );
  const ticket = signProofTicket(
    {
      orderId: order.id,
      userId: input.userId,
      intentId: intent.id,
      objectKey,
      mimeType: inspected.mimeType,
      byteSize: inspected.bytes.length,
      sha256Hash: createHash('sha256').update(inspected.bytes).digest('hex'),
      metadataFlags: {
        ...inspected.metadata,
        declaredBeforeOrder:
          paidAt.getTime() < order.createdAt.getTime() - CLOCK_TOLERANCE_MS,
      },
      purpose: input.purpose,
      referenceIdRaw: referenceId,
      referenceIdNormalized: normalized,
      declaredPaidAt: paidAt.toISOString(),
      consentAt: now.toISOString(),
    },
    secret
  );

  let result: AttachResult;
  try {
    result = await input.attach(ticket);
  } catch (error) {
    // A 4xx means nothing was committed. A timeout or a 5xx may have been: keep everything.
    if (
      error instanceof MoneyServiceError &&
      error.status >= 400 &&
      error.status < 500
    ) {
      await remove(objectKey);
    }
    throw error;
  }
  await remove(intent.objectKey);
  return result;
}
