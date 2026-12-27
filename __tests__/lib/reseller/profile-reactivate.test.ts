/**
 * @jest-environment node
 */

/**
 * Reactivating a reseller releases held money, so it is refused while the account behind the
 * profile is not ACTIVE (banned, terminated or gone).
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerProfile: { findUnique: jest.fn(), update: jest.fn() },
    resellerAuditLog: { create: jest.fn() },
    user: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('@/lib/reseller/config', () => ({ getResellerSettings: jest.fn() }));
jest.mock('@/lib/reseller/storage', () => ({}));

import { prisma } from '@/lib/db/prisma';
import { patchReseller } from '@/lib/reseller/profile-ops';

const mockDb = prisma as any;

const reactivate = () =>
  patchReseller('res-1', { action: 'reactivate' }, 'admin-1', null);

describe('reactivating a suspended reseller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.$transaction.mockImplementation(
      async (fn: (tx: unknown) => unknown) => fn(mockDb)
    );
    mockDb.resellerProfile.findUnique.mockResolvedValue({
      id: 'res-1',
      userId: 'user-1',
      status: 'SUSPENDED',
    });
    mockDb.resellerProfile.update.mockImplementation(async () => ({
      id: 'res-1',
      userId: 'user-1',
      partnerHandle: 'partner',
      status: 'ACTIVE',
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
  });

  it.each(['BANNED', 'TERMINATED'])(
    'is refused while the account is %s',
    async (accountStatus) => {
      mockDb.user.findUnique.mockResolvedValue({ accountStatus });

      await expect(reactivate()).rejects.toMatchObject({
        status: 409,
        code: 'ACCOUNT_NOT_ACTIVE',
      });
      expect(mockDb.resellerProfile.update).not.toHaveBeenCalled();
      expect(mockDb.resellerAuditLog.create).not.toHaveBeenCalled();
    }
  );

  it('is refused when the account cannot be read', async () => {
    mockDb.user.findUnique.mockResolvedValue(null);

    await expect(reactivate()).rejects.toMatchObject({
      code: 'ACCOUNT_NOT_ACTIVE',
    });
    expect(mockDb.resellerProfile.update).not.toHaveBeenCalled();
  });

  it('goes through for an ACTIVE account', async () => {
    mockDb.user.findUnique.mockResolvedValue({ accountStatus: 'ACTIVE' });

    await expect(reactivate()).resolves.toMatchObject({ status: 'ACTIVE' });
    expect(mockDb.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      select: { accountStatus: true },
    });
  });
});
