/**
 * /api/admin/settings/affiliate: the four-month PRO price field (WP-A2).
 * It is stored in SystemConfig `affiliate_four_month_price`, read with a
 * default of 80 while no row exists, and must be positive.
 *
 * @module __tests__/api/admin-settings-affiliate-four-month.test
 */

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));

const mockFindMany = jest.fn();
const mockFindUnique = jest.fn();
const mockUpsert = jest.fn();
const mockHistoryCreate = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    systemConfig: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
      upsert: (...a: unknown[]) => mockUpsert(...a),
    },
    systemConfigHistory: {
      create: (...a: unknown[]) => mockHistoryCreate(...a),
    },
  },
}));

import { NextRequest } from 'next/server';

import { GET, PATCH } from '@/app/api/admin/settings/affiliate/route';

function patch(body: Record<string, unknown>): NextRequest {
  return new NextRequest('http://localhost:3000/api/admin/settings/affiliate', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

describe('admin affiliate settings: fourMonthPrice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({
      user: { id: 'admin-1', email: 'admin@example.com' },
    });
    mockFindMany.mockResolvedValue([]);
    mockFindUnique.mockResolvedValue(null);
    mockUpsert.mockResolvedValue({});
    mockHistoryCreate.mockResolvedValue({});
  });

  it('GET asks for the key and answers 80 while no row exists', async () => {
    const response = await GET(
      new NextRequest('http://localhost:3000/api/admin/settings/affiliate')
    );
    const body = await response.json();

    expect(mockFindMany.mock.calls[0]![0].where.key.in).toContain(
      'affiliate_four_month_price'
    );
    expect(body.fourMonthPrice.value).toBe(80);
  });

  it('GET answers the stored value', async () => {
    mockFindMany.mockResolvedValue([
      {
        key: 'affiliate_four_month_price',
        value: '95',
        updatedBy: 'admin-1',
        updatedAt: new Date('2026-12-09T00:00:00.000Z'),
      },
    ]);
    const response = await GET(
      new NextRequest('http://localhost:3000/api/admin/settings/affiliate')
    );
    const body = await response.json();
    expect(body.fourMonthPrice).toEqual({
      value: 95,
      updatedBy: 'admin-1',
      updatedAt: '2026-12-09T00:00:00.000Z',
    });
  });

  it('PATCH stores the price under its key and records the change in the history', async () => {
    const response = await PATCH(
      patch({ fourMonthPrice: 95, reason: 'launch' })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(mockUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: 'affiliate_four_month_price' },
        create: expect.objectContaining({
          key: 'affiliate_four_month_price',
          value: '95',
        }),
      })
    );
    expect(mockHistoryCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        configKey: 'affiliate_four_month_price',
        oldValue: '80',
        newValue: '95',
      }),
    });
    expect(body.changes).toEqual([
      expect.objectContaining({ setting: 'fourMonthPrice' }),
    ]);
  });

  it.each([[0], [-5]])(
    'PATCH refuses %p with 400 and writes nothing',
    async (price) => {
      const response = await PATCH(patch({ fourMonthPrice: price }));

      expect(response.status).toBe(400);
      expect((await response.json()).error).toMatch(/four-month price/i);
      expect(mockUpsert).not.toHaveBeenCalled();
    }
  );
});
