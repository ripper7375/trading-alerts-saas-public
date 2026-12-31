/**
 * @jest-environment node
 */

/**
 * Issuing a batch: the unpaid-code ceiling (the contract's, or an admin's raise), and the public
 * contact a reseller must have before buyers can be told to reach them.
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: { $transaction: jest.fn() },
}));
jest.mock('@/lib/reseller/config', () => ({ getResellerSettings: jest.fn() }));

import { prisma } from '@/lib/db/prisma';
import { getResellerSettings } from '@/lib/reseller/config';
import { issueBatch } from '@/lib/reseller/inventory-ops';

const mockSettings = getResellerSettings as jest.Mock;
const mockDb = prisma as any;

const listing = {
  isPublished: true,
  publicContactChannel: 'LINE',
  publicContactHandle: '@tonygold',
};

const tx = {
  $queryRaw: jest.fn(),
  resellerProfile: { findUnique: jest.fn(), update: jest.fn() },
  resellerContract: { findUnique: jest.fn() },
  resellerCode: {
    count: jest.fn(),
    createMany: jest.fn(),
    findMany: jest.fn(),
  },
  resellerCodeBatch: { count: jest.fn(), create: jest.fn() },
  resellerAuditLog: { create: jest.fn() },
  resellerProblemCase: { count: jest.fn() },
};

const profile = (over: Record<string, unknown> = {}) => ({
  id: 'res-1',
  status: 'ACTIVE',
  partnerHandle: 'TON',
  raisedUnpaidCap: null,
  publicListing: listing,
  ...over,
});

const claimSwitch = (on: boolean) => ({
  settings: { claimEnabled: { value: on } },
});

beforeEach(() => {
  jest.resetAllMocks();
  mockSettings.mockResolvedValue(claimSwitch(true));
  tx.resellerProfile.findUnique.mockResolvedValue(profile());
  tx.resellerProfile.update.mockResolvedValue({ nextCodeSequence: 5 });
  tx.resellerContract.findUnique.mockResolvedValue({
    id: 'c1',
    resellerId: 'res-1',
    status: 'ACTIVE',
    endDate: new Date(Date.now() + 86_400_000),
    maxUnpaidCodes: 10,
    pendingCodeTtlDays: 7,
    codeDurationDays: 30,
  });
  tx.resellerCode.count.mockResolvedValue(0);
  tx.resellerProblemCase.count.mockResolvedValue(0);
  tx.resellerCode.createMany.mockResolvedValue({ count: 5 });
  tx.resellerCode.findMany.mockResolvedValue([]);
  tx.resellerCodeBatch.count.mockResolvedValue(0);
  tx.resellerCodeBatch.create.mockResolvedValue({
    id: 'b1',
    batchLabel: 'BATCH-01',
    codeCount: 5,
    createdAt: new Date(),
  });
  mockDb.$transaction.mockImplementation(
    async (cb: (client: typeof tx) => unknown) => cb(tx)
  );
});

const issue = () =>
  issueBatch('res-1', { contractId: 'c1', count: 5 }, 'admin-1', null);

describe('issueBatch: the unpaid-code ceiling', () => {
  it('allows 25 unpaid with a raise of 25 on a contract of 10', async () => {
    tx.resellerProfile.findUnique.mockResolvedValue(
      profile({ raisedUnpaidCap: 25 })
    );
    tx.resellerCode.count.mockResolvedValue(20);
    await issue();
    expect(tx.resellerCode.createMany).toHaveBeenCalled();
  });

  it.each([
    [25, 21, 25],
    [null, 6, 10],
  ])(
    'with a raise of %s and %i unpaid, stops at %i',
    async (raised, unpaid, limit) => {
      tx.resellerProfile.findUnique.mockResolvedValue(
        profile({ raisedUnpaidCap: raised })
      );
      tx.resellerCode.count.mockResolvedValue(unpaid);
      await expect(issue()).rejects.toMatchObject({
        code: 'MAX_UNPAID_EXCEEDED',
        extra: { limit },
      });
      expect(tx.resellerCode.createMany).not.toHaveBeenCalled();
    }
  );
});

describe('issueBatch: the public contact', () => {
  it.each([
    ['no listing', null],
    ['an unpublished listing', { ...listing, isPublished: false }],
    ['no channel', { ...listing, publicContactChannel: null }],
    ['no handle', { ...listing, publicContactHandle: null }],
  ])('refuses with %s while claims are on', async (_label, value) => {
    tx.resellerProfile.findUnique.mockResolvedValue(
      profile({ publicListing: value })
    );
    await expect(issue()).rejects.toMatchObject({
      status: 409,
      code: 'PUBLIC_CONTACT_REQUIRED',
    });
    expect(tx.resellerCode.createMany).not.toHaveBeenCalled();
  });

  it('does not ask for one while claims are off', async () => {
    mockSettings.mockResolvedValue(claimSwitch(false));
    tx.resellerProfile.findUnique.mockResolvedValue(
      profile({ publicListing: null })
    );
    await issue();
    expect(tx.resellerCode.createMany).toHaveBeenCalled();
  });
});

describe('issueBatch: a reseller who owes for an accepted appeal', () => {
  it('gets no new codes until the debt is marked paid', async () => {
    tx.resellerProblemCase.count.mockResolvedValue(1);
    await expect(issue()).rejects.toMatchObject({
      status: 409,
      code: 'RESELLER_HAS_UNPAID_DEBT',
    });
    expect(tx.resellerProblemCase.count).toHaveBeenCalledWith({
      where: {
        resellerId: 'res-1',
        debtUsd: { not: null },
        debtSettledAt: null,
      },
    });
    expect(tx.resellerCode.createMany).not.toHaveBeenCalled();
  });
});
