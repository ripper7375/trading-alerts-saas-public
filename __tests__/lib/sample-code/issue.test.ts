/**
 * @jest-environment node
 */

/**
 * Issuing a free-sample batch (M1): holder rules, caps, expiry, code collision retry and an audit
 * row that never carries a code. The same rules against a real Postgres are in
 * constraints.db.test.ts.
 */

const mockTransaction = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: { $transaction: (...a: unknown[]) => mockTransaction(...a) },
}));

import { issueSampleBatch } from '@/lib/sample-code/issue';
import { SAMPLE_CODE_PATTERN } from '@/lib/sample-code/code-generator';

const DAY = 86_400_000;
const NOW = new Date('2026-12-22T12:00:00.000Z');
const CODE_IN_TEXT = /FREE-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}/;

interface Options {
  profile?: Record<string, unknown> | null;
  contract?: Record<string, unknown> | null;
  outstanding?: number;
  rows?: Array<{ key: string; value: string }>;
}

function makeTx(options: Options = {}) {
  const calls: string[] = [];
  const profile =
    options.profile === undefined
      ? {
          id: 'res-1',
          status: 'ACTIVE',
          partnerHandle: 'TON',
          userId: 'user-ton',
        }
      : options.profile;
  const contract =
    options.contract === undefined ? { id: 'con-1' } : options.contract;

  const tx = {
    $queryRaw: jest.fn(async () => {
      calls.push('lock');
      return [];
    }),
    resellerProfile: {
      findUnique: jest.fn(async () => profile),
    },
    resellerContract: {
      findFirst: jest.fn(async () => contract),
    },
    systemConfig: {
      findMany: jest.fn(async () => options.rows ?? []),
    },
    sampleCode: {
      count: jest.fn(async () => {
        calls.push('count');
        return options.outstanding ?? 0;
      }),
      createMany: jest.fn(
        async (_args: { data: Record<string, unknown>[] }) => ({
          count: _args.data.length,
        })
      ),
    },
    sampleCodeBatch: {
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'batch-1',
        createdAt: NOW,
        ...data,
      })),
    },
    resellerAuditLog: { create: jest.fn(async () => ({})) },
  };
  return { tx, calls };
}

type Tx = ReturnType<typeof makeTx>['tx'];

function use(tx: Tx): void {
  mockTransaction.mockImplementation(async (fn: (t: Tx) => unknown) => fn(tx));
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(NOW);
});

afterEach(() => {
  jest.useRealTimers();
});

const reseller = {
  holderType: 'RESELLER' as const,
  resellerId: 'res-1',
  count: 3,
};
const admin = { holderType: 'ADMIN' as const, count: 2 };

describe('admin-held codes', () => {
  it('issues DAVIN codes held by the issuing admin, without any reseller check', async () => {
    const { tx } = makeTx();
    use(tx);

    const batch = await issueSampleBatch(admin, 'admin-1', '203.0.113.9');

    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.resellerProfile.findUnique).not.toHaveBeenCalled();
    expect(tx.sampleCode.count).not.toHaveBeenCalled();
    const rows = tx.sampleCode.createMany.mock.calls[0]![0].data;
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row['code']).toMatch(/^FREE-DAVIN-/);
      expect(row['code']).toMatch(SAMPLE_CODE_PATTERN);
      expect(row['holderType']).toBe('ADMIN');
      expect(row['holderUserId']).toBe('admin-1');
      expect(row['holderResellerId']).toBeNull();
      expect(row['trialDays']).toBe(7);
      expect(row['status']).toBe('ACTIVE');
      expect(row['expiresAt']).toEqual(new Date(NOW.getTime() + 60 * DAY));
    }
    expect(rows[0]!['sequenceLabel']).toBe(`${batch.batchNumber}-001`);
    expect(rows[1]!['sequenceLabel']).toBe(`${batch.batchNumber}-002`);
    expect(batch.codeCount).toBe(2);
    expect(batch.counts).toEqual({
      available: 2,
      redeemed: 0,
      expired: 0,
      revoked: 0,
    });
  });

  it('uses the ttlDays of the request over the configured one', async () => {
    const { tx } = makeTx();
    use(tx);
    await issueSampleBatch({ ...admin, ttlDays: 10 }, 'admin-1', null);
    const rows = tx.sampleCode.createMany.mock.calls[0]![0].data;
    expect(rows[0]!['expiresAt']).toEqual(new Date(NOW.getTime() + 10 * DAY));
  });

  it('copies the configured trial length into the batch and the codes', async () => {
    const { tx } = makeTx({
      rows: [{ key: 'sample_code_trial_days', value: '14' }],
    });
    use(tx);
    const batch = await issueSampleBatch(admin, 'admin-1', null);
    expect(batch.trialDays).toBe(14);
    const rows = tx.sampleCode.createMany.mock.calls[0]![0].data;
    expect(rows.every((r) => r['trialDays'] === 14)).toBe(true);
  });
});

