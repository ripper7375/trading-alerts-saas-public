/**
 * The applicant side of the reseller application (Milestone 6c): the gate, the document upload and
 * the submit. The admin side is `application-admin-ops.ts`.
 *
 * Each document is uploaded on its own request (the platform caps a request body at 4.5 MB, so
 * three 4 MB files cannot travel together). The upload is recorded in `ResellerApplicationUpload`;
 * the submit consumes the three rows, and the retention cron deletes what was never submitted.
 *
 * @module lib/reseller/application-ops
 */

import 'server-only';

import { randomUUID } from 'crypto';

import { encryptPaymentDetails } from '@/lib/affiliate/payment-details-crypto';
import { requireAuth } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import {
  KycHmacKeyError,
  bankAccountHmac,
  generatePhoneVerificationCode,
  idNumberHmac,
  maskPhone,
  requireKycHmacKey,
} from './application-crypto';
import { findDuplicates, duplicateFlags } from './application-duplicates';
import {
  MAX_DOCUMENT_BYTES,
  OPEN_APPLICATION_STATUSES,
  PDPA_CONSENT_VERSION,
  type DocumentKind,
  type SubmitApplicationInput,
} from './application-schemas';
import {
  computeValidation,
  inspectPdfEditors,
  isBillDateAcceptable,
  phoneCountryCheck,
  thaiIdLooksWrong,
  type DocIntegrityFlag,
} from './application-scoring';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { isResellerProgramEnabled } from './config';
import {
  RESELLER_PREFIXES,
  checkPdf,
  checkSlipImage,
  deleteResellerObject,
  putResellerObject,
  slipSha256,
  type ResellerPrefix,
} from './storage';

/** An upload not submitted within this long is refused, and deleted by the retention cron. */
export const UPLOAD_TTL_MS = 24 * 3_600_000;
/** Unsubmitted files one account may hold at a time. */
export const MAX_PENDING_UPLOADS = 12;

export const DOCUMENT_STORE: Record<
  DocumentKind,
  { kind: 'ID' | 'BANK' | 'POA'; prefix: ResellerPrefix }
> = {
  id: { kind: 'ID', prefix: RESELLER_PREFIXES.kycId },
  bank: { kind: 'BANK', prefix: RESELLER_PREFIXES.kycBank },
  poa: { kind: 'POA', prefix: RESELLER_PREFIXES.kycPoa },
};

export interface Applicant {
  userId: string;
  /** The session e-mail: the only source of `contactEmail`. */
  email: string;
}

/**
 * The gate of every applicant request, in this order: signed in (401), program on (403), account
 * active (403), e-mail verified (403 `EMAIL_NOT_VERIFIED`).
 */
export async function requireApplicant(): Promise<Applicant> {
  const session = await requireAuth();
  if (!(await isResellerProgramEnabled())) {
    throw new AdminApiError(
      403,
      'RESELLER_PROGRAM_DISABLED',
      'The reseller program is not available right now'
    );
  }
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { isActive: true, deletedAt: true, emailVerified: true },
  });
  if (!user || !user.isActive || user.deletedAt !== null) {
    throw new AdminApiError(
      403,
      'ACCOUNT_DEACTIVATED',
      'This account is deactivated'
    );
  }
  if (!user.emailVerified || !session.user.email) {
    throw new AdminApiError(403, 'EMAIL_NOT_VERIFIED', 'EMAIL_NOT_VERIFIED');
  }
  return { userId: session.user.id, email: session.user.email };
}

export type ApplicantState =
  | { kind: 'form' }
  | { kind: 'reseller' }
  | { kind: 'open'; verificationCode: string }
  | { kind: 'approved' };

/** What `/reseller/apply` shows this account. */
export async function getApplicantState(
  userId: string
): Promise<ApplicantState> {
  const profile = await prisma.resellerProfile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (profile) return { kind: 'reseller' };
  const application = await prisma.resellerApplication.findFirst({
    where: {
      userId,
      status: { in: [...OPEN_APPLICATION_STATUSES, 'APPROVED'] },
    },
    orderBy: { createdAt: 'desc' },
    select: { status: true, phoneVerificationCode: true },
  });
  if (!application) return { kind: 'form' };
  if (application.status === 'APPROVED') return { kind: 'approved' };
  return {
    kind: 'open',
    verificationCode: application.phoneVerificationCode,
  };
}

