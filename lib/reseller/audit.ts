import 'server-only';

import type { Prisma } from '.prisma/non-market-client';

type Writer = Pick<Prisma.TransactionClient, 'resellerAuditLog'>;

/** Audit `action` values the monolith writes in Milestone 3 (money-service writes its own). */
export const RESELLER_ADMIN_ACTION = {
  RESELLER_ONBOARDED: 'RESELLER_ONBOARDED',
  RESELLER_SUSPENDED: 'RESELLER_SUSPENDED',
  RESELLER_REACTIVATED: 'RESELLER_REACTIVATED',
  TAX_STATUS_SET: 'TAX_STATUS_SET',
  TAX_DOCUMENT_UPLOADED: 'TAX_DOCUMENT_UPLOADED',
  CONTRACT_DRAFTED: 'CONTRACT_DRAFTED',
  CONTRACT_ACTIVATED: 'CONTRACT_ACTIVATED',
  CONTRACT_NOTICE_SERVED: 'CONTRACT_NOTICE_SERVED',
  CONTRACT_DOCUMENT_VIEWED: 'CONTRACT_DOCUMENT_VIEWED',
  BATCH_ISSUED: 'BATCH_ISSUED',
  CODES_EXPORTED: 'CODES_EXPORTED',
  CODE_REVOKED: 'CODE_REVOKED',
  SETTLEMENT_CREATED: 'SETTLEMENT_CREATED',
  SETTLEMENT_REJECTED: 'SETTLEMENT_REJECTED',
  SLIP_VIEWED: 'SLIP_VIEWED',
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
      actorRole: 'ADMIN',
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
      ipAddress: input.ipAddress ?? null,
    },
  });
}
