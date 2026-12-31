/**
 * @jest-environment node
 */

/**
 * Activating a claimed code (claim on redeem, Stage 1): the redemption runs for the claimant once
 * the code is ACTIVE, PRO days count from that moment, a second run does nothing, and a claim that
 * cannot apply stays put and is announced once.
 *
 * The real redemption transaction runs against a mocked database.
 */

const mockGetSettings = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn(), update: jest.fn() },
    resellerCode: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
    },
    subscription: { findUnique: jest.fn(), upsert: jest.fn() },
    trialGrant: { findUnique: jest.fn() },
    notification: { create: jest.fn() },
    resellerAuditLog: { create: jest.fn() },
    outboxEvent: { create: jest.fn() },
    // no problem case is open in these tests
    resellerProblemCase: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  },
}));
jest.mock('@/lib/reseller/config', () => ({
  getResellerSettings: (...a: unknown[]) => mockGetSettings(...a),
}));

import { prisma } from '@/lib/db/prisma';
import {
  activateClaimedCode,
  activateClaimsForSettlement,
  activateClaimsForUser,
  activateDueClaims,
} from '@/lib/reseller/activation';

const mockDb = prisma as any;
const DAY = 86_400_000;
const NOW = new Date('2026-12-27T03:00:00.000Z');

const row = (over: Record<string, unknown> = {}) => ({
  id: 'code-1',
  code: 'DAVIN-TON-ABCDEFGHJK',
  status: 'ACTIVE',
  durationDays: 30,
  resellerId: 'res-1',
  claimedByUserId: 'buyer-1',
  claimedCountry: 'TH',
  reseller: { userId: 'creator-1' },
  ...over,
});

const buyer = (over: Record<string, unknown> = {}) => ({
  id: 'buyer-1',
  isActive: true,
  deletedAt: null,
  trialStatus: 'NOT_STARTED',
  ...over,
});

beforeEach(() => {
  jest.resetAllMocks();
  mockGetSettings.mockResolvedValue({
    effectiveEnabled: true,
    settings: { claimEnabled: { value: false } },
  });
  mockDb.user.findUnique.mockResolvedValue(buyer());
  mockDb.user.update.mockResolvedValue({});
  mockDb.resellerCode.findUnique.mockResolvedValue(row());
  mockDb.resellerCode.updateMany.mockResolvedValue({ count: 1 });
  mockDb.resellerCode.update.mockResolvedValue({});
  mockDb.subscription.findUnique.mockResolvedValue(null);
  mockDb.subscription.upsert.mockResolvedValue({ id: 'sub-1' });
  mockDb.trialGrant.findUnique.mockResolvedValue(null);
  mockDb.notification.create.mockResolvedValue({});
  mockDb.resellerAuditLog.create.mockResolvedValue({});
  mockDb.outboxEvent.create.mockResolvedValue({});
  mockDb.resellerProblemCase.findMany.mockResolvedValue([]);
  mockDb.$queryRaw.mockResolvedValue([{ id: 'buyer-1' }]);
  mockDb.$transaction.mockImplementation(
    async (cb: (tx: typeof mockDb) => unknown) => cb(mockDb)
  );
});

