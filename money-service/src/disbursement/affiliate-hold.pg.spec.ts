/**
 * The affiliate hold against a REAL PostgreSQL. The unit specs check the query shape; this proves
 * what the queries do: a suspended partner is skipped, a payment already batched is released, and
 * reactivating makes the money payable again with no data repair.
 *
 * SKIPPED unless both are set (scratch cluster with the monolith schema applied):
 *   CYCLE_PG_URL         postgres URL of a localhost / 127.0.0.1 superuser connection
 *   CYCLE_PG_ALLOW_WIPE  "yes" (rows are tagged with a random run id; none are deleted by hand)
 *
 * Run: npx jest src/disbursement/affiliate-hold.pg.spec.ts --runInBand --testRegex 'affiliate-hold.pg.spec.ts$'
 */

import { randomBytes } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Client } from 'pg';

import type { PrismaService } from '../prisma/prisma.service';

import { BatchManagerService } from './batch-manager.service';
import { CommissionAggregatorService } from './commission-aggregator.service';
import { DisbursementProcessorService } from './disbursement-processor.service';
import { PaymentOrchestratorService } from './payment-orchestrator.service';
import { MockPaymentProvider } from './providers/mock-provider';
import { RetryHandlerService } from './retry-handler.service';
import { TransactionLoggerService } from './transaction-logger.service';
import { TransactionService } from './transaction.service';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const suite = enabled ? describe : describe.skip;

/**
 * Reports every payment as sent under the id it was asked for. MockPaymentProvider
 * invents its own ids, which the orchestrator cannot match to a transaction.
 */
function paying(): MockPaymentProvider {
  const provider = new MockPaymentProvider({ failureRate: 0 });
  jest
    .spyOn(provider, 'sendBatchPayment')
    .mockImplementation(async (requests) => ({
      success: true,
      batchId: 'spec',
      totalAmount: requests.reduce((sum, r) => sum + r.amount, 0),
      successCount: requests.length,
      failedCount: 0,
      results: requests.map((r) => ({
        success: true,
        transactionId: String(r.metadata?.['transactionId']),
        status: 'COMPLETED' as const,
        amount: r.amount,
      })),
    }));
  return provider;
}

const RUN = randomBytes(4).toString('hex');
const DAY = 86_400_000;
const LONG_AGO = new Date(Date.now() - 100 * DAY).toISOString();
const NEXT_YEAR = new Date(Date.now() + 365 * DAY).toISOString();

suite('affiliate hold on PostgreSQL', () => {
  let admin: Client;
  let prisma: PrismaClient;

  async function insert(
    table: string,
    row: Record<string, unknown>
  ): Promise<void> {
    const keys = Object.keys(row);
    await admin.query(
      `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(', ')}) VALUES (${keys
        .map((_, i) => `$${i + 1}`)
        .join(', ')})`,
      keys.map((k) => row[k])
    );
  }

  async function affiliate(name: string, amounts: number[]) {
    const id = `${RUN}-${name}`;
    await insert('AffiliateProfile', {
      id,
      userId: `${id}-user`,
      fullName: name,
      country: 'TH',
      paymentMethod: 'PAYPAL',
      paymentDetails: '{}',
      status: 'ACTIVE',
      updatedAt: LONG_AGO,
    });
    await insert('AffiliateCode', {
      id: `${id}-code`,
      code: `${RUN}${name}`.toUpperCase(),
      affiliateProfileId: id,
      discountPercent: 10,
      commissionPercent: 15,
      expiresAt: NEXT_YEAR,
      updatedAt: LONG_AGO,
    });
    const commissions = amounts.map((_, i) => `${id}-comm-${i}`);
    for (const [i, amount] of amounts.entries()) {
      await insert('Commission', {
        id: commissions[i],
        affiliateProfileId: id,
        affiliateCodeId: `${id}-code`,
        userId: `${id}-buyer-${i}`,
        grossRevenue: amount * 5,
        discountAmount: 0,
        netRevenue: amount * 5,
        commissionAmount: amount,
        status: 'PENDING',
        earnedAt: LONG_AGO,
        updatedAt: LONG_AGO,
      });
    }
    return { id, commissions };
  }

  const setStatus = async (id: string, status: string): Promise<void> => {
    await admin.query(
      `UPDATE "AffiliateProfile" SET "status" = $2 WHERE "id" = $1`,
      [id, status]
    );
  };

  const statuses = async (ids: string[]): Promise<string[]> =>
    (
      await admin.query(
        `SELECT "status" FROM "Commission" WHERE "id" = ANY($1) ORDER BY "id"`,
        [ids]
      )
    ).rows.map((r) => r.status as string);

  beforeAll(async () => {
    admin = new Client({ connectionString: URL });
    await admin.connect();
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: URL }),
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await admin?.end();
  });

  it('holds, releases a batched payment, and pays after reactivation', async () => {
    const db = prisma as unknown as PrismaService;
    const logger = new TransactionLoggerService(db);
    const transactions = new TransactionService(db);
    const batches = new BatchManagerService(db, logger, transactions);
    const settings = {
      get: async () => ({ minimumPayoutUsd: 1, commissionApprovalDays: 14 }),
    } as never;
    const aggregator = new CommissionAggregatorService(db, settings);
    const none = {} as never;
    const processor = new DisbursementProcessorService(
      db,
      none,
      none,
      none,
      none,
      none,
      none
    );
    const orchestrator = new PaymentOrchestratorService(
      db,
      logger,
      new RetryHandlerService(db),
      batches,
      transactions
    );
    const held = await affiliate('held', [40, 60]);
    const honest = await affiliate('honest', [70]);
    const mine = async (): Promise<string[]> =>
      (await aggregator.getAllPayableAffiliates(1))
        .map((a) => a.affiliateId)
        .filter((id) => id.startsWith(RUN))
        .sort();

    // Approval skips the suspended affiliate and leaves the rows PENDING.
    await setStatus(held.id, 'SUSPENDED');
    await processor.approveMaturedCommissions(14);
    expect(await statuses(held.commissions)).toEqual(['PENDING', 'PENDING']);
    expect(await statuses(honest.commissions)).toEqual(['APPROVED']);
    expect(await mine()).toEqual([honest.id]);

    // Approved and batched while ACTIVE, then suspended before execution.
    await setStatus(held.id, 'ACTIVE');
    await processor.approveMaturedCommissions(14);
    const aggregates = (await aggregator.getAllPayableAffiliates(1)).filter(
      (a) => a.affiliateId.startsWith(RUN)
    );
    const batch = await batches.createBatch(aggregates, 'MOCK', 'spec');
    await setStatus(held.id, 'SUSPENDED');
    const outcome = await orchestrator.executeBatch(batch.id, paying());

    expect(outcome.successCount).toBe(1);
    expect(await statuses(honest.commissions)).toEqual(['PAID']);
    expect(await statuses(held.commissions)).toEqual(['APPROVED', 'APPROVED']);
    const left = await prisma.paymentBatch.findUniqueOrThrow({
      where: { id: batch.id },
      include: { transactions: true },
    });
    expect(left.transactions.map((t) => t.commissionId)).toEqual(
      honest.commissions
    );
    expect(left.paymentCount).toBe(1);
    expect(Number(left.totalAmount)).toBe(70);
    expect(await mine()).toEqual([]);

    // Reactivation alone makes the money payable again.
    await setStatus(held.id, 'ACTIVE');
    expect(await mine()).toEqual([held.id]);
  });
});
