/**
 * @jest-environment node
 */

/**
 * Free sample admin operations (M1): revoke rules, marking handed out, the audited CSV export
 * (formula injection), search filters and what the DTOs never carry.
 */

const mockPrisma = {
  $transaction: jest.fn(),
  sampleCode: {
    findMany: jest.fn(),
    count: jest.fn(),
    groupBy: jest.fn(),
  },
  sampleCodeBatch: { findMany: jest.fn(), count: jest.fn() },
  resellerProfile: { findMany: jest.fn() },
  user: { findMany: jest.fn() },
  systemConfig: { findMany: jest.fn() },
};
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  // a getter: jest.mock is hoisted above the declaration of mockPrisma
  get prisma() {
    return mockPrisma;
  },
}));
// the shared admin helpers import the session, which builds the auth adapter on load
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: jest.fn(),
}));

import {
  exportBatchCsv,
  listBatches,
  markHandedOut,
  revokeSampleCode,
  revokeUnusedInBatch,
  searchCodes,
} from '@/lib/sample-code/admin-ops';
import {
  deriveStatus,
  serializeSampleCode,
} from '@/lib/sample-code/serializers';

const NOW = new Date('2026-12-22T12:00:00.000Z');
const LATER = new Date('2027-01-22T12:00:00.000Z');
const EARLIER = new Date('2026-12-01T12:00:00.000Z');
const CODE = 'FREE-TON-ABCDEFGHJK';
const CODE_IN_TEXT = /FREE-[A-Z0-9]{2,12}-[2-9A-HJKMNP-Z]{10}/;

const row = (over: Record<string, unknown> = {}) => ({
  id: 'code-1',
  code: CODE,
  sequenceLabel: 'FS-20261222-7Q4K-001',
  batchId: 'batch-1',
  holderType: 'ADMIN',
  holderUserId: 'admin-1',
  holderResellerId: null,
  status: 'ACTIVE',
  trialDays: 7,
  expiresAt: LATER,
  handedOutAt: null,
  handedOutNote: null,
  redeemedByUserId: null,
  redeemedAt: null,
  redeemerCountry: null,
  redeemerIpHash: null,
  redeemerDeviceHash: null,
  revokedAt: null,
  revokedBy: null,
  revokeReason: null,
  createdAt: EARLIER,
  updatedAt: EARLIER,
  ...over,
});

function makeTx() {
  return {
    sampleCode: {
      findUnique: jest.fn(async () => row() as Record<string, unknown> | null),
      findMany: jest.fn(async () => [row()]),
      updateMany: jest.fn(async () => ({ count: 1 })),
      update: jest.fn(async ({ data }: { data: Record<string, unknown> }) =>
        row(data)
      ),
    },
    sampleCodeBatch: {
      findUnique: jest.fn(
        async () =>
          ({
            id: 'batch-1',
            batchNumber: 'FS-20261222-7Q4K',
            holderResellerId: null,
            campaign: '=HYPERLINK("http://x")',
          }) as Record<string, unknown> | null
      ),
    },
    resellerAuditLog: { create: jest.fn(async () => ({})) },
  };
}

type Tx = ReturnType<typeof makeTx>;
let tx: Tx;

const audit = () =>
  (
    tx.resellerAuditLog.create.mock.calls as unknown as [
      { data: Record<string, unknown> },
    ][]
  ).map((c) => c[0].data);

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(NOW);
  tx = makeTx();
  mockPrisma.$transaction.mockImplementation(async (fn: (t: Tx) => unknown) =>
    fn(tx)
  );
});

afterEach(() => {
  jest.useRealTimers();
});

describe('derived status', () => {
  it('reads an ACTIVE code past its expiry as EXPIRED, without touching others', () => {
    expect(deriveStatus({ status: 'ACTIVE', expiresAt: LATER }, NOW)).toBe(
      'ACTIVE'
    );
    expect(deriveStatus({ status: 'ACTIVE', expiresAt: NOW }, NOW)).toBe(
      'EXPIRED'
    );
    expect(deriveStatus({ status: 'REDEEMED', expiresAt: EARLIER }, NOW)).toBe(
      'REDEEMED'
    );
  });

  it('never puts the redeemer id or a hash in a DTO', () => {
    const dto = serializeSampleCode(
      row({
        status: 'REDEEMED',
        redeemedByUserId: 'user-9',
        redeemedAt: EARLIER,
        redeemerIpHash: 'iphash-secret',
        redeemerDeviceHash: 'devicehash-secret',
      }) as never,
      NOW
    );
    expect(JSON.stringify(dto)).not.toMatch(/user-9|hash-secret/);
  });
});

