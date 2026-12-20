/**
 * The admin side of the reseller application (Milestone 6c): queue, detail, audited reveal and
 * document view, phone verification, checklist, decision and the onboarding handoff.
 *
 * Score, tier and hard gates are recomputed here from stored facts on every change; nothing a
 * client sends is trusted as a result. Every change of an open application is guarded by its
 * `updatedAt`, so two admins cannot approve over each other's edit.
 *
 * @module lib/reseller/application-admin-ops
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';
import { z } from 'zod';

import { decryptPaymentDetails } from '@/lib/affiliate/payment-details-crypto';
import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import { onboardResellerSchema } from './admin-schemas';
import { duplicateFlags, findDuplicates } from './application-duplicates';
import { DOCUMENT_STORE } from './application-ops';
import {
  APPLICATION_STATUSES,
  OPEN_APPLICATION_STATUSES,
  type DocumentKind,
  type decideApplicationSchema,
  type onboardApplicationSchema,
  type updateChecklistSchema,
  type verifyPhoneSchema,
} from './application-schemas';
import {
  VALIDATION_TIERS,
  computeValidation,
  parseChecklist,
  type Checklist,
  type CheckItemId,
  type DocIntegrityFlag,
  type ScoringOutcome,
} from './application-scoring';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { onboardReseller, patchReseller } from './profile-ops';
import { signResellerObject } from './storage';
import { TRON_ADDRESS_PATTERN } from './usdt';

type Row = Prisma.ResellerApplicationGetPayload<object>;

const DUPLICATE_PREFIX = 'DUPLICATE_';

const flagSchema = z.object({
  code: z.string(),
  detail: z.string().optional(),
});

function readFlags(value: unknown): DocIntegrityFlag[] {
  const parsed = z.array(flagSchema).safeParse(value);
  return parsed.success ? (parsed.data as DocIntegrityFlag[]) : [];
}

function isOpen(status: string): boolean {
  return (OPEN_APPLICATION_STATUSES as readonly string[]).includes(status);
}

async function loadRow(id: string): Promise<Row> {
  const row = await prisma.resellerApplication.findUnique({ where: { id } });
  if (!row) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Application not found');
  }
  return row;
}

interface Evaluation {
  outcome: ScoringOutcome;
  flags: DocIntegrityFlag[];
  duplicates: Awaited<ReturnType<typeof findDuplicates>>;
}

/** Scores a row as it is now (or as it would be with `admin` as its admin lines). */
async function evaluate(row: Row, admin?: Checklist): Promise<Evaluation> {
  const [user, duplicates] = await Promise.all([
    prisma.user.findUnique({
      where: { id: row.userId },
      select: { emailVerified: true },
    }),
    findDuplicates({
      userId: row.userId,
      idNumberHmac: row.idNumberHmac,
      bankAccountHmac: row.bankAccountHmac,
      registeredTronWallet: row.registeredTronWallet,
      fileHashes: [
        row.idDocSha256,
        row.bankBookSha256,
        row.proofOfAddressSha256,
      ].filter((hash): hash is string => hash !== null),
    }),
  ]);
  const stored = parseChecklist(row.verificationChecklist);
  const flags = [
    ...readFlags(row.docIntegrityFlags).filter(
      (f) => !f.code.startsWith(DUPLICATE_PREFIX)
    ),
    ...duplicateFlags(duplicates),
  ];
  const storedCountry = stored.countryConsistency;
  const outcome = computeValidation(
    {
      emailVerified: Boolean(user?.emailVerified),
      phoneVerified: row.phoneVerifiedAt !== null,
      hasIdDocument: row.idDocKey !== null,
      hasBankDocument: row.bankBookKey !== null,
      hasProofOfAddress: row.proofOfAddressKey !== null,
      utilityBillIssuedOn: row.utilityBillIssuedOn,
      submittedAt: row.createdAt,
      pdpaConsentAccepted: row.pdpaConsentAccepted,
      walletValid: TRON_ADDRESS_PATTERN.test(row.registeredTronWallet),
      duplicateCollision: duplicates.length > 0,
      pdfEditorFlagged: flags.some((f) => f.code === 'PDF_EDITOR_PRODUCER'),
      countryConsistency:
        storedCountry?.source === 'AUTO'
          ? storedCountry.result
          : flags.some((f) => f.code === 'COUNTRY_MISMATCH')
            ? 'FAIL'
            : 'PENDING',
    },
    admin ?? stored
  );
  return { outcome, flags, duplicates };
}

function scoreColumns(
  evaluation: Evaluation
): Prisma.ResellerApplicationUpdateManyMutationInput {
  const { outcome, flags } = evaluation;
  return {
    validationScore: outcome.score,
    validationTier: outcome.tier,
    hardGatesPassed: outcome.hardGatesPassed,
    scoringVersion: outcome.version,
    verificationChecklist: outcome.checklist,
    docIntegrityFlags: flags.map((f) => ({ ...f })),
  };
}