describe('activateClaimedCode', () => {
  it('redeems for the claimant and counts the days from activation', async () => {
    expect(await activateClaimedCode('code-1', NOW)).toEqual({
      outcome: 'ACTIVATED',
    });
    const upsert = mockDb.subscription.upsert.mock.calls[0][0];
    expect(upsert.where).toEqual({ userId: 'buyer-1' });
    expect(upsert.create.expiresAt).toEqual(new Date(NOW.getTime() + 30 * DAY));
    expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REDEEMED',
          redeemedByUserId: 'buyer-1',
          redeemerCountry: 'TH',
        }),
      })
    );
  });

  it.each([
    ['unfunded', row({ status: 'PENDING_PAYMENT' })],
    ['already redeemed', row({ status: 'REDEEMED' })],
    ['unclaimed', row({ claimedByUserId: null })],
    ['missing', null],
  ])('is NOT_READY for a code that is %s', async (_label, found) => {
    mockDb.resellerCode.findUnique.mockResolvedValue(found);
    expect(await activateClaimedCode('code-1', NOW)).toEqual({
      outcome: 'NOT_READY',
    });
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
  });

  it('does nothing when the claim was released before the lock', async () => {
    mockDb.resellerCode.findUnique
      .mockResolvedValueOnce(row())
      .mockResolvedValueOnce(row({ claimedByUserId: null }));
    expect(await activateClaimedCode('code-1', NOW)).toEqual({
      outcome: 'NOT_READY',
    });
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
    expect(mockDb.notification.create).not.toHaveBeenCalled();
  });

  it('redeems only while the claim is still the buyer\u2019s at the write', async () => {
    mockDb.resellerCode.updateMany.mockResolvedValue({ count: 0 });
    expect(await activateClaimedCode('code-1', NOW)).toEqual({
      outcome: 'NOT_READY',
    });
    expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'code-1', status: 'ACTIVE', claimedByUserId: 'buyer-1' },
      })
    );
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
  });

  it('writes nothing on a second run', async () => {
    mockDb.resellerCode.findUnique.mockResolvedValue(
      row({ status: 'REDEEMED' })
    );
    await activateClaimedCode('code-1', NOW);
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
    expect(mockDb.notification.create).not.toHaveBeenCalled();
  });

  it('blocks a deactivated account, keeps the code and tells the buyer once', async () => {
    mockDb.user.findUnique.mockResolvedValue(buyer({ isActive: false }));
    mockDb.resellerCode.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    const first = await activateClaimedCode('code-1', NOW);
    const second = await activateClaimedCode('code-1', NOW);

    expect(first).toEqual({ outcome: 'BLOCKED', reason: 'ACCOUNT_INACTIVE' });
    expect(second).toEqual(first);
    expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith({
      where: { id: 'code-1', status: 'ACTIVE', claimBlockedNotifiedAt: null },
      data: { claimBlockedNotifiedAt: NOW },
    });
    expect(mockDb.notification.create).toHaveBeenCalledTimes(1);
    expect(mockDb.notification.create.mock.calls[0][0].data).toMatchObject({
      userId: 'buyer-1',
      link: '/redeem',
    });
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
  });

  it('activates with claiming switched off, but not with the program off', async () => {
    expect((await activateClaimedCode('code-1', NOW)).outcome).toBe(
      'ACTIVATED'
    );
    mockGetSettings.mockResolvedValue({ effectiveEnabled: false });
    expect((await activateClaimedCode('code-1', NOW)).outcome).toBe(
      'NOT_READY'
    );
  });
});

describe('the bulk callers', () => {
  const dueWhere = (extra: Record<string, unknown>) => ({
    status: 'ACTIVE',
    claimedByUserId: { not: null },
    ...extra,
  });

  beforeEach(() => {
    mockDb.resellerCode.findMany.mockResolvedValue([{ id: 'code-1' }]);
  });

  it('picks the claims of one settlement, one buyer, or all that are due', async () => {
    await activateClaimsForSettlement('stl-1');
    await activateClaimsForUser('buyer-1');
    await activateDueClaims(5);
    const wheres = mockDb.resellerCode.findMany.mock.calls.map(
      (call: Array<{ where: unknown }>) => call[0]!.where
    );
    expect(wheres).toEqual([
      dueWhere({ settlementId: 'stl-1' }),
      { status: 'ACTIVE', claimedByUserId: 'buyer-1' },
      dueWhere({}),
    ]);
    expect(mockDb.resellerCode.findMany.mock.calls[2][0].take).toBe(5);
  });

  it('carries on past a code that throws', async () => {
    mockDb.resellerCode.findMany.mockResolvedValue([
      { id: 'bad' },
      { id: 'code-1' },
    ]);
    mockDb.resellerCode.findUnique.mockImplementation(
      async (args: { where: { id: string } }) => {
        if (args.where.id === 'bad') throw new Error('deadlock');
        return row();
      }
    );
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await activateDueClaims()).toEqual({ activated: 1, blocked: 0 });
    log.mockRestore();
  });
});
