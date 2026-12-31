/**
 * @jest-environment node
 */

/**
 * A buyer's report of a suspect code (claim on redeem, Stage 1). The server decides what is wrong
 * with the code; a full code is kept only when no such code exists; a repeat opens nothing new; and
 * a report never suspends anybody, though an upheld one takes back a raised ceiling.
 */

const mockHandle = jest.fn();
const mockOpenCase = jest.fn();
const mockClaimEnabled = jest.fn();
const mockGetSettings = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerCode: { findUnique: jest.fn() },
    resellerCodeReport: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    resellerProfile: {
      update: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
    },
    resellerAuditLog: { create: jest.fn() },
    outboxEvent: { create: jest.fn() },
    user: { findMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('@/lib/reseller/config', () => ({
  isResellerClaimEnabled: () => mockClaimEnabled(),
  getResellerSettings: () => mockGetSettings(),
}));
jest.mock('@/lib/reseller/problem-cases', () => ({
  openCase: (...a: unknown[]) => mockOpenCase(...a),
}));
jest.mock('@/lib/reseller/seller-card', () => ({
  handleFromTypedCode: (...a: unknown[]) => mockHandle(...a),
}));

import { prisma } from '@/lib/db/prisma';
import {
  createCodeReport,
  decideCodeReport,
  listCodeReports,
} from '@/lib/reseller/code-reports';

const mockDb = prisma as any;
const CODE = 'DAVIN-TON-ABCDEFGHJK';

const genuine = (over: Record<string, unknown> = {}) => ({
  id: 'code-1',
  code: CODE,
  status: 'REVOKED',
  resellerId: 'res-1',
  claimedByUserId: null,
  redeemedByUserId: null,
  reseller: { partnerHandle: 'TON', status: 'ACTIVE' },
  settlementId: null,
  pendingExpiresAt: new Date('2099-01-01T00:00:00.000Z'),
  contract: { status: 'ACTIVE', endDate: new Date('2099-01-01T00:00:00.000Z') },
  ...over,
});

const report = (over: Record<string, unknown> = {}) =>
  createCodeReport({
    userId: 'buyer-1',
    rawCode: CODE,
    sellerContact: '@seller',
    ...over,
  } as never);

const created = () => mockDb.resellerCodeReport.create.mock.calls[0][0].data;

beforeEach(() => {
  jest.resetAllMocks();
  mockHandle.mockReturnValue('TON');
  mockClaimEnabled.mockResolvedValue(true);
  mockGetSettings.mockResolvedValue({
    settings: { remittanceSlaHours: { value: 48 } },
  });
  mockDb.resellerProfile.findUnique.mockResolvedValue({ id: 'res-1' });
  mockDb.resellerProfile.findFirst.mockResolvedValue({ id: 'res-1' });
  mockDb.resellerCode.findUnique.mockResolvedValue(genuine());
  mockDb.resellerCodeReport.findFirst.mockResolvedValue(null);
  mockDb.resellerCodeReport.create.mockResolvedValue({ id: 'rep-1' });
  mockDb.resellerCodeReport.updateMany.mockResolvedValue({ count: 1 });
  mockDb.user.findMany.mockResolvedValue([
    { id: 'admin-1' },
    { id: 'admin-2' },
  ]);
  mockDb.outboxEvent.create.mockResolvedValue({});
  mockDb.resellerProfile.update.mockResolvedValue({});
  mockDb.resellerAuditLog.create.mockResolvedValue({});
  mockDb.$transaction.mockImplementation(
    async (cb: (tx: typeof mockDb) => unknown) => cb(mockDb)
  );
});

describe('createCodeReport: the problem case', () => {
  it('opens a case of the report kind, with the contract payment window', async () => {
    mockDb.resellerCode.findUnique.mockResolvedValue(
      genuine({
        contract: {
          status: 'ACTIVE',
          endDate: new Date('2099-01-01T00:00:00.000Z'),
          remittanceSlaHours: 72,
        },
      })
    );
    await report();
    expect(mockOpenCase).toHaveBeenCalledWith(mockDb, {
      buyerUserId: 'buyer-1',
      resellerId: 'res-1',
      kind: 'CANCELLED',
      codeId: 'code-1',
      codeLast4: 'GHJK',
      handle: 'TON',
      remittanceSlaHours: 72,
      now: expect.any(Date),
    });
  });

  it('links a fake code to the reseller whose name it carries, only once they have signed', async () => {
    mockDb.resellerCode.findUnique.mockResolvedValue(null);
    await report({ rawCode: 'DAVIN-TON-ZZZZ' });
    // someone without a signed contract is not a reseller: nothing to owe
    expect(mockDb.resellerProfile.findFirst).toHaveBeenCalledWith({
      where: {
        partnerHandle: 'TON',
        contracts: { some: { signedAt: { not: null } } },
      },
      select: { id: true },
    });
    expect(mockOpenCase.mock.calls[0][1]).toMatchObject({
      resellerId: 'res-1',
      kind: 'NOT_FOUND',
      codeId: null,
      codeLast4: 'ZZZZ',
      remittanceSlaHours: 48,
    });
  });

  it('leaves the case without a reseller when nobody holds the name', async () => {
    mockDb.resellerCode.findUnique.mockResolvedValue(null);
    mockDb.resellerProfile.findFirst.mockResolvedValue(null);
    await report({ rawCode: 'DAVIN-TON-ZZZZ' });
    expect(mockOpenCase.mock.calls[0][1]).toMatchObject({ resellerId: null });
  });

  it('opens no case while claim on redeem is off', async () => {
    mockClaimEnabled.mockResolvedValue(false);
    await report();
    expect(mockDb.resellerCodeReport.create).toHaveBeenCalled();
    expect(mockOpenCase).not.toHaveBeenCalled();
  });
});

describe('createCodeReport', () => {
  it('keeps the full text only when no such code exists', async () => {
    mockDb.resellerCode.findUnique.mockResolvedValue(null);
    await report({ rawCode: ' davin-ton-zzzz ' });
    expect(created()).toMatchObject({
      kind: 'NOT_FOUND',
      enteredCode: 'DAVIN-TON-ZZZZ',
      codeLast4: null,
      codeId: null,
      resellerId: null,
      handle: 'TON',
      sellerContact: '@seller',
    });
  });

  it('stores only the id and last 4 of a genuine code', async () => {
    await report();
    expect(created()).toMatchObject({
      kind: 'CANCELLED',
      enteredCode: null,
      codeLast4: 'GHJK',
      codeId: 'code-1',
      resellerId: 'res-1',
      handle: 'TON',
    });
    expect(JSON.stringify(created())).not.toContain('ABCDEFGHJK');
  });

  it.each([
    [
      'another account registered it',
      { status: 'PENDING_PAYMENT', claimedByUserId: 'x' },
    ],
    [
      'another account redeemed it',
      { status: 'REDEEMED', redeemedByUserId: 'x' },
    ],
  ])('is USED_BY_ANOTHER when %s', async (_l, over) => {
    mockDb.resellerCode.findUnique.mockResolvedValue(genuine(over));
    await report();
    expect(created().kind).toBe('USED_BY_ANOTHER');
  });

  it.each([
    [
      'its payment deadline passed',
      { pendingExpiresAt: new Date('2020-01-01T00:00:00.000Z') },
    ],
    [
      'its contract ended',
      {
        contract: {
          status: 'ACTIVE',
          endDate: new Date('2020-01-01T00:00:00.000Z'),
        },
      },
    ],
  ])('is CANCELLED for an unpaid code when %s', async (_l, over) => {
    mockDb.resellerCode.findUnique.mockResolvedValue(
      genuine({ status: 'PENDING_PAYMENT', ...over })
    );
    await report();
    expect(created().kind).toBe('CANCELLED');
  });

  it.each([
    ['unfunded and unclaimed', { status: 'PENDING_PAYMENT' }],
    ['my own claim', { status: 'PENDING_PAYMENT', claimedByUserId: 'buyer-1' }],
    ['my own redemption', { status: 'REDEEMED', redeemedByUserId: 'buyer-1' }],
  ])('refuses a healthy code (%s)', async (_l, over) => {
    mockDb.resellerCode.findUnique.mockResolvedValue(genuine(over));
    await expect(report()).rejects.toMatchObject({
      status: 409,
      code: 'NOTHING_TO_REPORT',
    });
    expect(mockDb.resellerCodeReport.create).not.toHaveBeenCalled();
  });

  it('takes codeId only for the caller’s own claim', async () => {
    mockDb.resellerCode.findUnique.mockResolvedValue(
      genuine({ status: 'EXPIRED', claimedByUserId: 'buyer-1' })
    );
    await createCodeReport({
      userId: 'buyer-1',
      codeId: 'code-1',
      sellerContact: '@s',
    });
    expect(created().kind).toBe('CANCELLED');

    mockDb.resellerCode.findUnique.mockResolvedValue(
      genuine({ claimedByUserId: 'someone-else' })
    );
    await expect(
      createCodeReport({
        userId: 'buyer-1',
        codeId: 'code-1',
        sellerContact: '@s',
      })
    ).rejects.toMatchObject({ status: 404 });
  });

  it('e-mails each admin once, and nothing for a repeat', async () => {
    await report();
    expect(mockDb.user.findMany).toHaveBeenCalledWith({
      where: { role: 'ADMIN' },
      select: { id: true },
    });
    expect(
      mockDb.outboxEvent.create.mock.calls.map(
        (c: Array<{ data: Record<string, unknown> }>) => c[0]!.data
      )
    ).toEqual(
      ['admin-1', 'admin-2'].map((id) => ({
        aggregateType: 'User',
        aggregateId: id,
        eventType: 'RESELLER_CODE_REPORTED',
        payload: { kind: 'CANCELLED', handle: 'TON' },
      }))
    );

    jest.clearAllMocks();
    mockDb.resellerCodeReport.findFirst.mockResolvedValue({ id: 'rep-1' });
    expect(await report()).toEqual({ reportId: 'rep-1' });
    expect(mockDb.resellerCodeReport.create).not.toHaveBeenCalled();
    expect(mockDb.outboxEvent.create).not.toHaveBeenCalled();
  });
});

describe('decideCodeReport', () => {
  beforeEach(() => {
    mockDb.resellerCodeReport.findUnique.mockResolvedValue({
      id: 'rep-1',
      resellerId: 'res-1',
    });
  });

  it('takes back the raised ceiling when upheld', async () => {
    await decideCodeReport('rep-1', 'UPHELD', 'admin-1');
    expect(mockDb.resellerProfile.update).toHaveBeenCalledWith({
      where: { id: 'res-1' },
      data: { raisedUnpaidCap: null },
    });
  });

  it('changes nothing else when dismissed', async () => {
    await decideCodeReport('rep-1', 'DISMISSED', 'admin-1');
    expect(mockDb.resellerProfile.update).not.toHaveBeenCalled();
  });

  it('refuses a report that is no longer open', async () => {
    mockDb.resellerCodeReport.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      decideCodeReport('rep-1', 'UPHELD', 'admin-1')
    ).rejects.toMatchObject({ status: 409 });
    expect(mockDb.resellerProfile.update).not.toHaveBeenCalled();
  });
});

