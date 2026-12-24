/**
 * @jest-environment node
 */

/**
 * WP-B1: starting a no-card trial. One transaction: insert the verified
 * identity, conditionally flip the user to PRO, insert the grant. No
 * Subscription row is ever written. Every refusal rolls the whole thing back.
 */

// no SystemConfig rows here: the built-in trial length and alert limit apply
jest.mock('@/lib/billing/plan-terms', () => ({
  getPlanTerms: jest.fn(async () => ({ trialDays: 7, maxAlerts: 100 })),
}));
jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

const tx = {
  verifiedIdentity: { findUnique: jest.fn(), create: jest.fn() },
  subscription: { findUnique: jest.fn() },
  user: { updateMany: jest.fn() },
  trialGrant: { create: jest.fn() },
};
// A real transaction rolls back when the callback throws; record that.
let rolledBack = false;
const mockTransaction = jest.fn(async (fn: (t: typeof tx) => unknown) => {
  try {
    return await fn(tx);
  } catch (error) {
    rolledBack = true;
    throw error;
  }
});

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: { $transaction: (fn: never) => mockTransaction(fn) },
}));

import { getPlanTerms } from '@/lib/billing/plan-terms';
import { startNoCardTrial } from '@/lib/trial/start-no-card-trial';

const NOW = new Date('2026-12-11T10:00:00.000Z');
const input = {
  userId: 'user-1',
  subjectHash: 'hash-1',
  country: 'TH',
  now: NOW,
};

function uniqueViolation(): Error {
  return Object.assign(new Error('Unique constraint failed'), {
    code: 'P2002',
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  rolledBack = false;
  tx.verifiedIdentity.findUnique.mockResolvedValue(null);
  tx.verifiedIdentity.create.mockResolvedValue({ id: 'vi-1' });
  tx.subscription.findUnique.mockResolvedValue(null);
  tx.user.updateMany.mockResolvedValue({ count: 1 });
  tx.trialGrant.create.mockResolvedValue({ id: 'tg-1' });
});

describe('startNoCardTrial', () => {
  it('lasts as long as the admin set', async () => {
    jest
      .mocked(getPlanTerms)
      .mockResolvedValueOnce({ trialDays: 14, maxAlerts: 100 });

    await expect(startNoCardTrial(input)).resolves.toEqual({
      ok: true,
      endsAt: new Date('2026-12-25T10:00:00.000Z'),
    });
  });

  it('starts the trial: identity, PRO for seven days, grant, and no Subscription', async () => {
    const result = await startNoCardTrial(input);

    const endsAt = new Date('2026-12-18T10:00:00.000Z');
    expect(result).toEqual({ ok: true, endsAt });
    expect(tx.verifiedIdentity.create).toHaveBeenCalledWith({
      data: { provider: 'LINE', subjectHash: 'hash-1', userId: 'user-1' },
    });
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'user-1',
        role: 'USER',
        tier: 'FREE',
        isActive: true,
        deletedAt: null,
        emailVerified: { not: null },
        hasUsedFreeTrial: false,
        hasUsedStripeTrial: false,
      },
      data: {
        tier: 'PRO',
        hasUsedFreeTrial: true,
        trialStatus: 'ACTIVE',
        trialStartDate: NOW,
        trialEndDate: endsAt,
      },
    });
    expect(tx.trialGrant.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        path: 'no_card',
        startedAt: NOW,
        endsAt,
        country: 'TH',
      },
    });
  });

  it('refuses a LINE identity that already had a trial, on another account too', async () => {
    tx.verifiedIdentity.findUnique.mockResolvedValue({
      id: 'vi-0',
      subjectHash: 'hash-1',
      userId: 'someone-else',
    });
    expect(await startNoCardTrial(input)).toEqual({
      ok: false,
      reason: 'IDENTITY_USED',
    });
    expect(tx.user.updateMany).not.toHaveBeenCalled();
    expect(tx.trialGrant.create).not.toHaveBeenCalled();
    expect(rolledBack).toBe(true);
  });

  it('refuses a LINE identity whose account was deleted (userId empty)', async () => {
    tx.verifiedIdentity.findUnique.mockResolvedValue({
      id: 'vi-0',
      subjectHash: 'hash-1',
      userId: null,
    });
    expect(await startNoCardTrial(input)).toEqual({
      ok: false,
      reason: 'IDENTITY_USED',
    });
  });

  it('refuses an account that has a Subscription row', async () => {
    tx.subscription.findUnique.mockResolvedValue({ id: 'sub-1' });
    expect(await startNoCardTrial(input)).toEqual({
      ok: false,
      reason: 'NOT_ELIGIBLE',
    });
    expect(tx.user.updateMany).not.toHaveBeenCalled();
  });

  it('refuses when the conditional user update matches nothing (a used trial, PRO, admin, unverified)', async () => {
    tx.user.updateMany.mockResolvedValue({ count: 0 });
    expect(await startNoCardTrial(input)).toEqual({
      ok: false,
      reason: 'NOT_ELIGIBLE',
    });
    expect(tx.verifiedIdentity.create).not.toHaveBeenCalled();
    expect(tx.trialGrant.create).not.toHaveBeenCalled();
    // A refusal throws inside the transaction, so nothing earlier survives it.
    expect(rolledBack).toBe(true);
  });

  it('concurrent starts: the loser of the identity race is IDENTITY_USED', async () => {
    tx.verifiedIdentity.create.mockRejectedValue(uniqueViolation());
    expect(await startNoCardTrial(input)).toEqual({
      ok: false,
      reason: 'IDENTITY_USED',
    });
  });

  it('concurrent starts: the loser of the grant race is NOT_ELIGIBLE', async () => {
    tx.trialGrant.create.mockRejectedValue(uniqueViolation());
    expect(await startNoCardTrial(input)).toEqual({
      ok: false,
      reason: 'NOT_ELIGIBLE',
    });
  });

  it('lets an unexpected database error through', async () => {
    tx.user.updateMany.mockRejectedValue(new Error('connection lost'));
    await expect(startNoCardTrial(input)).rejects.toThrow('connection lost');
  });

  it('uses the clock when none is passed', async () => {
    const before = Date.now();
    const result = await startNoCardTrial({
      userId: 'user-1',
      subjectHash: 'hash-1',
      country: null,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.endsAt.getTime()).toBeGreaterThanOrEqual(
        before + 7 * 24 * 60 * 60 * 1000
      );
    }
    expect(tx.trialGrant.create.mock.calls[0]![0].data.country).toBeNull();
  });
});
