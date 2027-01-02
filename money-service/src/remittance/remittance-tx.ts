/**
 * The canonical lock order and the bounded retry of every Remittance money transaction
 * (design rev 5.3, section 11.4):
 *
 *     User -> RemittanceCountryQueue -> RemittanceOrder -> RemittanceAgentWallet
 *          -> RemittanceAgent (id ascending) -> Subscription
 *
 * A transaction takes only the locks it needs, but never out of this order.
 *
 * User and agent rows are locked FOR NO KEY UPDATE: that excludes every other writer, yet does not
 * block the FK share lock taken when a row referencing them is inserted (a top-up's ledger row
 * references the agent). The queue, order and wallet rows are locked FOR UPDATE.
 *
 * The monolith's card-checkout release uses a copy of the SHARED block below
 * (lib/remittance/tx.ts); __tests__/lib/remittance/twins.test.ts fails on any difference.
 *
 * @module remittance/remittance-tx
 */

import { Prisma } from '@prisma/client';

// SHARED-BEGIN (byte-identical in lib/remittance/tx.ts and money-service/src/remittance)

export const REMITTANCE_TX_OPTIONS = {
  maxWait: 5_000,
  timeout: 20_000,
} as const;

/** Tries in all, the first one included. */
export const REMITTANCE_TX_MAX_ATTEMPTS = 3;

/** serialization_failure and deadlock_detected */
const RETRYABLE_SQLSTATES: readonly string[] = ['40001', '40P01'];

const RETRYABLE_MESSAGE = /deadlock detected|could not serialize access/i;

/** Every place Prisma and its driver adapter put the code of a failed statement. */
function errorCodes(error: unknown, depth = 0): string[] {
  if (typeof error !== 'object' || error === null || depth > 4) return [];
  const record = error as Record<string, unknown>;
  const codes: string[] = [];
  for (const key of ['code', 'originalCode']) {
    const value = record[key];
    if (typeof value === 'string') codes.push(value);
  }
  for (const key of ['meta', 'cause', 'driverAdapterError']) {
    codes.push(...errorCodes(record[key], depth + 1));
  }
  return codes;
}

/** A write conflict or a deadlock: nothing was committed and the same work may run again. */
export function isRetryableTransactionError(error: unknown): boolean {
  if (
    errorCodes(error).some(
      (code) => code === 'P2034' || RETRYABLE_SQLSTATES.includes(code)
    )
  ) {
    return true;
  }
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === 'string' && RETRYABLE_MESSAGE.test(message);
}

/** A unique index refused the write. PostgreSQL aborts the transaction, so it starts again. */
export function isUniqueViolation(error: unknown): boolean {
  return errorCodes(error).some((code) => code === 'P2002' || code === '23505');
}

export interface RemittanceRetryOptions {
  /** Also restart when a unique index refused the write (a reference, an IDR code). */
  restartOnUnique?: boolean;
  /** For tests. */
  sleep?: (ms: number) => Promise<void>;
}

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Runs `run` again from the start, at most `REMITTANCE_TX_MAX_ATTEMPTS` times in all. */
export async function withRemittanceRetry<T>(
  run: () => Promise<T>,
  options: RemittanceRetryOptions = {}
): Promise<T> {
  const sleep = options.sleep ?? pause;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const again =
        isRetryableTransactionError(error) ||
        (options.restartOnUnique === true && isUniqueViolation(error));
      if (!again || attempt >= REMITTANCE_TX_MAX_ATTEMPTS) throw error;
      // Jittered, so the two that collided do not collide again in step.
      await sleep(50 * attempt + Math.floor(Math.random() * 100));
    }
  }
}

export interface RemittanceTransactionRunner {
  $transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { maxWait?: number; timeout?: number }
  ): Promise<T>;
}

/** One money transaction: the fixed time limits and the bounded retry. */
export function runRemittanceTx<T>(
  db: RemittanceTransactionRunner,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  options: RemittanceRetryOptions = {}
): Promise<T> {
  return withRemittanceRetry(
    () => db.$transaction(work, REMITTANCE_TX_OPTIONS),
    options
  );
}

type Tx = Prisma.TransactionClient;

/** A country without its queue row locks nothing, so nothing may go on. */
export class RemittanceQueueNotConfiguredError extends Error {
  constructor(readonly countryCode: string) {
    super(`no assignment queue for ${countryCode}`);
    this.name = 'RemittanceQueueNotConfiguredError';
  }
}

/** Locks the customer's row. `false` when there is none. */
export async function lockUser(tx: Tx, userId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
  return rows.length === 1;
}

/** @throws RemittanceQueueNotConfiguredError */
export async function lockCountryQueue(
  tx: Tx,
  countryCode: string
): Promise<void> {
  const rows = await tx.$queryRaw<Array<{ countryCode: string }>>`
    SELECT "countryCode" FROM "RemittanceCountryQueue"
     WHERE "countryCode" = ${countryCode}
       FOR UPDATE`;
  if (rows.length !== 1) {
    throw new RemittanceQueueNotConfiguredError(countryCode);
  }
}

/** Locks one order row; read it again afterwards. `false` when there is none. */
export async function lockOrder(tx: Tx, orderId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "RemittanceOrder" WHERE "id" = ${orderId} FOR UPDATE`;
  return rows.length === 1;
}

/** Locks agent rows in id order, whatever order the ids come in. */
export async function lockAgents(
  tx: Tx,
  agentIds: readonly string[]
): Promise<void> {
  if (agentIds.length === 0) return;
  await tx.$queryRaw`
    SELECT "id" FROM "RemittanceAgent"
     WHERE "id" IN (${Prisma.join([...agentIds])})
     ORDER BY "id" ASC
       FOR NO KEY UPDATE`;
}

// SHARED-END

/** Locks the customer's subscription row, the last lock of the order. No row locks nothing. */
export async function lockSubscription(tx: Tx, userId: string): Promise<void> {
  await tx.$queryRaw`
    SELECT "id" FROM "Subscription" WHERE "userId" = ${userId} FOR UPDATE`;
}