describe('listCodeReports', () => {
  it('shows the admin who reported', async () => {
    mockDb.resellerCodeReport.findMany.mockResolvedValue([
      {
        id: 'rep-1',
        reporterUserId: 'buyer-1',
        createdAt: new Date('2026-12-26T00:00:00Z'),
        decidedAt: null,
        kind: 'NOT_FOUND',
        status: 'OPEN',
      },
    ]);
    mockDb.user.findMany.mockResolvedValue([
      { id: 'buyer-1', email: 'b@example.test' },
    ]);
    const [first] = await listCodeReports();
    expect(first).toMatchObject({
      id: 'rep-1',
      reporterEmail: 'b@example.test',
      createdAt: '2026-12-26T00:00:00.000Z',
    });
  });

  it('puts open reports first', async () => {
    const at = (id: string, status: string, day: string) => ({
      id,
      status,
      reporterUserId: 'buyer-1',
      createdAt: new Date(day),
      decidedAt: null,
    });
    mockDb.resellerCodeReport.findMany.mockResolvedValue([
      at('upheld', 'UPHELD', '2026-12-28T00:00:00Z'),
      at('dismissed', 'DISMISSED', '2026-12-27T00:00:00Z'),
      at('open', 'OPEN', '2026-12-26T00:00:00Z'),
    ]);
    mockDb.user.findMany.mockResolvedValue([]);
    expect((await listCodeReports()).map((r) => r.id)).toEqual([
      'open',
      'upheld',
      'dismissed',
    ]);
  });
});

describe('createCodeReport: a report already open', () => {
  it('still opens the problem case, so a closed one does not leave the buyer stuck', async () => {
    mockDb.resellerCodeReport.findFirst.mockResolvedValue({ id: 'rep-0' });
    await expect(report()).resolves.toEqual({ reportId: 'rep-0' });
    expect(mockDb.resellerCodeReport.create).not.toHaveBeenCalled();
    expect(mockOpenCase).toHaveBeenCalled();
  });
});
