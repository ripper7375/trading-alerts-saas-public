/**
 * @jest-environment node
 */

/**
 * Redeeming a DavinTrade replacement code: only its buyer, once, under the same throttle and the
 * same plan rules as a reseller code, and whatever the reseller program switch says.
 */

const mockReserve = jest.fn();
const mockRelease = jest.fn();
const mockRecordFailure = jest.fn();
const mockGetSettings = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { findUnique: jest.fn(), update: jest.fn() },
    resellerProblemCase: { findUnique: jest.fn(), updateMany: jest.fn() },
    subscription: { findUnique: jest.fn(), upsert: jest.fn() },
    trialGrant: { findUnique: jest.fn() },
    notification: { create: jest.fn() },
    resellerAuditLog: { create: jest.fn() },
    outboxEvent: { create: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  },
}));
jest.mock('@/lib/reseller/config', () => ({
  getResellerSettings: (...a: unknown[]) => mockGetSettings(...a),
  isResellerClaimEnabled: jest.fn(),
}));
jest.mock('@/lib/reseller/redeem-throttle', () => {
  class RedeemThrottleUnavailableError extends Error {}
  return {
    RedeemThrottleUnavailableError,
    reserveRedeemAttempt: (...a: unknown[]) => mockReserve(...a),
    releaseRedeemAttempt: (...a: unknown[]) => mockRelease(...a),
    recordRedeemFailure: (...a: unknown[]) => mockRecordFailure(...a),
  };
});

import { prisma } from '@/lib/db/prisma';
import { redeemReplacementCode } from '@/lib/reseller/replacement-redeem';

const mockDb = prisma as any;
const DAY = 86_400_000;
const NOW = new Date('2027-01-09T02:00:00.000Z');
const CODE = 'DTR-AB2CD3EF4G';
const RESERVATION = { keys: ['k1'] };

const granted = (over: Record<string, unknown> = {}) => ({
  id: 'case-1',
  buyerUserId: 'u1',
  resellerId: 'res-1',
  status: 'GRANTED',
  replacementDays: 30,
  replacementRedeemedAt: null,
  ...over,
});

const redeem = (over: Record<string, unknown> = {}) =>
  redeemReplacementCode({
    userId: 'u1',
    rawCode: CODE,
    ip: '203.0.113.9',
    country: 'TH',
    now: NOW,
    ...over,
  });

beforeEach(() => {
  jest.resetAllMocks();
  mockReserve.mockResolvedValue({ blocked: false, reservation: RESERVATION });
  mockRelease.mockResolvedValue(undefined);
  mockRecordFailure.mockResolvedValue(undefined);
  mockDb.user.findUnique.mockResolvedValue({
    id: 'u1',
    isActive: true,
    deletedAt: null,
    trialStatus: 'NOT_STARTED',
  });
  mockDb.resellerProblemCase.findUnique.mockResolvedValue(granted());
  mockDb.resellerProblemCase.updateMany.mockResolvedValue({ count: 1 });
  mockDb.subscription.findUnique.mockResolvedValue(null);
  mockDb.trialGrant.findUnique.mockResolvedValue(null);
  mockDb.subscription.upsert.mockResolvedValue({ id: 'sub-1' });
  mockDb.user.update.mockResolvedValue({});
  mockDb.notification.create.mockResolvedValue({});
  mockDb.resellerAuditLog.create.mockResolvedValue({});
  mockDb.outboxEvent.create.mockResolvedValue({});
  mockDb.$queryRaw.mockResolvedValue([{ id: 'u1' }]);
  mockDb.$transaction.mockImplementation(
    async (cb: (tx: typeof mockDb) => unknown) => cb(mockDb)
  );
});

