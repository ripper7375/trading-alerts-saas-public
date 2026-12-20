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
  REPORTS_EXPORTED: 'REPORTS_EXPORTED',
  CRYPTO_LEDGER_IMPORTED: 'CRYPTO_LEDGER_IMPORTED',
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
  /** Who acted: an admin (the default) or the reseller on the self-serve portal (Milestone 5). */
  actorRole?: 'ADMIN' | 'RESELLER';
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
