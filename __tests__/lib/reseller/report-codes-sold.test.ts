/**
 * @jest-environment node
 */

/**
 * `reportCodesSold` (pre-merge polish): stamps `ResellerCode.soldReportedAt` on unpaid stock, the
 * anchor of the remittance SLA. The database is mocked here; the real `reseller_code_guard`
 * compatibility runs in `report-sold.pg.spec.ts` (gated).
 */

jest.mock('server-only', () => ({}));

const mockDb: Record<string, Record<string, jest.Mock>> = {
  resellerProfile: { findUnique: jest.fn() },
  resellerCode: { findMany: jest.fn(), updateMany: jest.fn() },
  resellerAuditLog: { create: jest.fn() },
};
const mockTransaction = jest.fn((fn: (tx: unknown) => unknown) => fn(mockDb));
jest.mock('@/lib/db/prisma', () => ({
  prisma: new Proxy(
    {},
    {
      get: (_t, key: string) =>
        key === '$transaction' ? mockTransaction : mockDb[key],
    }
  ),
}));

import { AdminApiError } from '@/lib/reseller/admin-api';
import { reportCodesSold } from '@/lib/reseller/inventory-ops';

const DAY = 86_400_000;
const NOW = new Date('2026-12-17T09:00:00.000Z');
const START = new Date('2026-12-01T00:00:00.000Z');

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  sequenceLabel: `TON-${id.slice(-3)}`,
  status: 'PENDING_PAYMENT',
  soldReportedAt: null,
  contract: { startDate: START },
  ...over,
});

const call = (over: Record<string, unknown> = {}) =>
  reportCodesSold({
    resellerId: 'res-1',
    codeIds: ['c-001', 'c-002'],
    actorId: 'user-1',
    actorRole: 'RESELLER',
    ipAddress: '1.2.3.4',
    now: NOW,
    ...over,
  } as Parameters<typeof reportCodesSold>[0]);

const refusal = async (promise: Promise<unknown>) => {
  const error = (await promise.catch((e: unknown) => e)) as AdminApiError;
  expect(error).toBeInstanceOf(AdminApiError);
  return { status: error.status, code: error.code };
};

beforeEach(() => {
  jest.resetAllMocks();
  mockTransaction.mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(mockDb)
  );
  mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
    id: 'res-1',
    status: 'ACTIVE',
  });
  mockDb['resellerCode']!['findMany']!.mockResolvedValue([
    row('c-001'),
    row('c-002'),
  ]);
  mockDb['resellerCode']!['updateMany']!.mockResolvedValue({ count: 2 });
  mockDb['resellerAuditLog']!['create']!.mockResolvedValue({});
});

describe('reportCodesSold: the happy path', () => {
  it('stamps now by default, only on still-unreported PENDING_PAYMENT codes of this reseller', async () => {
    const result = await call();

    expect(result).toEqual({
      reported: 2,
      soldReportedAt: NOW.toISOString(),
      sequenceLabels: ['TON-001', 'TON-002'],
    });
    expect(mockDb['resellerCode']!['updateMany']).toHaveBeenCalledWith({
      where: {
        id: { in: ['c-001', 'c-002'] },
        resellerId: 'res-1',
        status: 'PENDING_PAYMENT',
        soldReportedAt: null,
      },
      data: { soldReportedAt: NOW },
    });
    // ownership is part of the lookup, not a post-filter
    expect(mockDb['resellerCode']!['findMany']).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['c-001', 'c-002'] }, resellerId: 'res-1' },
      })
    );
  });

  it('uses the collection date it was given and narrows to a contract when asked', async () => {
    const soldAt = new Date(NOW.getTime() - 2 * DAY);
    await call({ soldAt, contractId: 'con-9' });

    expect(mockDb['resellerCode']!['updateMany']).toHaveBeenCalledWith(
      expect.objectContaining({ data: { soldReportedAt: soldAt } })
    );
    expect(mockDb['resellerCode']!['findMany']).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: { in: ['c-001', 'c-002'] },
          resellerId: 'res-1',
          contractId: 'con-9',
        },
      })
    );
  });

  it('tolerates a collection time up to 5 minutes ahead (clock skew)', async () => {
    await expect(
      call({ soldAt: new Date(NOW.getTime() + 4 * 60_000) })
    ).resolves.toMatchObject({ reported: 2 });
  });

  it('audits CODES_REPORTED_SOLD with the actor role and sequence labels, never a plaintext code', async () => {
    mockDb['resellerCode']!['findMany']!.mockResolvedValue([
      row('c-001', { code: 'DAVIN-TON-SECRETSECRET' }),
      row('c-002'),
    ]);
    await call({ actorRole: 'RESELLER' });
    await call({ actorRole: 'ADMIN', actorId: 'admin-1' });

    const [first, second] = mockDb['resellerAuditLog']!['create']!.mock
      .calls as Array<[{ data: Record<string, unknown> }]>;
    expect(first![0].data).toMatchObject({
      resellerId: 'res-1',
      actorId: 'user-1',
      actorRole: 'RESELLER',
      action: 'CODES_REPORTED_SOLD',
      entityType: 'ResellerProfile',
      entityId: 'res-1',
      ipAddress: '1.2.3.4',
      metadata: {
        count: 2,
        sequenceLabels: ['TON-001', 'TON-002'],
        soldAt: NOW.toISOString(),
      },
    });
    expect(second![0].data).toMatchObject({
      actorId: 'admin-1',
      actorRole: 'ADMIN',
    });
    expect(JSON.stringify(first![0].data)).not.toContain('DAVIN-');
  });
});

