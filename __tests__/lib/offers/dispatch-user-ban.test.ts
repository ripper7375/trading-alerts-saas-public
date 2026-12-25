/**
 * @jest-environment node
 */

/**
 * UB-2b: the private offer is a marketing message, so a banned or terminated account is never a
 * recipient (design §9.3, "scheduled senders").
 */

const mockUserFindMany = jest.fn();
const mockUserFindUnique = jest.fn();

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: {
      findMany: (...a: unknown[]) => mockUserFindMany(...a),
      findUnique: (...a: unknown[]) => mockUserFindUnique(...a),
    },
    subscription: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
    },
    trialGrant: { findUnique: jest.fn().mockResolvedValue(null) },
    invoice: { count: jest.fn().mockResolvedValue(0) },
    payment: { count: jest.fn().mockResolvedValue(0) },
    privateOffer: { count: jest.fn().mockResolvedValue(0) },
    systemConfig: { findUnique: jest.fn().mockResolvedValue(null) },
  },
}));

import { findRecipients } from '@/lib/offers/dispatch';

const NOW = new Date('2026-12-25T00:00:00Z');

const STATUS: Record<string, string> = {
  active: 'ACTIVE',
  banned: 'BANNED',
  gone: 'TERMINATED',
};

describe('findRecipients and a banned account', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUserFindMany.mockResolvedValue(
      Object.keys(STATUS).map((id) => ({ id }))
    );
    mockUserFindUnique.mockImplementation(
      async ({ where }: { where: { id: string } }) => ({
        role: 'USER',
        tier: 'FREE',
        isActive: true,
        deletedAt: null,
        accountStatus: STATUS[where.id],
      })
    );
  });

  it('leaves banned and terminated accounts out', async () => {
    await expect(
      findRecipients({ segment: 'EMAILS', emails: ['a@example.com'] }, NOW)
    ).resolves.toEqual(['active']);
  });
});
