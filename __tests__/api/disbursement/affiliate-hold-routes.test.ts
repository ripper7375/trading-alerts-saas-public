/**
 * The two admin actions that pay one affiliate by hand refuse a profile that is not ACTIVE.
 *
 * @jest-environment node
 */

import { NextRequest } from 'next/server';

const mockPrisma = {
  affiliateProfile: { findUnique: jest.fn() },
  commission: { findMany: jest.fn(), updateMany: jest.fn() },
  paymentBatch: { create: jest.fn() },
  systemConfig: { findMany: jest.fn().mockResolvedValue([]) },
  $transaction: jest.fn(),
};

// A getter: the factory runs while the routes are imported, before mockPrisma exists.
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return mockPrisma;
  },
}));
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: jest
    .fn()
    .mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } }),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
jest.mock('next-auth', () => ({
  getServerSession: jest
    .fn()
    .mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } }),
}));

import { POST as markPaid } from '@/app/api/admin/commissions/pay/route';
import { POST as quickPay } from '@/app/api/disbursement/pay/route';

const request = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.systemConfig.findMany.mockResolvedValue([]);
  mockPrisma.affiliateProfile.findUnique.mockResolvedValue({
    id: 'aff-1',
    status: 'SUSPENDED',
  });
});

describe.each([
  [
    'mark as paid',
    () =>
      markPaid(
        request('/api/admin/commissions/pay', {
          affiliateId: 'aff-1',
          paymentMethod: 'PAYPAL',
          paymentReference: 'ref-1',
        })
      ),
  ],
  [
    'quick pay',
    () =>
      quickPay(
        request('/api/disbursement/pay', {
          affiliateId: 'aff-1',
          provider: 'MOCK',
        })
      ),
  ],
])('%s', (_name, call) => {
  it('answers 409 and writes nothing for a suspended affiliate', async () => {
    const response = await call();

    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe('AFFILIATE_NOT_ACTIVE');
    expect(mockPrisma.commission.updateMany).not.toHaveBeenCalled();
    expect(mockPrisma.paymentBatch.create).not.toHaveBeenCalled();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});
