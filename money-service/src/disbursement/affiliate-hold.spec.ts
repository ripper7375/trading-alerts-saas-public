/**
 * A partner whose affiliate profile is not ACTIVE is held: nothing is approved, selected or paid,
 * and nothing is cancelled. Twin of __tests__/lib/disbursement/affiliate-hold.test.ts.
 */
import { ConflictException } from '@nestjs/common';

import type { PrismaService } from '../prisma/prisma.service';
import { createPrismaMock } from '../test-utils/prisma-mock';
import { WiseBatchesController } from '../wise/controllers/wise-batches.controller';

import { AFFILIATE_ON_HOLD_REASON } from './affiliate-hold';
import { BatchManagerService } from './batch-manager.service';
import { CommissionAggregatorService } from './commission-aggregator.service';
import { DisbursementProcessorService } from './disbursement-processor.service';
import { PaymentOrchestratorService } from './payment-orchestrator.service';
import { MockPaymentProvider } from './providers/mock-provider';
import { RetryHandlerService } from './retry-handler.service';
import { TransactionLoggerService } from './transaction-logger.service';
import { TransactionService } from './transaction.service';

const ACTIVE_ONLY = { status: 'ACTIVE' };

let prisma: ReturnType<typeof createPrismaMock>;
const db = (): PrismaService => prisma as unknown as PrismaService;

const txn = (n: number, affiliateStatus: string) => ({
  id: `dtx-${n}`,
  transactionId: `TXN-${n}`,
  commissionId: `comm-${n}`,
  status: 'PENDING',
  amount: 100,
  currency: 'USD',
  payeeRiseId: null,
  commission: {
    id: `comm-${n}`,
    affiliateProfileId: `aff-${n}`,
    affiliateProfile: { status: affiliateStatus },
  },
});

const batch = (transactions: ReturnType<typeof txn>[]) =>
  ({
    id: 'batch-1',
    batchNumber: 'BATCH-1',
    currency: 'USD',
    status: 'PENDING',
    transactions,
    auditLogs: [],
  }) as never;

const orchestrator = (): PaymentOrchestratorService => {
  const logger = new TransactionLoggerService(db());
  return new PaymentOrchestratorService(
    db(),
    logger,
    new RetryHandlerService(db()),
    new BatchManagerService(db(), logger, new TransactionService(db())),
    new TransactionService(db())
  );
};

beforeEach(() => {
  prisma = createPrismaMock();
  prisma.$transaction.mockImplementation(((
    work: (tx: typeof prisma) => unknown
  ) => work(prisma)) as never);
  prisma.commission.findMany.mockResolvedValue([]);
  prisma.commission.updateMany.mockResolvedValue({ count: 0 } as never);
});

describe('approval and selection', () => {
  it('approves only commissions of ACTIVE affiliates', async () => {
    const none = {} as never;
    const processor = new DisbursementProcessorService(
      db(),
      none,
      none,
      none,
      none,
      none,
      none
    );

    await processor.approveMaturedCommissions(14);

    expect(prisma.commission.updateMany.mock.calls[0]?.[0].where).toEqual(
      expect.objectContaining({
        status: 'PENDING',
        affiliateProfile: ACTIVE_ONLY,
      })
    );
  });

  it('selects only ACTIVE affiliates, for all, for one and for Wise', async () => {
    prisma.affiliateWiseRecipient.findMany.mockResolvedValue([
      { affiliateProfileId: 'aff-1' },
    ] as never);
    const aggregator = new CommissionAggregatorService(db(), {} as never);

    await aggregator.getAllPayableAffiliates(50);
    await aggregator.getAggregatesByAffiliate('aff-1', 50);
    await aggregator.getAllPayableAffiliatesForProvider('WISE', 50);

    expect(prisma.commission.findMany).toHaveBeenCalledTimes(3);
    for (const call of prisma.commission.findMany.mock.calls) {
      expect(call[0]?.where).toEqual(
        expect.objectContaining({ affiliateProfile: ACTIVE_ONLY })
      );
    }
  });
});

