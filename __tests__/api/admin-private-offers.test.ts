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
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findMany: (...a: unknown[]) => mockUserFindMany(...a) },
  },
}));

const mockGetPrice = jest.fn();
const mockGetMode = jest.fn();
const mockGetAutoDays = jest.fn();
const mockSave = jest.fn();
jest.mock('@/lib/offers/offer-config', () => ({
  ...jest.requireActual('@/lib/offers/offer-config'),
  getOfferPriceUsd: () => mockGetPrice(),
  getOfferSendMode: () => mockGetMode(),
  getAutoValidDays: () => mockGetAutoDays(),
  saveOfferSetting: (...a: unknown[]) => mockSave(...a),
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
    mockGetMode.mockResolvedValue('MANUAL');
    mockGetAutoDays.mockResolvedValue(7);
    mockSave.mockResolvedValue(true);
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
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('GET reports the flag, the settings, the next automatic run and the history', async () => {
    const response = await GET();
    const body = await response.json();
    expect(body).toMatchObject({
      enabled: true,
      priceUsd: 20,
      mode: 'MANUAL',
      auto: { days: [2, 17], validDays: 7, minValidDays: 1, maxValidDays: 14 },
      validDays: { default: 7, min: 1, max: 30 },
      batches: [],
    });
    // the next run is a 2nd or a 17th at 05:00 UTC, in the future
    const next = new Date(body.auto.nextRun);
    expect([2, 17]).toContain(next.getUTCDate());
    expect(next.getUTCHours()).toBe(5);
    expect(next.getTime()).toBeGreaterThan(Date.now());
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

  describe('send mode: manual or automatic, one way or the other', () => {
    const sendTrialCancelled = {
      action: 'send',
      segment: 'TRIAL_CANCELLED',
      expectedCount: 2,
    };

    it('while AUTO is on, the by-hand send to the cancelled-trial group is refused (409 AUTO_MODE)', async () => {
      mockGetMode.mockResolvedValue('AUTO');
      const response = await POST(req('POST', sendTrialCancelled));
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ code: 'AUTO_MODE' });
      expect(mockDispatch).not.toHaveBeenCalled();
    });

    it('while AUTO is on, a preview of the group is still allowed', async () => {
      mockGetMode.mockResolvedValue('AUTO');
      mockFindRecipients.mockResolvedValue(['u1']);
      mockUserFindMany.mockResolvedValue([{ email: 'bob@example.com' }]);
      const response = await POST(
        req('POST', { action: 'preview', segment: 'TRIAL_CANCELLED' })
      );
      expect(response.status).toBe(200);
      expect((await response.json()).count).toBe(1);
    });

    it('while AUTO is on, a send to named accounts still works (a test or goodwill offer)', async () => {
      mockGetMode.mockResolvedValue('AUTO');
      mockDispatch.mockResolvedValue({
        batchId: 'b2',
        sent: 1,
        priceUsd: 20,
        expiresAt: new Date('2026-12-27T00:00:00Z'),
      });
      const response = await POST(
        req('POST', {
          action: 'send',
          segment: 'EMAILS',
          emails: ['tester@example.com'],
          expectedCount: 1,
        })
      );
      expect(response.status).toBe(200);
      expect(mockDispatch).toHaveBeenCalled();
    });

    it('in MANUAL the send to the cancelled-trial group goes through', async () => {
      mockDispatch.mockResolvedValue({
        batchId: 'b3',
        sent: 2,
        priceUsd: 20,
        expiresAt: new Date('2026-12-27T00:00:00Z'),
      });
      const response = await POST(req('POST', sendTrialCancelled));
      expect(response.status).toBe(200);
    });
  });

  describe('PATCH (the settings)', () => {
    const admin = { id: 'admin-1', email: 'admin@example.com' };

    it('saves the price under private_monthly_offer_price, rounded to cents', async () => {
      const response = await PATCH(
        req('PATCH', { priceUsd: 24.999, reason: 'test' })
      );
      expect(response.status).toBe(200);
      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(mockSave).toHaveBeenCalledWith(
        'private_monthly_offer_price',
        '20',
        '25',
        expect.objectContaining({ valueType: 'number' }),
        admin,
        'test'
      );
    });

    it('saves the send mode under private_offer_send_mode', async () => {
      await PATCH(req('PATCH', { mode: 'AUTO' }));
      expect(mockSave).toHaveBeenCalledWith(
        'private_offer_send_mode',
        'MANUAL',
        'AUTO',
        expect.objectContaining({ valueType: 'string' }),
        admin,
        undefined
      );
    });

    it('saves the automatic validity under private_offer_auto_valid_days', async () => {
      await PATCH(req('PATCH', { autoValidDays: 10 }));
      expect(mockSave).toHaveBeenCalledWith(
        'private_offer_auto_valid_days',
        '7',
        '10',
        expect.objectContaining({ valueType: 'number' }),
        admin,
        undefined
      );
    });

    it('saves several settings in one request', async () => {
      await PATCH(
        req('PATCH', { mode: 'AUTO', autoValidDays: 5, priceUsd: 18 })
      );
      expect(mockSave).toHaveBeenCalledTimes(3);
    });

    it.each([
      [{ priceUsd: 0 }],
      [{ priceUsd: -5 }],
      [{ priceUsd: 'abc' }],
      [{ priceUsd: 1001 }],
      [{ priceUsd: null }],
      [{ mode: 'SOMETIMES' }],
      [{ mode: null }],
      [{ autoValidDays: 0 }],
      [{ autoValidDays: 15 }],
      [{ autoValidDays: 2.5 }],
      [{ autoValidDays: 'x' }],
      [{}],
      [{ reason: 'nothing else' }],
    ])('rejects %j and saves nothing', async (body) => {
      const response = await PATCH(req('PATCH', body));
      expect(response.status).toBe(400);
      expect(mockSave).not.toHaveBeenCalled();
    });
  });
});
