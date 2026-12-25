/**
 * @jest-environment node
 */

/**
 * Admin release of a claim (the buyer used the wrong account), and the order in which unpaid codes
 * are offered to the record-payment form: registered ones first.
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerCode: {
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    resellerAuditLog: { create: jest.fn() },
    $transaction: jest.fn(),
  },
}));

import { prisma } from '@/lib/db/prisma';
import { listCodes, releaseClaim } from '@/lib/reseller/inventory-ops';

const mockDb = prisma as any;

const code = (over: Record<string, unknown> = {}) => ({
  id: 'code-1',
  resellerId: 'res-1',
  status: 'PENDING_PAYMENT',
  sequenceLabel: 'TON-001',
  claimedByUserId: 'buyer-1',
  ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  mockDb.resellerCode.findUnique.mockResolvedValue(code());
  mockDb.resellerCode.updateMany.mockResolvedValue({ count: 1 });
  mockDb.resellerCode.findMany.mockResolvedValue([]);
  mockDb.resellerCode.count.mockResolvedValue(0);
  mockDb.resellerAuditLog.create.mockResolvedValue({});
  mockDb.$transaction.mockImplementation(
    async (cb: (tx: typeof mockDb) => unknown) => cb(mockDb)
  );
});

const release = () => releaseClaim('code-1', 'wrong account', 'admin-1', null);

describe('releaseClaim', () => {
  it.each(['PENDING_PAYMENT', 'ACTIVE'])(
    'clears every claim column of a %s code and audits it',
    async (status) => {
      mockDb.resellerCode.findUnique.mockResolvedValue(code({ status }));
      await release();
      expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith({
        where: { id: 'code-1', claimedByUserId: 'buyer-1', status },
        data: {
          claimedByUserId: null,
          claimedAt: null,
          claimedCountry: null,
          claimBlockedNotifiedAt: null,
          claimClosedNotifiedAt: null,
        },
      });
      const audit = mockDb.resellerAuditLog.create.mock.calls[0][0].data;
      expect(audit).toMatchObject({
        action: 'CLAIM_RELEASED',
        resellerId: 'res-1',
        entityId: 'code-1',
      });
      expect(JSON.stringify(audit)).not.toContain('buyer-1');
    }
  );

  it.each([
    ['a missing code', null, 404],
    ['an unclaimed code', code({ claimedByUserId: null }), 409],
    ['a redeemed code', code({ status: 'REDEEMED' }), 409],
  ])('refuses %s', async (_l, found, status) => {
    mockDb.resellerCode.findUnique.mockResolvedValue(found);
    await expect(release()).rejects.toMatchObject({ status });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });
});

describe('listCodes', () => {
  it('offers registered unpaid codes first', async () => {
    await listCodes('res-1', { status: 'PENDING_PAYMENT' }, 1, 50);
    expect(mockDb.resellerCode.findMany.mock.calls[0][0].orderBy).toEqual([
      { claimedAt: { sort: 'asc', nulls: 'last' } },
      { createdAt: 'desc' },
      { sequenceLabel: 'asc' },
    ]);
  });

  it('keeps the usual order for other lists', async () => {
    await listCodes('res-1', {}, 1, 50);
    expect(mockDb.resellerCode.findMany.mock.calls[0][0].orderBy).toEqual([
      { createdAt: 'desc' },
      { sequenceLabel: 'asc' },
    ]);
  });
});
