/**
 * What the Remittance Agent services share (Milestone 3): the append-only audit row, the refusals
 * and the two checks that stand in front of every movement of an agent's money.
 *
 * @module remittance/remittance-common
 */

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomInt } from 'crypto';

import { RemittanceInsufficientBalanceError } from './remittance-ledger';

export type Tx = Prisma.TransactionClient;

/**
 * An empty balance or running total. The money columns have no database default, so a new row
 * states it; it is not a configured figure.
 */
export const ZERO = new Prisma.Decimal(0);

/** A decision that moves money is never sent without a key that makes a retry safe. */
export function requireIdempotencyKey(request: {
  headers: Record<string, unknown>;
}): void {
  const key = request.headers['idempotency-key'];
  if (typeof key !== 'string' || key.trim() === '') {
    throw new BadRequestException({
      error: 'Send an Idempotency-Key with this request',
      code: 'IDEMPOTENCY_KEY_REQUIRED',
    });
  }
}

export function notFound(what: string): NotFoundException {
  return new NotFoundException({
    error: `${what} not found`,
    code: 'NOT_FOUND',
  });
}

export function conflict(
  code: string,
  error: string,
  extra: Record<string, unknown> = {}
): ConflictException {
  return new ConflictException({ error, code, ...extra });
}

export async function writeAudit(
  tx: Tx,
  entry: {
    actorRole: 'ADMIN' | 'AGENT';
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    reason?: string;
    before?: Prisma.InputJsonValue;
    after?: Prisma.InputJsonValue;
  }
): Promise<void> {
  await tx.remittanceAuditLog.create({
    data: {
      actorRole: entry.actorRole,
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      reason: entry.reason,
      beforeJson: entry.before,
      afterJson: entry.after,
    },
  });
}

/** An administrator may not decide about their own agent account. */
export function assertNotOwnAccount(
  adminId: string,
  agentUserId: string
): void {
  if (adminId === agentUserId) {
    throw new ForbiddenException({
      error: 'Another administrator must decide about your own agent account',
      code: 'REMITTANCE_SELF_APPROVAL',
    });
  }
}

/** Money only moves out to an account that is ACTIVE, not locked and not deleted. */
export async function assertAgentAccountActive(
  tx: Tx,
  userId: string
): Promise<void> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { accountStatus: true, isActive: true, deletedAt: true },
  });
  if (
    !user ||
    user.accountStatus !== 'ACTIVE' ||
    user.isActive !== true ||
    user.deletedAt !== null
  ) {
    throw conflict(
      'REMITTANCE_AGENT_ACCOUNT_NOT_ACTIVE',
      "The agent's account is not active"
    );
  }
}

/** Runs `work`, answering a short balance with 409 instead of a 500. */
export async function withBalanceRefusal<T>(
  work: () => Promise<T>
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RemittanceInsufficientBalanceError) {
      throw conflict(
        'REMITTANCE_INSUFFICIENT_BALANCE',
        'The balance is not enough for this',
        { bucket: error.bucket }
      );
    }
    throw error;
  }
}

const REFERENCE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** A short reference a person can read out: `PREFIX-XXXXXXXXXXXX`. */
export function newReference(prefix: string): string {
  let body = '';
  for (let i = 0; i < 12; i += 1) {
    // randomInt is uniform; a byte modulo the alphabet's length would favour some characters.
    body += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  }
  return `${prefix}-${body}`;
}

/** The last 4 characters of an account number or address, the rest hidden. */
export function maskIdentifier(identifier: string): string {
  const compact = identifier.replace(/\s+/g, '');
  return `••••${compact.slice(-4)}`;
}
