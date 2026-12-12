/**
 * @jest-environment node
 */

/** /api/admin/private-offers: admin only, flag-gated, preview then confirm, price in SystemConfig. */

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));

const mockUserFindMany = jest.fn();
const mockConfigUpsert = jest.fn();
const mockHistoryCreate = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findMany: (...a: unknown[]) => mockUserFindMany(...a) },
    systemConfig: {
      upsert: (...a: unknown[]) => mockConfigUpsert(...a),
    },
    systemConfigHistory: {
      create: (...a: unknown[]) => mockHistoryCreate(...a),
    },
  },
}));

const mockGetPrice = jest.fn();
jest.mock('@/lib/offers/offer-config', () => ({
  __esModule: true,
  getOfferPriceUsd: () => mockGetPrice(),
}));

const mockFindRecipients = jest.fn();
const mockDispatch = jest.fn();
const mockListBatches = jest.fn();
jest.mock('@/lib/offers/dispatch', () => {
  class OfferCountMismatchError extends Error {
    constructor(
      readonly expected: number,
      readonly actual: number
    ) {
      super('mismatch');
    }
  }
  return {
    __esModule: true,
    OfferCountMismatchError,
    MAX_RECIPIENTS_PER_SEND: 500,
    findRecipients: (...a: unknown[]) => mockFindRecipients(...a),
    dispatchOffers: (...a: unknown[]) => mockDispatch(...a),
    listBatches: (...a: unknown[]) => mockListBatches(...a),
  };
});

import { NextRequest } from 'next/server';

import { GET, PATCH, POST } from '@/app/api/admin/private-offers/route';
import { AuthError } from '@/lib/auth/errors';
import { OfferCountMismatchError } from '@/lib/offers/dispatch';

function req(method: string, body?: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/admin/private-offers', {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe('/api/admin/private-offers', () => {
  const saved = process.env['PRIVATE_OFFER_ENABLED'];

  beforeEach(() => {
    jest.clearAllMocks();
    process.env['PRIVATE_OFFER_ENABLED'] = 'true';
    mockRequireAdmin.mockResolvedValue({
      user: { id: 'admin-1', email: 'admin@example.com' },
    });
    mockGetPrice.mockResolvedValue(20);
    mockListBatches.mockResolvedValue([]);
  });

  afterEach(() => {
    if (saved === undefined) delete process.env['PRIVATE_OFFER_ENABLED'];
    else process.env['PRIVATE_OFFER_ENABLED'] = saved;
  });

  it.each([
    ['GET', () => GET()],
    [
      'POST',
      () =>
        POST(req('POST', { action: 'preview', segment: 'TRIAL_CANCELLED' })),
    ],
    ['PATCH', () => PATCH(req('PATCH', { priceUsd: 20 }))],
  ])('%s refuses a non-admin with the auth status', async (_name, call) => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('Forbidden', 'FORBIDDEN', 403)
    );
    const response = await call();
    expect(response.status).toBe(403);
    expect(mockFindRecipients).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockConfigUpsert).not.toHaveBeenCalled();
  });

  it('GET reports the flag, the price and the history', async () => {
    const response = await GET();
    expect(await response.json()).toMatchObject({
      enabled: true,
      priceUsd: 20,
      validDays: { default: 7, min: 1, max: 30 },
      batches: [],
    });
  });

  it('POST is refused while the feature is off', async () => {
    delete process.env['PRIVATE_OFFER_ENABLED'];
    const response = await POST(
      req('POST', { action: 'preview', segment: 'TRIAL_CANCELLED' })
    );
    expect(response.status).toBe(503);
  });

  it('preview returns the count and masked addresses, never the full ones', async () => {
    mockFindRecipients.mockResolvedValue(['u1', 'u2']);
    mockUserFindMany.mockResolvedValue([
      { email: 'alice@example.com' },
      { email: null },
    ]);
    const response = await POST(
      req('POST', { action: 'preview', segment: 'TRIAL_CANCELLED' })
    );
    expect(await response.json()).toEqual({
      count: 2,
      sample: ['a***@example.com', '(no e-mail)'],
    });
  });

  it.each([
    [{ action: 'preview', segment: 'EVERYONE' }],
    [{ action: 'preview', segment: 'EMAILS' }],
    [{ action: 'preview', segment: 'EMAILS', emails: [1] }],
    [{ action: 'nope', segment: 'TRIAL_CANCELLED' }],
  ])('rejects the malformed request %j', async (body) => {
    const response = await POST(req('POST', body));
    expect(response.status).toBe(400);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('send needs the previewed count', async () => {
    const response = await POST(
      req('POST', { action: 'send', segment: 'TRIAL_CANCELLED' })
    );
    expect(response.status).toBe(400);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('send passes the admin, the echoed count and the validity to the dispatcher', async () => {
    mockDispatch.mockResolvedValue({
      batchId: 'b1',
      sent: 2,
      priceUsd: 20,
      expiresAt: new Date('2026-12-27T00:00:00Z'),
    });
    const response = await POST(
      req('POST', {
        action: 'send',
        segment: 'TRIAL_CANCELLED',
        expectedCount: 2,
        validDays: 5,
      })
    );
    expect(response.status).toBe(200);
    expect(mockDispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        adminId: 'admin-1',
        segment: 'TRIAL_CANCELLED',
        expectedCount: 2,
        validDays: 5,
      })
    );
    expect(await response.json()).toMatchObject({ success: true, sent: 2 });
  });

  it('send answers 409 when the live count has changed since the preview', async () => {
    mockDispatch.mockRejectedValue(new OfferCountMismatchError(5, 3));
    const response = await POST(
      req('POST', {
        action: 'send',
        segment: 'TRIAL_CANCELLED',
        expectedCount: 5,
      })
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ expected: 5, actual: 3 });
  });

  describe('PATCH (the price key)', () => {
    it('writes SystemConfig private_monthly_offer_price and a history row', async () => {
      const response = await PATCH(
        req('PATCH', { priceUsd: 24.999, reason: 'test' })
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: true, priceUsd: 25 });
      expect(mockConfigUpsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { key: 'private_monthly_offer_price' },
          update: { value: '25', updatedBy: 'admin-1' },
        })
      );
      expect(mockHistoryCreate).toHaveBeenCalledWith({
        data: {
          configKey: 'private_monthly_offer_price',
          oldValue: '20',
          newValue: '25',
          changedBy: 'admin@example.com',
          reason: 'test',
        },
      });
    });

    it('changes nothing when the price is the same', async () => {
      await PATCH(req('PATCH', { priceUsd: 20 }));
      expect(mockConfigUpsert).not.toHaveBeenCalled();
    });

    it.each([[0], [-5], ['abc'], [1001], [null]])(
      'rejects the price %p',
      async (priceUsd) => {
        const response = await PATCH(req('PATCH', { priceUsd }));
        expect(response.status).toBe(400);
        expect(mockConfigUpsert).not.toHaveBeenCalled();
      }
    );
  });
});
