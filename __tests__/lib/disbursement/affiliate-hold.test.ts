/**
 * A partner whose affiliate profile is not ACTIVE is held: nothing is approved, selected or paid,
 * and nothing is cancelled, so reactivating releases it.
 */

import { AFFILIATE_ON_HOLD_REASON } from '@/lib/disbursement/affiliate-hold';
import { DisbursementProcessor } from '@/lib/disbursement/cron/disbursement-processor';
import { MockPaymentProvider } from '@/lib/disbursement/providers/mock-provider';
import { CommissionAggregator } from '@/lib/disbursement/services/commission-aggregator';
import { PaymentOrchestrator } from '@/lib/disbursement/services/payment-orchestrator';

const ACTIVE_ONLY = { status: 'ACTIVE' };

const mockPrisma = {
  paymentBatch: { findUnique: jest.fn(), update: jest.fn() },
  disbursementTransaction: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    deleteMany: jest.fn(),
    aggregate: jest.fn(),
  },
  disbursementAuditLog: { create: jest.fn() },
  commission: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  affiliateProfile: { update: jest.fn() },
  $transaction: jest.fn(),
};

const txn = (n: number, affiliateStatus: string) => ({
  id: `dtx-${n}`,
  transactionId: `TXN-${n}`,
  commissionId: `comm-${n}`,
  status: 'PENDING',
  amount: 100,
  currency: 'USD',
  payeeRiseId: null,
  affiliateRiseAccount: null,
  commission: {
    id: `comm-${n}`,
    affiliateProfileId: `aff-${n}`,
    affiliateProfile: { status: affiliateStatus },
  },
});

const batch = (transactions: ReturnType<typeof txn>[]) => ({
  id: 'batch-1',
  batchNumber: 'BATCH-1',
  status: 'PENDING',
  transactions,
  auditLogs: [],
});

const batchUpdates = () =>
  mockPrisma.paymentBatch.update.mock.calls.map(
    (call) => (call[0] as { data: Record<string, unknown> }).data
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.$transaction.mockImplementation(
    (work: (tx: typeof mockPrisma) => unknown) => work(mockPrisma)
  );
  mockPrisma.commission.findMany.mockResolvedValue([]);
  mockPrisma.commission.updateMany.mockResolvedValue({ count: 0 });
});

describe('approval and selection', () => {
  it('approves only commissions of ACTIVE affiliates', async () => {
    const processor = new DisbursementProcessor(mockPrisma as never);

    await processor.approveMaturedCommissions(14);

    expect(mockPrisma.commission.updateMany.mock.calls[0][0].where).toEqual(
      expect.objectContaining({
        status: 'PENDING',
        affiliateProfile: ACTIVE_ONLY,
      })
    );
  });

  it('selects only ACTIVE affiliates, for all and for one', async () => {
    const aggregator = new CommissionAggregator(mockPrisma as never);

    await aggregator.getAllPayableAffiliates(50);
    await aggregator.getAggregatesByAffiliate('aff-1', 50);

    for (const call of mockPrisma.commission.findMany.mock.calls) {
      expect(call[0].where).toEqual(
        expect.objectContaining({ affiliateProfile: ACTIVE_ONLY })
      );
    }
  });
});

describe('executing a batch built before the suspension', () => {
  const run = (transactions: ReturnType<typeof txn>[]) => {
    const provider = new MockPaymentProvider({ delay: 0, failureRate: 0 });
    const send = jest.spyOn(provider, 'sendBatchPayment');
    mockPrisma.paymentBatch.findUnique.mockResolvedValue(batch(transactions));
    const orchestrator = new PaymentOrchestrator(mockPrisma as never, provider);
    return { send, result: orchestrator.executeBatch('batch-1') };
  };

  it('releases the held payment and pays the others', async () => {
    mockPrisma.disbursementTransaction.aggregate.mockResolvedValue({
      _count: 1,
      _sum: { amount: 100 },
    });

    const { send, result } = run([txn(1, 'SUSPENDED'), txn(2, 'ACTIVE')]);
    const outcome = await result;

    expect(mockPrisma.disbursementTransaction.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['dtx-1'] }, status: 'PENDING' },
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0].map((r) => r.commissionId)).toEqual([
      'comm-2',
    ]);
    expect(batchUpdates()).toContainEqual({
      paymentCount: 1,
      totalAmount: 100,
    });
    expect(mockPrisma.disbursementAuditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        batchId: 'batch-1',
        action: 'transaction.released_hold',
      }),
    });
    expect(outcome.errors).toEqual([
      `1 payment(s) not sent. ${AFFILIATE_ON_HOLD_REASON}`,
    ]);
  });

  it('cancels a batch with nothing left and never calls the provider', async () => {
    mockPrisma.disbursementTransaction.aggregate.mockResolvedValue({
      _count: 0,
      _sum: { amount: null },
    });

    const { send, result } = run([txn(1, 'INACTIVE')]);
    const outcome = await result;

    expect(send).not.toHaveBeenCalled();
    expect(outcome.success).toBe(false);
    expect(batchUpdates()).toContainEqual(
      expect.objectContaining({ status: 'CANCELLED' })
    );
  });
});