describe('revoke one code', () => {
  it('flips only an unused, unexpired code and records who and why', async () => {
    await revokeSampleCode('code-1', 'leaked in a group chat', 'admin-1', null);

    expect(tx.sampleCode.updateMany).toHaveBeenCalledWith({
      where: { id: 'code-1', status: 'ACTIVE', expiresAt: { gt: NOW } },
      data: {
        status: 'REVOKED',
        revokedAt: NOW,
        revokedBy: 'admin-1',
        revokeReason: 'leaked in a group chat',
      },
    });
    expect(audit()[0]).toMatchObject({
      action: 'SAMPLE_CODE_REVOKED',
      entityType: 'SampleCode',
      entityId: 'code-1',
    });
  });

  it('keeps a code out of the audit row even when the reason quotes it', async () => {
    await revokeSampleCode(
      'code-1',
      `shared ${CODE} publicly`,
      'admin-1',
      null
    );
    expect(JSON.stringify(audit())).not.toMatch(CODE_IN_TEXT);
  });

  it('answers 404 for an unknown code', async () => {
    tx.sampleCode.findUnique.mockResolvedValue(null);
    await expect(
      revokeSampleCode('nope', 'leaked in a group chat', 'admin-1', null)
    ).rejects.toMatchObject({ status: 404 });
    expect(tx.sampleCode.updateMany).not.toHaveBeenCalled();
  });

  it('answers 409 and writes no audit row for a used, revoked or expired code', async () => {
    tx.sampleCode.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      revokeSampleCode('code-1', 'leaked in a group chat', 'admin-1', null)
    ).rejects.toMatchObject({ status: 409, code: 'CODE_NOT_REVOCABLE' });
    expect(tx.resellerAuditLog.create).not.toHaveBeenCalled();
  });
});