/** Writes `data` only if the row is still open and unchanged since it was read, plus the audit. */
async function commit(
  row: Row,
  data: Prisma.ResellerApplicationUpdateManyMutationInput,
  audit: {
    action: string;
    adminId: string;
    ipAddress: string | null;
    metadata: Prisma.InputJsonValue;
  }
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const changed = await tx.resellerApplication.updateMany({
      where: {
        id: row.id,
        updatedAt: row.updatedAt,
        status: { in: [...OPEN_APPLICATION_STATUSES] },
      },
      data,
    });
    if (changed.count !== 1) {
      throw new AdminApiError(
        409,
        'CONFLICT',
        'The application changed in the meantime. Reload and try again'
      );
    }
    await writeResellerAudit(tx, {
      resellerId: null,
      actorId: audit.adminId,
      action: audit.action,
      entityType: 'ResellerApplication',
      entityId: row.id,
      metadata: audit.metadata,
      ipAddress: audit.ipAddress,
    });
  });
}

function assertOpen(row: Row): void {
  if (!isOpen(row.status)) {
    throw new AdminApiError(
      409,
      'APPLICATION_CLOSED',
      'This application has already been decided'
    );
  }
}

// ── Reading ────────────────────────────────────────────────────────────────

function summary(row: Row) {
  return {
    id: row.id,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    contactEmail: row.contactEmail,
    messagingChannel: row.messagingChannel,
    messagingHandle: row.messagingHandle,
    country: row.country,
    phoneMasked: row.phoneMasked,
    validationScore: row.validationScore,
    validationTier: row.validationTier,
    hardGatesPassed: row.hardGatesPassed,
    softFlagCount: readFlags(row.docIntegrityFlags).length,
    phoneVerifiedAt: row.phoneVerifiedAt?.toISOString() ?? null,
    utilityBillIssuedOn: row.utilityBillIssuedOn.toISOString().slice(0, 10),
  };
}

export async function listApplications(input: {
  status: string | null;
  tier: string | null;
  page: number;
  pageSize: number;
}) {
  const where: Prisma.ResellerApplicationWhereInput = {
    ...(input.status &&
    (APPLICATION_STATUSES as readonly string[]).includes(input.status)
      ? { status: input.status }
      : {}),
    ...(input.tier &&
    (VALIDATION_TIERS as readonly string[]).includes(input.tier)
      ? { validationTier: input.tier }
      : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.resellerApplication.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
    }),
    prisma.resellerApplication.count({ where }),
  ]);
  return {
    applications: rows.map(summary),
    total,
    page: input.page,
    pageSize: input.pageSize,
  };
}

/** Masked detail. An open application shows the figures as they are now. */
export async function getApplication(id: string) {
  const row = await loadRow(id);
  const open = isOpen(row.status);
  const { outcome, flags, duplicates } = await evaluate(row);
  return {
    ...summary(row),
    ...(open
      ? {
          validationScore: outcome.score,
          validationTier: outcome.tier,
          hardGatesPassed: outcome.hardGatesPassed,
          softFlagCount: flags.length,
        }
      : {}),
    failedGates: open ? outcome.failedGates : [],
    pendingGates: open ? outcome.pendingGates : [],
    scoringVersion: row.scoringVersion,
    verificationChecklist: open
      ? outcome.checklist
      : parseChecklist(row.verificationChecklist),
    docIntegrityFlags: open ? flags : readFlags(row.docIntegrityFlags),
    duplicates,
    secondaryMessagingChannel: row.secondaryMessagingChannel,
    secondaryMessagingHandle: row.secondaryMessagingHandle,
    socialChannelUrls: row.socialChannelUrls,
    registeredTronWallet: row.registeredTronWallet,
    publicDirectoryConsent: row.publicDirectoryConsent,
    publicContactChannel: row.publicContactChannel,
    publicContactHandle: row.publicContactHandle,
    phoneVerificationCode: row.phoneVerificationCode,
    phoneVerificationMethod: row.phoneVerificationMethod,
    phoneVerificationNote: row.phoneVerificationNote,
    phoneVerifiedBy: row.phoneVerifiedBy,
    documents: {
      id: row.idDocKey !== null,
      bank: row.bankBookKey !== null,
      poa: row.proofOfAddressKey !== null,
    },
    pdpaConsentVersion: row.pdpaConsentVersion,
    pdpaConsentAt: row.pdpaConsentAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    decisionNote: row.decisionNote,
    rejectionReason: row.rejectionReason,
    linkedResellerId: row.linkedResellerId,
    piiPurgedAt: row.piiPurgedAt?.toISOString() ?? null,
  };
}
export type ApplicationDetail = Awaited<ReturnType<typeof getApplication>>;
export type ApplicationSummary = ReturnType<typeof summary>;