describe('reportCodesSold: refusals', () => {
  it('404s a code of another reseller (or none) exactly like a missing one, and writes nothing', async () => {
    mockDb['resellerCode']!['findMany']!.mockResolvedValue([row('c-001')]);

    expect(await refusal(call())).toEqual({ status: 404, code: 'NOT_FOUND' });
    expect(mockDb['resellerCode']!['updateMany']).not.toHaveBeenCalled();
    expect(mockDb['resellerAuditLog']!['create']).not.toHaveBeenCalled();
  });

  it('404s an unknown reseller', async () => {
    mockDb['resellerProfile']!['findUnique']!.mockResolvedValue(null);
    expect(await refusal(call())).toEqual({ status: 404, code: 'NOT_FOUND' });
  });

  it('409s a code that is not PENDING_PAYMENT (active, redeemed, revoked, expired)', async () => {
    for (const status of ['ACTIVE', 'REDEEMED', 'REVOKED', 'EXPIRED']) {
      mockDb['resellerCode']!['findMany']!.mockResolvedValue([
        row('c-001'),
        row('c-002', { status }),
      ]);
      expect(await refusal(call())).toEqual({
        status: 409,
        code: 'INVALID_STATE',
      });
    }
    expect(mockDb['resellerCode']!['updateMany']).not.toHaveBeenCalled();
  });

  it('409s a code whose sale was already reported (a duplicate report never moves the SLA clock)', async () => {
    mockDb['resellerCode']!['findMany']!.mockResolvedValue([
      row('c-001'),
      row('c-002', { soldReportedAt: new Date(NOW.getTime() - DAY) }),
    ]);
    expect(await refusal(call())).toEqual({
      status: 409,
      code: 'ALREADY_REPORTED',
    });
    expect(mockDb['resellerCode']!['updateMany']).not.toHaveBeenCalled();
  });

  it('rolls back (409) when a concurrent change leaves fewer rows updated than requested', async () => {
    mockDb['resellerCode']!['updateMany']!.mockResolvedValue({ count: 1 });
    expect(await refusal(call())).toEqual({
      status: 409,
      code: 'INVALID_STATE',
    });
    expect(mockDb['resellerAuditLog']!['create']).not.toHaveBeenCalled();
  });

  it('refuses a suspended or pending reseller acting for themself, but lets an admin act', async () => {
    mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
      id: 'res-1',
      status: 'SUSPENDED',
    });
    expect(await refusal(call({ actorRole: 'RESELLER' }))).toEqual({
      status: 409,
      code: 'RESELLER_NOT_ACTIVE',
    });
    await expect(call({ actorRole: 'ADMIN' })).resolves.toMatchObject({
      reported: 2,
    });
  });

  it.each([
    ['in the future', new Date(NOW.getTime() + 10 * 60_000)],
    ['older than 90 days', new Date(NOW.getTime() - 91 * DAY)],
    ['before the contract started', new Date('2026-11-30T23:00:00.000Z')],
    ['not a date', new Date('nope')],
  ])('400s a collection date %s', async (_label, soldAt) => {
    // the contract starts 2026-12-01 (16 days before NOW), so the third case is inside 90 days
    expect(await refusal(call({ soldAt }))).toEqual({
      status: 400,
      code: 'INVALID_SOLD_AT',
    });
    expect(mockDb['resellerCode']!['updateMany']).not.toHaveBeenCalled();
  });

  it.each([
    ['no codes', []],
    ['a code listed twice', ['c-001', 'c-001']],
    [
      'more than 50 codes',
      Array.from({ length: 51 }, (_, i) => `c-${String(i).padStart(3, '0')}`),
    ],
  ])('400s %s before touching the database', async (_label, codeIds) => {
    expect(await refusal(call({ codeIds }))).toEqual({
      status: 400,
      code: 'INVALID_INPUT',
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('accepts exactly 50 distinct codes', async () => {
    const ids = Array.from(
      { length: 50 },
      (_, i) => `c-${String(i).padStart(3, '0')}`
    );
    mockDb['resellerCode']!['findMany']!.mockResolvedValue(
      ids.map((id) => row(id))
    );
    mockDb['resellerCode']!['updateMany']!.mockResolvedValue({ count: 50 });
    await expect(call({ codeIds: ids })).resolves.toMatchObject({
      reported: 50,
    });
  });
});