describe('revoke the unused rest of a batch', () => {
  it('revokes unused, unexpired codes only and audits the count', async () => {
    tx.sampleCode.updateMany.mockResolvedValue({ count: 4 });
    await expect(
      revokeUnusedInBatch('batch-1', 'campaign cancelled', 'admin-1', null)
    ).resolves.toEqual({ revoked: 4 });
    expect(tx.sampleCode.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          batchId: 'batch-1',
          status: 'ACTIVE',
          expiresAt: { gt: NOW },
        },
      })
    );
    expect(audit()[0]).toMatchObject({
      action: 'SAMPLE_CODE_REVOKED',
      entityType: 'SampleCodeBatch',
      entityId: 'batch-1',
      metadata: expect.objectContaining({ count: 4 }),
    });
  });

  it('writes no audit row when nothing was left to revoke', async () => {
    tx.sampleCode.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      revokeUnusedInBatch('batch-1', 'campaign cancelled', 'admin-1', null)
    ).resolves.toEqual({ revoked: 0 });
    expect(tx.resellerAuditLog.create).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown batch', async () => {
    tx.sampleCodeBatch.findUnique.mockResolvedValue(null);
    await expect(
      revokeUnusedInBatch('nope', 'campaign cancelled', 'admin-1', null)
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('mark handed out', () => {
  it("marks the admin's own code with the note and audits without it", async () => {
    await markHandedOut('code-1', 'gave at meetup', 'admin-1', null);
    expect(tx.sampleCode.update).toHaveBeenCalledWith({
      where: { id: 'code-1' },
      data: { handedOutAt: NOW, handedOutNote: 'gave at meetup' },
    });
    expect(audit()[0]).toMatchObject({ action: 'SAMPLE_CODE_HANDED_OUT' });
    expect(JSON.stringify(audit())).not.toContain('meetup');
    expect(JSON.stringify(audit())).not.toMatch(CODE_IN_TEXT);
  });

  it('keeps the first hand-out time when the note is edited', async () => {
    tx.sampleCode.findUnique.mockResolvedValue(row({ handedOutAt: EARLIER }));
    await markHandedOut('code-1', 'second note', 'admin-1', null);
    expect(tx.sampleCode.update).toHaveBeenCalledWith({
      where: { id: 'code-1' },
      data: { handedOutAt: EARLIER, handedOutNote: 'second note' },
    });
  });

  it.each([
    ["another admin's code", row({ holderUserId: 'admin-2' })],
    [
      "a reseller's code",
      row({ holderType: 'RESELLER', holderUserId: 'admin-1' }),
    ],
  ])('answers 404 for %s', async (_label, found) => {
    tx.sampleCode.findUnique.mockResolvedValue(found);
    await expect(
      markHandedOut('code-1', undefined, 'admin-1', null)
    ).rejects.toMatchObject({ status: 404 });
    expect(tx.sampleCode.update).not.toHaveBeenCalled();
  });

  it('refuses a revoked code', async () => {
    tx.sampleCode.findUnique.mockResolvedValue(row({ status: 'REVOKED' }));
    await expect(
      markHandedOut('code-1', undefined, 'admin-1', null)
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe('CSV export', () => {
  it('escapes spreadsheet formulas and records the export without any code', async () => {
    tx.sampleCode.findMany.mockResolvedValue([
      row({ handedOutNote: '=1+1', handedOutAt: EARLIER }),
      row({ id: 'code-2', handedOutNote: '@SUM(A1)', expiresAt: EARLIER }),
    ]);

    const { csv, filename } = await exportBatchCsv(
      'batch-1',
      'admin-1',
      '203.0.113.9'
    );

    expect(filename).toBe('FS-20261222-7Q4K.csv');
    const lines = csv.trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(
      'batch_number,label,code,status,trial_days,expires_at,handed_out_at,handed_out_note,redeemed_at,campaign'
    );
    expect(lines[1]).toContain(CODE);
    expect(lines[1]).toContain(",'=1+1,");
    expect(lines[1]).toContain('"\'=HYPERLINK(""http://x"")"');
    expect(lines[2]).toContain("'@SUM(A1)");
    expect(lines[2]).toContain(',EXPIRED,');

    expect(audit()[0]).toMatchObject({
      action: 'SAMPLE_CODES_EXPORTED',
      entityType: 'SampleCodeBatch',
      entityId: 'batch-1',
      metadata: { batchNumber: 'FS-20261222-7Q4K', count: 2 },
    });
    expect(JSON.stringify(audit())).not.toMatch(CODE_IN_TEXT);
  });

  it('answers 404 for an unknown batch and audits nothing', async () => {
    tx.sampleCodeBatch.findUnique.mockResolvedValue(null);
    await expect(exportBatchCsv('nope', 'admin-1', null)).rejects.toMatchObject(
      { status: 404 }
    );
    expect(tx.resellerAuditLog.create).not.toHaveBeenCalled();
  });
});

describe('search', () => {
  beforeEach(() => {
    mockPrisma.sampleCode.findMany.mockResolvedValue([row()]);
    mockPrisma.sampleCode.count.mockResolvedValue(1);
  });

  const whereOf = () =>
    mockPrisma.sampleCode.findMany.mock.calls[0]![0].where as unknown;

  it('limits "mine" to the signed-in admin\'s own stock', async () => {
    await searchCodes({ mine: '1' }, 'admin-1', { page: 1, pageSize: 25 });
    expect(whereOf()).toEqual({ holderType: 'ADMIN', holderUserId: 'admin-1' });
  });

  it('turns ACTIVE into unexpired and EXPIRED into ACTIVE-but-past', async () => {
    await searchCodes({ status: 'ACTIVE' }, 'admin-1', {
      page: 1,
      pageSize: 25,
    });
    expect(whereOf()).toEqual({ status: 'ACTIVE', expiresAt: { gt: NOW } });

    mockPrisma.sampleCode.findMany.mockClear();
    await searchCodes({ status: 'EXPIRED' }, 'admin-1', {
      page: 1,
      pageSize: 25,
    });
    expect(whereOf()).toEqual({ status: 'ACTIVE', expiresAt: { lte: NOW } });
  });

  it('matches the last four characters of the code, by reseller and batch', async () => {
    await searchCodes(
      { last4: 'GHJK', resellerId: 'res-1', batchId: 'batch-1' },
      'admin-1',
      { page: 2, pageSize: 10 }
    );
    expect(whereOf()).toEqual({
      holderResellerId: 'res-1',
      batchId: 'batch-1',
      code: { endsWith: 'GHJK' },
    });
    expect(mockPrisma.sampleCode.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10 })
    );
  });
});

describe('batch history', () => {
  it('derives available, redeemed, expired and revoked per batch and overall', async () => {
    mockPrisma.sampleCodeBatch.findMany.mockResolvedValue([
      {
        id: 'batch-1',
        batchNumber: 'FS-20261222-7Q4K',
        holderType: 'RESELLER',
        holderUserId: 'user-ton',
        holderResellerId: 'res-1',
        codeCount: 10,
        trialDays: 7,
        expiresAt: LATER,
        campaign: null,
        note: null,
        createdBy: 'admin-1',
        createdAt: EARLIER,
      },
    ]);
    mockPrisma.sampleCodeBatch.count.mockResolvedValue(1);
    mockPrisma.sampleCode.groupBy
      // per batch and status
      .mockResolvedValueOnce([
        { batchId: 'batch-1', status: 'ACTIVE', _count: { _all: 6 } },
        { batchId: 'batch-1', status: 'REDEEMED', _count: { _all: 3 } },
        { batchId: 'batch-1', status: 'REVOKED', _count: { _all: 1 } },
      ])
      // expired per batch
      .mockResolvedValueOnce([{ batchId: 'batch-1', _count: { _all: 2 } }])
      // totals
      .mockResolvedValueOnce([
        { status: 'ACTIVE', _count: { _all: 6 } },
        { status: 'REDEEMED', _count: { _all: 3 } },
        { status: 'REVOKED', _count: { _all: 1 } },
      ]);
    mockPrisma.sampleCode.count.mockResolvedValue(2);
    mockPrisma.resellerProfile.findMany.mockResolvedValue([
      { id: 'res-1', partnerHandle: 'TON' },
    ]);
    mockPrisma.user.findMany.mockResolvedValue([
      { id: 'admin-1', name: 'Davin', email: 'a@example.com' },
    ]);

    const result = await listBatches({ page: 1, pageSize: 25 });

    expect(result.batches[0]).toMatchObject({
      holderLabel: 'TON',
      issuedByLabel: 'Davin',
      counts: { available: 4, redeemed: 3, expired: 2, revoked: 1 },
    });
    expect(result.totals).toEqual({
      issued: 10,
      available: 4,
      redeemed: 3,
      expired: 2,
      revoked: 1,
    });
  });
});