const personalInfoSchema = z.object({
  fullLegalName: z.string(),
  residentialAddress: z.string(),
  phone: z.string(),
  idNumber: z.string(),
  bankName: z.string(),
  bankBranch: z.string(),
  bankAccountHolder: z.string(),
  bankAccountNumber: z.string(),
  wiseAccount: z.string().optional(),
  skrillAccount: z.string().optional(),
});
export type PersonalInfo = z.infer<typeof personalInfoSchema>;

/** Decrypts on demand. The audit row is written before the plaintext is returned. */
export async function revealApplication(input: {
  id: string;
  adminId: string;
  ipAddress: string | null;
  purpose?: 'REVIEW' | 'ONBOARDING';
}): Promise<PersonalInfo> {
  const row = await loadRow(input.id);
  if (row.personalInfoEncrypted === null) {
    throw new AdminApiError(
      410,
      'PII_PURGED',
      'The personal data was deleted under the retention rule'
    );
  }
  const info = personalInfoSchema.parse(
    decryptPaymentDetails(row.personalInfoEncrypted)
  );
  await writeResellerAudit(prisma, {
    resellerId: null,
    actorId: input.adminId,
    action: RESELLER_ADMIN_ACTION.APPLICATION_PII_REVEALED,
    entityType: 'ResellerApplication',
    entityId: row.id,
    metadata: { purpose: input.purpose ?? 'REVIEW' },
    ipAddress: input.ipAddress,
  });
  return info;
}

/** A short-lived download URL for one KYC document, audited. */
export async function viewApplicationDocument(input: {
  id: string;
  document: DocumentKind;
  adminId: string;
  ipAddress: string | null;
}): Promise<{ url: string }> {
  const row = await loadRow(input.id);
  const key = {
    id: row.idDocKey,
    bank: row.bankBookKey,
    poa: row.proofOfAddressKey,
  }[input.document];
  if (!key) {
    throw new AdminApiError(404, 'NOT_FOUND', 'No such document');
  }
  const extension = key.slice(key.lastIndexOf('.') + 1);
  const url = await signResellerObject({
    key,
    prefix: DOCUMENT_STORE[input.document].prefix,
    attachmentFilename: `kyc-${input.document}-${row.id}.${extension}`,
  });
  await writeResellerAudit(prisma, {
    resellerId: null,
    actorId: input.adminId,
    action: RESELLER_ADMIN_ACTION.KYC_DOC_VIEWED,
    entityType: 'ResellerApplication',
    entityId: row.id,
    metadata: { kind: input.document },
    ipAddress: input.ipAddress,
  });
  return { url };
}

// ── Changing ───────────────────────────────────────────────────────────────

export async function verifyApplicationPhone(input: {
  id: string;
  body: z.infer<typeof verifyPhoneSchema>;
  adminId: string;
  ipAddress: string | null;
  now?: Date;
}) {
  const row = await loadRow(input.id);
  assertOpen(row);
  const verified = {
    phoneVerifiedAt: input.now ?? new Date(),
    phoneVerifiedBy: input.adminId,
    phoneVerificationMethod: input.body.method,
    phoneVerificationNote: input.body.note ?? null,
  };
  const evaluation = await evaluate({ ...row, ...verified });
  await commit(
    row,
    { ...verified, ...scoreColumns(evaluation), status: 'UNDER_REVIEW' },
    {
      action: RESELLER_ADMIN_ACTION.APPLICATION_PHONE_VERIFIED,
      adminId: input.adminId,
      ipAddress: input.ipAddress,
      metadata: {
        method: input.body.method,
        score: evaluation.outcome.score,
        tier: evaluation.outcome.tier,
      },
    }
  );
  return getApplication(row.id);
}

export async function updateApplicationChecklist(input: {
  id: string;
  body: z.infer<typeof updateChecklistSchema>;
  adminId: string;
  ipAddress: string | null;
}) {
  const row = await loadRow(input.id);
  assertOpen(row);
  const checklist = parseChecklist(row.verificationChecklist);
  for (const [key, entry] of Object.entries(input.body.items)) {
    checklist[key as CheckItemId] = {
      result: entry.result,
      ...(entry.note ? { note: entry.note } : {}),
      source: 'ADMIN',
    };
  }
  const evaluation = await evaluate(row, checklist);
  await commit(
    row,
    { ...scoreColumns(evaluation), status: 'UNDER_REVIEW' },
    {
      action: RESELLER_ADMIN_ACTION.APPLICATION_CHECKLIST_UPDATED,
      adminId: input.adminId,
      ipAddress: input.ipAddress,
      // results only: a note is free text and may name a person
      metadata: {
        items: Object.fromEntries(
          Object.entries(input.body.items).map(([k, v]) => [k, v.result])
        ),
        score: evaluation.outcome.score,
        tier: evaluation.outcome.tier,
      },
    }
  );
  return getApplication(row.id);
}

