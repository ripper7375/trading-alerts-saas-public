/**
 * @jest-environment node
 */

/**
 * Account deletion vs the Reseller program (Milestone 3, H-10): 409 RESELLER_ACCOUNT_ACTIVE for an
 * owner with an ACTIVE / SCHEDULED contract, an open settlement, an unpaid bonus claim or a payout
 * item whose money may still move, checked BEFORE the request goes to operation-service. operation-service's account-deletion module is
 * untouched.
 */

jest.mock('server-only', () => ({}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));

const mockPrisma = {
  resellerProfile: { findUnique: jest.fn() },
  resellerContract: { count: jest.fn() },
  resellerSettlement: { count: jest.fn() },
  resellerViewBonusClaim: { count: jest.fn() },
  resellerPayoutItem: { count: jest.fn() },
  accountDeletionRequest: { findFirst: jest.fn(), create: jest.fn() },
  user: { findUnique: jest.fn() },
};
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return mockPrisma;
  },
}));

// The remittance guard (D-3) has its own suite; here it holds nobody.
jest.mock('@/lib/remittance/account-guard', () => ({
  remittanceDeletionBlock: async () => null,
}));

const mockForward = jest.fn();
const mockFlag = jest.fn();
jest.mock('@/lib/operation-service/flags', () => ({
  shouldUseOperationServiceForUserProfile: () => mockFlag(),
}));
jest.mock('@/lib/operation-service/write-routes', () => ({
  forwardRequestToOperationService: (...a: unknown[]) => mockForward(...a),
  OperationServiceError: class extends Error {},
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/user/account/deletion-request/route';
import { resellerBlocksDeletion } from '@/lib/reseller/account-guard';

const request = () =>
  new NextRequest('http://localhost/api/user/account/deletion-request', {
    method: 'POST',
  });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  mockSession.mockResolvedValue({ user: { id: 'user-1' } });
  mockFlag.mockReturnValue(true);
  mockForward.mockResolvedValue({ status: 200, body: { success: true } });
  mockPrisma.resellerProfile.findUnique.mockResolvedValue({ id: 'res-1' });
  mockPrisma.resellerContract.count.mockResolvedValue(0);
  mockPrisma.resellerSettlement.count.mockResolvedValue(0);
  mockPrisma.resellerViewBonusClaim.count.mockResolvedValue(0);
  mockPrisma.resellerPayoutItem.count.mockResolvedValue(0);
});

describe('resellerBlocksDeletion', () => {
  it('does not block a user who is not a reseller (and runs no other query)', async () => {
    mockPrisma.resellerProfile.findUnique.mockResolvedValue(null);
    expect(await resellerBlocksDeletion('user-1')).toBe(false);
    expect(mockPrisma.resellerContract.count).not.toHaveBeenCalled();
  });

  it('does not block a reseller with nothing open', async () => {
    expect(await resellerBlocksDeletion('user-1')).toBe(false);
  });

  it.each([
    [
      'an active or scheduled contract',
      'resellerContract',
      { status: { in: ['ACTIVE', 'SCHEDULED'] } },
    ],
    [
      'a settlement waiting for verification or review',
      'resellerSettlement',
      { status: { in: ['PENDING_VERIFICATION', 'NEEDS_REVIEW'] } },
    ],
    [
      'an unpaid bonus claim',
      'resellerViewBonusClaim',
      { status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] } },
    ],
    [
      'a monthly payout item that is not final (View Bonus v2 M4)',
      'resellerPayoutItem',
      { status: { in: ['PENDING', 'PROCESSING'] } },
    ],
  ] as const)('blocks on %s', async (_label, model, filter) => {
    mockPrisma[model].count.mockResolvedValue(1);
    expect(await resellerBlocksDeletion('user-1')).toBe(true);
    expect(mockPrisma[model].count).toHaveBeenCalledWith({
      where: { resellerId: 'res-1', ...filter },
    });
  });
});

describe('POST /api/user/account/deletion-request', () => {
  it('409 RESELLER_ACCOUNT_ACTIVE and nothing is forwarded or created', async () => {
    mockPrisma.resellerContract.count.mockResolvedValue(1);
    const response = await POST(request());
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'RESELLER_ACCOUNT_ACTIVE',
    });
    expect(mockForward).not.toHaveBeenCalled();
    expect(mockPrisma.accountDeletionRequest.create).not.toHaveBeenCalled();
  });

  it('checks BEFORE the operation-service forward, whichever way the flag is set', async () => {
    mockPrisma.resellerSettlement.count.mockResolvedValue(2);
    for (const flag of [true, false]) {
      mockFlag.mockReturnValue(flag);
      expect((await POST(request())).status).toBe(409);
    }
    expect(mockForward).not.toHaveBeenCalled();
  });

  it('still forwards for a user the program does not hold', async () => {
    mockPrisma.resellerProfile.findUnique.mockResolvedValue(null);
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mockForward).toHaveBeenCalledTimes(1);
  });

  it('401 without a session, before any reseller query', async () => {
    mockSession.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(401);
    expect(mockPrisma.resellerProfile.findUnique).not.toHaveBeenCalled();
  });
});