describe('executing a batch built before the suspension', () => {
  const run = (transactions: ReturnType<typeof txn>[]) => {
    const provider = new MockPaymentProvider({ failureRate: 0 });
    const send = jest.spyOn(provider, 'sendBatchPayment');
    prisma.paymentBatch.findUnique.mockResolvedValue(batch(transactions));
    return { send, result: orchestrator().executeBatch('batch-1', provider) };
  };

  it('releases the held payment and pays the others', async () => {
    prisma.disbursementTransaction.aggregate.mockResolvedValue({
      _count: 1,
      _sum: { amount: 100 },
    } as never);

    const { send, result } = run([txn(1, 'SUSPENDED'), txn(2, 'ACTIVE')]);
    const outcome = await result;

    expect(prisma.disbursementTransaction.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['dtx-1'] }, status: 'PENDING' },
    });
    expect(send.mock.calls[0]?.[0].map((r) => r.commissionId)).toEqual([
      'comm-2',
    ]);
    expect(prisma.paymentBatch.update).toHaveBeenCalledWith({
      where: { id: 'batch-1' },
      data: { paymentCount: 1, totalAmount: 100 },
    });
    expect(outcome.errors).toEqual([
      `1 payment(s) not sent. ${AFFILIATE_ON_HOLD_REASON}`,
    ]);
  });

  it('cancels a batch with nothing left and never calls the provider', async () => {
    prisma.disbursementTransaction.aggregate.mockResolvedValue({
      _count: 0,
      _sum: { amount: null },
    } as never);

    const { send, result } = run([txn(1, 'INACTIVE')]);
    const outcome = await result;

    expect(send).not.toHaveBeenCalled();
    expect(outcome.success).toBe(false);
    expect(prisma.paymentBatch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CANCELLED' }),
      })
    );
  });
});

describe('a held payment that Wise has already drafted', () => {
  it('refuses the execution before anything changes', async () => {
    const provider = new MockPaymentProvider({ failureRate: 0 });
    const send = jest.spyOn(provider, 'sendBatchPayment');
    prisma.paymentBatch.findUnique.mockResolvedValue(
      batch([txn(1, 'SUSPENDED'), txn(2, 'ACTIVE')])
    );
    prisma.wiseTransfer.count.mockResolvedValue(1 as never);

    await expect(
      orchestrator().executeBatch('batch-1', provider)
    ).rejects.toThrow('Cannot execute batch');

    expect(send).not.toHaveBeenCalled();
    expect(prisma.paymentBatch.update).not.toHaveBeenCalled();
    expect(prisma.disbursementTransaction.deleteMany).not.toHaveBeenCalled();
  });
});

describe('the Wise batch endpoints', () => {
  const provider = {
    prepareBatch: jest.fn(),
    completeBatch: jest.fn(),
    fundBatchFromBalance: jest.fn(),
  };
  const controller = (): WiseBatchesController =>
    new WiseBatchesController(
      db(),
      provider as never,
      {} as never,
      {
        assertPayoutsNotPaused: jest.fn().mockResolvedValue(undefined),
      } as never
    );

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.wiseBatchGroup.findUnique.mockResolvedValue({
      id: 'group-1',
      wiseBatchGroupId: 'wise-1',
    } as never);
    prisma.wiseTransfer.findMany.mockResolvedValue([
      { disbursementTransactionId: 'dtx-1' },
    ] as never);
    prisma.disbursementTransaction.count.mockResolvedValue(1 as never);
  });

  it.each(['complete', 'fund'] as const)(
    '%s refuses a batch that would pay a held affiliate',
    async (step) => {
      await expect(controller()[step]('group-1')).rejects.toBeInstanceOf(
        ConflictException
      );
      expect(provider.completeBatch).not.toHaveBeenCalled();
      expect(provider.fundBatchFromBalance).not.toHaveBeenCalled();
    }
  );

  it('prepare refuses a batch whose every payment is held', async () => {
    prisma.paymentBatch.findUnique.mockResolvedValue({
      id: 'batch-1',
      provider: 'WISE',
    } as never);
    prisma.disbursementTransaction.findMany.mockResolvedValue([
      txn(1, 'SUSPENDED'),
    ] as never);
    prisma.disbursementTransaction.aggregate.mockResolvedValue({
      _count: 0,
      _sum: { amount: null },
    } as never);

    await expect(
      controller().prepare({
        paymentBatchId: 'batch-1',
        idempotencyKey: '00000000-0000-4000-8000-000000000001',
      })
    ).rejects.toBeInstanceOf(ConflictException);
    expect(provider.prepareBatch).not.toHaveBeenCalled();
  });
});