export async function decideApplication(input: {
  id: string;
  body: z.infer<typeof decideApplicationSchema>;
  adminId: string;
  ipAddress: string | null;
  now?: Date;
}) {
  const row = await loadRow(input.id);
  assertOpen(row);
  const { body } = input;
  const evaluation = await evaluate(row);
  const reviewed = {
    reviewedBy: input.adminId,
    reviewedAt: input.now ?? new Date(),
    decisionNote: body.decisionNote ?? null,
  };

  if (body.decision === 'APPROVE') {
    if (row.phoneVerifiedAt === null) {
      throw new AdminApiError(
        409,
        'PHONE_NOT_VERIFIED',
        'Verify the phone number before approving'
      );
    }
    const { outcome } = evaluation;
    if (!outcome.hardGatesPassed) {
      throw new AdminApiError(
        409,
        'HARD_GATES_FAILED',
        'Hard gates are not all passed',
        {
          failedGates: outcome.failedGates,
          pendingGates: outcome.pendingGates,
        }
      );
    }
  }

  const status = body.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
  await commit(
    row,
    {
      ...scoreColumns(evaluation),
      ...reviewed,
      status,
      ...(body.decision === 'REJECT'
        ? { rejectionReason: body.rejectionReason }
        : {}),
    },
    {
      action:
        status === 'APPROVED'
          ? RESELLER_ADMIN_ACTION.APPLICATION_APPROVED
          : RESELLER_ADMIN_ACTION.APPLICATION_REJECTED,
      adminId: input.adminId,
      ipAddress: input.ipAddress,
      metadata: {
        score: evaluation.outcome.score,
        tier: evaluation.outcome.tier,
      },
    }
  );
  return getApplication(row.id);
}

/**
 * Creates the `PENDING_ONBOARDING` reseller profile of an approved application, through the same
 * writer and validation as the manual onboarding form. The legal name is decrypted on the server
 * (audited) and never travels through the browser.
 */
export async function onboardFromApplication(input: {
  id: string;
  body: z.infer<typeof onboardApplicationSchema>;
  adminId: string;
  ipAddress: string | null;
}) {
  const row = await loadRow(input.id);
  if (row.status !== 'APPROVED') {
    throw new AdminApiError(
      409,
      'NOT_APPROVED',
      'Only an approved application can be onboarded'
    );
  }
  if (row.linkedResellerId) {
    throw new AdminApiError(
      409,
      'ALREADY_ONBOARDED',
      'This application is already linked to a reseller'
    );
  }
  const user = await prisma.user.findUnique({
    where: { id: row.userId },
    select: { email: true },
  });
  if (!user) {
    throw new AdminApiError(404, 'USER_NOT_FOUND', 'Account not found');
  }
  const info = await revealApplication({
    id: row.id,
    adminId: input.adminId,
    ipAddress: input.ipAddress,
    purpose: 'ONBOARDING',
  });
  const { payoutMethod } = input.body;
  const onFile =
    payoutMethod === 'WISE'
      ? info.wiseAccount
      : payoutMethod === 'SKRILL'
        ? info.skrillAccount
        : undefined;
  const data = onboardResellerSchema.parse({
    userEmail: user.email,
    partnerHandle: input.body.partnerHandle,
    fullLegalName: info.fullLegalName,
    country: row.country,
    primaryChannelUrl: row.socialChannelUrls[0],
    primaryPlatform: input.body.primaryPlatform,
    contactEmail: row.contactEmail,
    messagingChannel: row.messagingChannel,
    messagingHandle: row.messagingHandle,
    payoutMethod,
    payoutAccount: input.body.payoutAccount ?? onFile ?? '',
  });
  const reseller = await onboardReseller(data, input.adminId, input.ipAddress);

  await prisma.$transaction(async (tx) => {
    await tx.resellerApplication.update({
      where: { id: row.id },
      data: { linkedResellerId: reseller.id },
    });
    await writeResellerAudit(tx, {
      resellerId: reseller.id,
      actorId: input.adminId,
      action: RESELLER_ADMIN_ACTION.APPLICATION_ONBOARDED,
      entityType: 'ResellerApplication',
      entityId: row.id,
      ipAddress: input.ipAddress,
    });
  });
  await patchReseller(
    reseller.id,
    {
      action: 'set_tron_wallets',
      registeredTronWallet: row.registeredTronWallet,
    },
    input.adminId,
    input.ipAddress
  );
  return { resellerId: reseller.id };
}