/** Stores one KYC document. The type comes from the bytes, never from the browser. */
export async function uploadKycDocument(input: {
  userId: string;
  document: DocumentKind;
  bytes: Uint8Array;
  now?: Date;
}): Promise<{ uploadId: string }> {
  const { bytes, userId } = input;
  if (bytes.length > MAX_DOCUMENT_BYTES) {
    throw new AdminApiError(413, 'FILE_TOO_LARGE', 'A file is at most 4 MB');
  }
  const image = checkSlipImage(bytes);
  const pdf = checkPdf(bytes);
  const type = image.ok ? image : pdf.ok ? pdf : null;
  if (!type) {
    throw new AdminApiError(
      400,
      'UNSUPPORTED_FILE',
      'Upload a JPEG, PNG, WebP or PDF file'
    );
  }

  const pending = await prisma.resellerApplicationUpload.count({
    where: { userId },
  });
  if (pending >= MAX_PENDING_UPLOADS) {
    throw new AdminApiError(
      429,
      'TOO_MANY_UPLOADS',
      'Too many uploads. Please try again tomorrow'
    );
  }

  const store = DOCUMENT_STORE[input.document];
  const uploadId = randomUUID();
  const sha256 = slipSha256(bytes);
  const objectKey = `${store.prefix}${uploadId}/${sha256.slice(0, 16)}.${type.extension}`;

  // The row first: an object must never exist without a row the retention cron can find.
  await prisma.resellerApplicationUpload.create({
    data: {
      id: uploadId,
      userId,
      kind: store.kind,
      objectKey,
      sha256,
      contentType: type.contentType,
      editorFlags: pdf.ok ? inspectPdfEditors(bytes) : [],
    },
  });
  try {
    await putResellerObject({
      key: objectKey,
      prefix: store.prefix,
      body: bytes,
      contentType: type.contentType,
    });
  } catch (error) {
    await deleteResellerObject({ key: objectKey, prefix: store.prefix })
      .then(() =>
        prisma.resellerApplicationUpload.delete({ where: { id: uploadId } })
      )
      .catch(() => undefined);
    throw error;
  }
  return { uploadId };
}

/** A verification code no other open application holds. */
async function freeVerificationCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generatePhoneVerificationCode();
    const taken = await prisma.resellerApplication.findFirst({
      where: {
        phoneVerificationCode: code,
        status: { in: [...OPEN_APPLICATION_STATUSES] },
      },
      select: { id: true },
    });
    if (!taken) return code;
  }
  throw new Error('no free verification code');
}

async function assertMayApply(userId: string): Promise<void> {
  const state = await getApplicantState(userId);
  if (state.kind === 'reseller') {
    throw new AdminApiError(
      409,
      'ALREADY_RESELLER',
      'This account is already a reseller'
    );
  }
  if (state.kind === 'open') {
    throw new AdminApiError(
      409,
      'APPLICATION_OPEN',
      'An application from this account is already being reviewed'
    );
  }
  if (state.kind === 'approved') {
    throw new AdminApiError(
      409,
      'APPLICATION_APPROVED',
      'This account already has an approved application'
    );
  }
}

