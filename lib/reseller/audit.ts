import 'server-only';

import type { Prisma } from '.prisma/non-market-client';

type Writer = Pick<Prisma.TransactionClient, 'resellerAuditLog'>;

/**
 * Audit `action` values the monolith writes (Milestones 3 and 4; money-service writes its own:
 * the settlement, breach, payout-reveal, `BONUS_CLAIM_*` decisions and `SLA_ALERT_TRIGGERED`).
 */
export const RESELLER_ADMIN_ACTION = {
  RESELLER_ONBOARDED: 'RESELLER_ONBOARDED',
  RESELLER_SUSPENDED: 'RESELLER_SUSPENDED',
  RESELLER_REACTIVATED: 'RESELLER_REACTIVATED',
  TAX_STATUS_SET: 'TAX_STATUS_SET',
  TRON_WALLETS_SET: 'TRON_WALLETS_SET',
  TAX_DOCUMENT_UPLOADED: 'TAX_DOCUMENT_UPLOADED',
  CONTRACT_DRAFTED: 'CONTRACT_DRAFTED',
  CONTRACT_ACTIVATED: 'CONTRACT_ACTIVATED',
  CONTRACT_NOTICE_SERVED: 'CONTRACT_NOTICE_SERVED',
  CONTRACT_DOCUMENT_VIEWED: 'CONTRACT_DOCUMENT_VIEWED',
  BATCH_ISSUED: 'BATCH_ISSUED',
  CODES_EXPORTED: 'CODES_EXPORTED',
  CODE_REVOKED: 'CODE_REVOKED',
  CODES_REPORTED_SOLD: 'CODES_REPORTED_SOLD',
  CONTRACT_DRAFT_DOWNLOADED: 'CONTRACT_DRAFT_DOWNLOADED',
  SETTLEMENT_CREATED: 'SETTLEMENT_CREATED',
  SETTLEMENT_REJECTED: 'SETTLEMENT_REJECTED',
  SLIP_VIEWED: 'SLIP_VIEWED',
  VIDEO_SUBMITTED: 'VIDEO_SUBMITTED',
  VIDEO_REVIEWED: 'VIDEO_REVIEWED',
  VIDEO_PUBLISHED: 'VIDEO_PUBLISHED',
  VIDEO_STRIKE: 'VIDEO_STRIKE',
  AD_CODE_SUBMITTED: 'AD_CODE_SUBMITTED',
  AD_CODE_REVEALED: 'AD_CODE_REVEALED',
  BONUS_CLAIM_SUBMITTED: 'BONUS_CLAIM_SUBMITTED',
  ANALYTICS_VIEWED: 'ANALYTICS_VIEWED',
  BONUS_AI_RETRIED: 'BONUS_AI_RETRIED',
  // View Bonus v2 M3: a reseller's read-only YouTube connection.
  YOUTUBE_CONNECTED: 'YOUTUBE_CONNECTED',
  YOUTUBE_DISCONNECTED: 'YOUTUBE_DISCONNECTED',
  REPORTS_EXPORTED: 'REPORTS_EXPORTED',
  CRYPTO_LEDGER_IMPORTED: 'CRYPTO_LEDGER_IMPORTED',
  APPLICATION_SUBMITTED: 'APPLICATION_SUBMITTED',
  APPLICATION_PII_REVEALED: 'APPLICATION_PII_REVEALED',
  KYC_DOC_VIEWED: 'KYC_DOC_VIEWED',
  APPLICATION_PHONE_VERIFIED: 'APPLICATION_PHONE_VERIFIED',
  APPLICATION_CHECKLIST_UPDATED: 'APPLICATION_CHECKLIST_UPDATED',
  APPLICATION_APPROVED: 'APPLICATION_APPROVED',
  APPLICATION_REJECTED: 'APPLICATION_REJECTED',
  APPLICATION_ONBOARDED: 'APPLICATION_ONBOARDED',
  APPLICATION_PII_PURGED: 'APPLICATION_PII_PURGED',
  // Milestone 6d: an Admin changed what the public directory shows (or hides) for a reseller.
  PUBLIC_LISTING_UPDATED: 'PUBLIC_LISTING_UPDATED',
  // Claim on redeem: an admin decided a buyer's report, released a claim or raised a ceiling.
  CODE_REPORT_DECIDED: 'CODE_REPORT_DECIDED',
  // problem cases
  APPEAL_GRANTED: 'APPEAL_GRANTED',
  APPEAL_REJECTED: 'APPEAL_REJECTED',
  CASE_DEBT_SETTLED: 'CASE_DEBT_SETTLED',
  CASE_DEBT_CANCELLED: 'CASE_DEBT_CANCELLED',
  CLAIM_RELEASED: 'CLAIM_RELEASED',
  RAISED_CAP_SET: 'RAISED_CAP_SET',
  // Ratings and reviews: an admin's moderation decision (the reason, never the text).
  REVIEW_APPROVED: 'REVIEW_APPROVED',
  REVIEW_HIDDEN: 'REVIEW_HIDDEN',
  REVIEW_RESTORED: 'REVIEW_RESTORED',
  REVIEW_REPORT_DISMISSED: 'REVIEW_REPORT_DISMISSED',
  // Free sample codes (Milestone 1). `resellerId` is null for codes the admin holds.
  SAMPLE_BATCH_ISSUED: 'SAMPLE_BATCH_ISSUED',
  SAMPLE_CODES_EXPORTED: 'SAMPLE_CODES_EXPORTED',
  SAMPLE_CODE_REVOKED: 'SAMPLE_CODE_REVOKED',
  SAMPLE_CODE_HANDED_OUT: 'SAMPLE_CODE_HANDED_OUT',
  // Free sample codes (Milestone 2): written with actorRole 'USER'.
  SAMPLE_CODE_REDEEMED: 'SAMPLE_CODE_REDEEMED',
  // An Admin ended or gave back one account's sample (`entityType` 'User').
  SAMPLE_TRIAL_ENDED: 'SAMPLE_TRIAL_ENDED',
  SAMPLE_TRIAL_RESTORED: 'SAMPLE_TRIAL_RESTORED',
} as const;

export interface AuditInput {
  resellerId: string | null;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  /** Never a plaintext code, payout detail, tax id or object key. */
  metadata?: Prisma.InputJsonValue;
  ipAddress?: string | null;
  /**
   * Who acted: an admin (the default), the reseller on the self-serve portal (Milestone 5), an
   * applicant (Milestone 6c) or the retention cron.
   */
  actorRole?: 'ADMIN' | 'RESELLER' | 'USER' | 'SYSTEM_CRON';
}

/** Appends one admin audit row (the table is append-only: a trigger refuses UPDATE / DELETE). */
export async function writeResellerAudit(
  client: Writer,
  input: AuditInput
): Promise<void> {
  await client.resellerAuditLog.create({
    data: {
      resellerId: input.resellerId,
      actorId: input.actorId,
      actorRole: input.actorRole ?? 'ADMIN',
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
      ipAddress: input.ipAddress ?? null,
    },
  });
}