describe('reseller-held codes', () => {
  it('locks the reseller profile before counting and issues <HANDLE> codes', async () => {
    const { tx, calls } = makeTx();
    use(tx);

    await issueSampleBatch(reseller, 'admin-1', null);

    expect(calls).toEqual(['lock', 'count']);
    const rows = tx.sampleCode.createMany.mock.calls[0]![0].data;
    for (const row of rows) {
      expect(row['code']).toMatch(/^FREE-TON-/);
      expect(row['holderUserId']).toBe('user-ton');
      expect(row['holderResellerId']).toBe('res-1');
    }
  });

  it('asks for an ACTIVE contract that has not ended', async () => {
    const { tx } = makeTx();
    use(tx);
    await issueSampleBatch(reseller, 'admin-1', null);
    expect(tx.resellerContract.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { resellerId: 'res-1', status: 'ACTIVE', endDate: { gt: NOW } },
      })
    );
  });

  it.each([
    ['unknown reseller', { profile: null }, 404, 'NOT_FOUND'],
    [
      'suspended reseller',
      {
        profile: {
          id: 'res-1',
          status: 'SUSPENDED',
          partnerHandle: 'TON',
          userId: 'u',
        },
      },
      409,
      'RESELLER_NOT_ACTIVE',
    ],
    ['no running contract', { contract: null }, 409, 'CONTRACT_NOT_ACTIVE'],
  ])('refuses: %s', async (_label, options, status, code) => {
    const { tx } = makeTx(options as Options);
    use(tx);
    await expect(
      issueSampleBatch(reseller, 'admin-1', null)
    ).rejects.toMatchObject({ status, code });
    expect(tx.sampleCodeBatch.create).not.toHaveBeenCalled();
    expect(tx.resellerAuditLog.create).not.toHaveBeenCalled();
  });

  it('counts only unused, unexpired codes against the cap', async () => {
    const { tx } = makeTx();
    use(tx);
    await issueSampleBatch(reseller, 'admin-1', null);
    expect(tx.sampleCode.count).toHaveBeenCalledWith({
      where: {
        holderResellerId: 'res-1',
        status: 'ACTIVE',
        expiresAt: { gt: NOW },
      },
    });
  });

  it('allows exactly reaching the cap', async () => {
    const { tx } = makeTx({ outstanding: 47 });
    use(tx);
    await expect(
      issueSampleBatch(reseller, 'admin-1', null)
    ).resolves.toBeDefined();
  });

  it('refuses going over the cap by one', async () => {
    const { tx } = makeTx({ outstanding: 48 });
    use(tx);
    await expect(
      issueSampleBatch(reseller, 'admin-1', null)
    ).rejects.toMatchObject({
      status: 409,
      code: 'OUTSTANDING_CAP_EXCEEDED',
      extra: { outstanding: 48, requested: 3, limit: 50 },
    });
    expect(tx.sampleCodeBatch.create).not.toHaveBeenCalled();
  });
});

describe('batch size', () => {
  it('refuses more than sample_code_max_batch_size', async () => {
    const { tx } = makeTx({
      rows: [{ key: 'sample_code_max_batch_size', value: '5' }],
    });
    use(tx);
    await expect(
      issueSampleBatch({ ...admin, count: 6 }, 'admin-1', null)
    ).rejects.toMatchObject({
      status: 409,
      code: 'BATCH_TOO_LARGE',
      extra: { requested: 6, limit: 5 },
    });
    expect(tx.sampleCodeBatch.create).not.toHaveBeenCalled();
  });
});

describe('collisions', () => {
  it('draws new codes and retries when a unique value collides', async () => {
    const { tx } = makeTx();
    use(tx);
    tx.sampleCode.createMany.mockRejectedValueOnce(
      Object.assign(new Error('unique'), { code: 'P2002' })
    );

    await issueSampleBatch(admin, 'admin-1', null);

    expect(mockTransaction).toHaveBeenCalledTimes(2);
    const [first, second] = tx.sampleCode.createMany.mock.calls.map((c) =>
      c[0].data.map((r) => r['code'])
    );
    expect(second).not.toEqual(first);
  });

  it('gives up after three collisions', async () => {
    const { tx } = makeTx();
    use(tx);
    const collision = Object.assign(new Error('unique'), { code: 'P2002' });
    tx.sampleCode.createMany.mockRejectedValue(collision);
    await expect(issueSampleBatch(admin, 'admin-1', null)).rejects.toBe(
      collision
    );
    expect(mockTransaction).toHaveBeenCalledTimes(3);
  });

  it('does not retry another failure', async () => {
    const { tx } = makeTx();
    use(tx);
    tx.sampleCode.createMany.mockRejectedValue(new Error('down'));
    await expect(issueSampleBatch(admin, 'admin-1', null)).rejects.toThrow(
      'down'
    );
    expect(mockTransaction).toHaveBeenCalledTimes(1);
  });
});

describe('audit', () => {
  it('writes SAMPLE_BATCH_ISSUED with labels only: no code and no free text', async () => {
    const { tx } = makeTx();
    use(tx);

    await issueSampleBatch(
      {
        ...reseller,
        campaign: 'FREE-TON-ABCDEFGHJK',
        note: 'FREE-TON-ABCDEFGHJK',
      },
      'admin-1',
      '203.0.113.9'
    );

    expect(tx.resellerAuditLog.create).toHaveBeenCalledTimes(1);
    const { data } = (
      tx.resellerAuditLog.create.mock.calls[0] as unknown as [
        { data: Record<string, unknown> },
      ]
    )[0];
    expect(data).toMatchObject({
      resellerId: 'res-1',
      actorId: 'admin-1',
      actorRole: 'ADMIN',
      action: 'SAMPLE_BATCH_ISSUED',
      entityType: 'SampleCodeBatch',
      entityId: 'batch-1',
      ipAddress: '203.0.113.9',
    });
    expect(JSON.stringify(data)).not.toMatch(CODE_IN_TEXT);
  });

  it('uses a null resellerId for admin-held batches', async () => {
    const { tx } = makeTx();
    use(tx);
    await issueSampleBatch(admin, 'admin-1', null);
    expect(tx.resellerAuditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ resellerId: null }),
      })
    );
  });
});