export async function submitApplication(input: {
  applicant: Applicant;
  data: SubmitApplicationInput;
  ipAddress: string | null;
  now?: Date;
}): Promise<{ verificationCode: string }> {
  const { applicant, data } = input;
  const now = input.now ?? new Date();
  try {
    requireKycHmacKey();
  } catch (error) {
    if (!(error instanceof KycHmacKeyError)) throw error;
    console.error('[reseller-apply] the KYC HMAC key is not configured');
    throw new AdminApiError(
      503,
      'KYC_UNAVAILABLE',
      'Applications cannot be received right now'
    );
  }

  const billDate = new Date(`${data.utilityBillIssuedOn}T00:00:00Z`);
  if (!isBillDateAcceptable(billDate, now)) {
    throw billDate > now
      ? new AdminApiError(
          400,
          'BILL_DATE_IN_FUTURE',
          'The bill date is in the future'
        )
      : new AdminApiError(
          400,
          'BILL_TOO_OLD',
          'The utility bill must be at most 90 days old'
        );
  }

  await assertMayApply(applicant.userId);

  const ids = [data.idUploadId, data.bankUploadId, data.poaUploadId];
  const uploads = await prisma.resellerApplicationUpload.findMany({
    where: {
      id: { in: ids },
      userId: applicant.userId,
      createdAt: { gt: new Date(now.getTime() - UPLOAD_TTL_MS) },
    },
  });
  const pick = (id: string, kind: string) => {
    const upload = uploads.find((u) => u.id === id && u.kind === kind);
    if (!upload) {
      throw new AdminApiError(
        400,
        'UPLOAD_NOT_FOUND',
        'A document is missing or has expired. Please upload it again'
      );
    }
    return upload;
  };
  const idDoc = pick(data.idUploadId, 'ID');
  const bankDoc = pick(data.bankUploadId, 'BANK');
  const poaDoc = pick(data.poaUploadId, 'POA');

  const idHash = idNumberHmac(data.idNumber);
  const bankHash = bankAccountHmac(
    data.country,
    data.bankName,
    data.bankAccountNumber
  );
  const duplicates = await findDuplicates({
    userId: applicant.userId,
    idNumberHmac: idHash,
    bankAccountHmac: bankHash,
    registeredTronWallet: data.registeredTronWallet,
    fileHashes: [idDoc.sha256, bankDoc.sha256, poaDoc.sha256],
  });

  const flags: DocIntegrityFlag[] = [];
  for (const [label, upload] of [
    ['ID', idDoc],
    ['BANK', bankDoc],
    ['POA', poaDoc],
  ] as const) {
    for (const editor of upload.editorFlags) {
      flags.push({
        code: 'PDF_EDITOR_PRODUCER',
        detail: `${label}: ${editor}`,
      });
    }
  }
  const countryConsistency = phoneCountryCheck(data.country, data.phone);
  if (countryConsistency === 'FAIL') flags.push({ code: 'COUNTRY_MISMATCH' });
  if (thaiIdLooksWrong(data.country, data.idNumber)) {
    flags.push({ code: 'THAI_ID_CHECKSUM_INVALID' });
  }
  flags.push(...duplicateFlags(duplicates));

  const outcome = computeValidation({
    emailVerified: true, // requireApplicant() refused an unverified account
    phoneVerified: false,
    hasIdDocument: true,
    hasBankDocument: true,
    hasProofOfAddress: true,
    utilityBillIssuedOn: billDate,
    submittedAt: now,
    pdpaConsentAccepted: data.pdpaConsentAccepted,
    walletValid: true, // the schema refused any other shape
    duplicateCollision: duplicates.length > 0,
    pdfEditorFlagged: flags.some((f) => f.code === 'PDF_EDITOR_PRODUCER'),
    countryConsistency,
  });

  const verificationCode = await freeVerificationCode();
  const consent = data.publicDirectoryConsent;

  try {
    await prisma.$transaction(async (tx) => {
      const row = await tx.resellerApplication.create({
        data: {
          userId: applicant.userId,
          status: 'SUBMITTED',
          contactEmail: applicant.email,
          country: data.country,
          messagingChannel: data.messagingChannel,
          messagingHandle: data.messagingHandle,
          secondaryMessagingChannel: data.secondaryMessagingChannel ?? null,
          secondaryMessagingHandle: data.secondaryMessagingHandle ?? null,
          socialChannelUrls: data.socialChannelUrls,
          registeredTronWallet: data.registeredTronWallet,
          publicDirectoryConsent: consent,
          publicContactChannel: consent
            ? (data.publicContactChannel ?? null)
            : null,
          publicContactHandle: consent
            ? (data.publicContactHandle ?? null)
            : null,
          personalInfoEncrypted: encryptPaymentDetails({
            fullLegalName: data.fullLegalName,
            residentialAddress: data.residentialAddress,
            phone: data.phone,
            idNumber: data.idNumber,
            bankName: data.bankName,
            bankBranch: data.bankBranch,
            bankAccountHolder: data.bankAccountHolder,
            bankAccountNumber: data.bankAccountNumber,
            ...(data.wiseAccount ? { wiseAccount: data.wiseAccount } : {}),
            ...(data.skrillAccount
              ? { skrillAccount: data.skrillAccount }
              : {}),
          }),
          phoneMasked: maskPhone(data.phone),
          idNumberHmac: idHash,
          bankAccountHmac: bankHash,
          phoneVerificationCode: verificationCode,
          validationScore: outcome.score,
          validationTier: outcome.tier,
          hardGatesPassed: outcome.hardGatesPassed,
          scoringVersion: outcome.version,
          verificationChecklist: outcome.checklist,
          docIntegrityFlags: flags.map((f) => ({ ...f })),
          idDocKey: idDoc.objectKey,
          idDocSha256: idDoc.sha256,
          bankBookKey: bankDoc.objectKey,
          bankBookSha256: bankDoc.sha256,
          proofOfAddressKey: poaDoc.objectKey,
          proofOfAddressSha256: poaDoc.sha256,
          utilityBillIssuedOn: billDate,
          pdpaConsentAccepted: true,
          pdpaConsentVersion: PDPA_CONSENT_VERSION,
          pdpaConsentAt: now,
          createdAt: now,
        },
        select: { id: true },
      });
      const consumed = await tx.resellerApplicationUpload.deleteMany({
        where: { id: { in: ids }, userId: applicant.userId },
      });
      if (consumed.count !== ids.length) {
        throw new AdminApiError(
          400,
          'UPLOAD_NOT_FOUND',
          'A document is missing or has expired. Please upload it again'
        );
      }
      await writeResellerAudit(tx, {
        resellerId: null,
        actorId: applicant.userId,
        actorRole: 'USER',
        action: RESELLER_ADMIN_ACTION.APPLICATION_SUBMITTED,
        entityType: 'ResellerApplication',
        entityId: row.id,
        metadata: {
          country: data.country,
          consentVersion: PDPA_CONSENT_VERSION,
        },
        ipAddress: input.ipAddress,
      });
    });
  } catch (error) {
    // the partial unique index: a second open application of the same account
    if ((error as { code?: string }).code === 'P2002') {
      throw new AdminApiError(
        409,
        'APPLICATION_OPEN',
        'An application from this account is already being reviewed'
      );
    }
    throw error;
  }
  return { verificationCode };
}