describe('redeemReplacementCode', () => {
  it('gives the buyer 30 days of PRO and marks the code used', async () => {
    await expect(redeem()).resolves.toEqual({
      ok: true,
      tier: 'PRO',
      expiresAt: new Date(NOW.getTime() + 30 * DAY),
      durationDays: 30,
      stacked: false,
      carriedDays: 0,
      resellerId: 'res-1',
    });
    expect(mockDb.resellerProblemCase.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { replacementCode: CODE } })
    );
    expect(mockDb.resellerProblemCase.updateMany).toHaveBeenCalledWith({
      where: { id: 'case-1', buyerUserId: 'u1', replacementRedeemedAt: null },
      data: { replacementRedeemedAt: NOW },
    });
    expect(mockDb.subscription.upsert.mock.calls[0][0].update).toMatchObject({
      billingProvider: 'RESELLER_CODE',
      prepaidReference: CODE,
      amountUsd: 0,
    });
    expect(mockRelease).toHaveBeenCalledWith(RESERVATION);
    const audit = mockDb.resellerAuditLog.create.mock.calls[0][0].data;
    expect(audit.action).toBe('REPLACEMENT_CODE_REDEEMED');
    expect(JSON.stringify(audit)).not.toContain(CODE);
  });

  it('adds the days after a pass that is still running', async () => {
    mockDb.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      status: 'ACTIVE',
      billingProvider: 'RESELLER_CODE',
      expiresAt: new Date(NOW.getTime() + 10 * DAY),
      dLocalPaymentId: null,
      stripeSubscriptionId: null,
    });
    await expect(redeem()).resolves.toMatchObject({
      expiresAt: new Date(NOW.getTime() + 40 * DAY),
      stacked: true,
      carriedDays: 10,
    });
  });

  it('works when the reseller program is switched off: it never asks', async () => {
    await expect(redeem()).resolves.toMatchObject({ ok: true });
    expect(mockGetSettings).not.toHaveBeenCalled();
  });

  it.each([
    ["another account's code", granted({ buyerUserId: 'u2' })],
    ['a code nobody issued', null],
  ])('treats %s as a wrong guess', async (_name, row) => {
    mockDb.resellerProblemCase.findUnique.mockResolvedValue(row);
    await expect(redeem()).resolves.toMatchObject({
      ok: false,
      code: 'CODE_INVALID',
    });
    expect(mockRecordFailure).toHaveBeenCalled();
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
  });

  it('refuses a second use and says it was this account', async () => {
    mockDb.resellerProblemCase.findUnique.mockResolvedValue(
      granted({ replacementRedeemedAt: NOW })
    );
    await expect(redeem()).resolves.toMatchObject({
      ok: false,
      code: 'CODE_ALREADY_REDEEMED',
      mine: true,
    });
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
  });

  it('grants nothing when another request used it first', async () => {
    mockDb.resellerProblemCase.updateMany.mockResolvedValue({ count: 0 });
    await expect(redeem()).resolves.toMatchObject({
      ok: false,
      code: 'CODE_ALREADY_REDEEMED',
    });
    expect(mockDb.subscription.upsert).not.toHaveBeenCalled();
  });

  it('leaves the code unused while a card plan is running', async () => {
    mockDb.subscription.findUnique.mockResolvedValue({
      id: 'sub-1',
      status: 'ACTIVE',
      billingProvider: 'STRIPE',
      expiresAt: null,
      dLocalPaymentId: null,
      stripeSubscriptionId: 'sub_live',
    });
    await expect(redeem()).resolves.toMatchObject({
      ok: false,
      code: 'LIVE_CARD_SUBSCRIPTION',
    });
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
    expect(mockRecordFailure).not.toHaveBeenCalled();
  });

  it('stops a blocked account before any look-up', async () => {
    mockReserve.mockResolvedValue({
      blocked: true,
      reservation: RESERVATION,
      retryAfterSeconds: 60,
    });
    await expect(redeem()).resolves.toMatchObject({ code: 'RATE_LIMITED' });
    expect(mockDb.resellerProblemCase.findUnique).not.toHaveBeenCalled();
  });
});
