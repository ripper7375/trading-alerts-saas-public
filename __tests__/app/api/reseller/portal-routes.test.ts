/**
 * @jest-environment node
 */

/**
 * The self-serve reseller routes (Milestone 5), behaviour: `requireReseller()` first, the reseller
 * from the session only, validated bodies, no local fallback, a Stripe-only checkout URL, the
 * admin-only video actions unreachable, ownership passed to the bonus claim.
 */

jest.mock('server-only', () => ({}));

const mockRequireReseller = jest.fn();
jest.mock('@/lib/reseller/guard', () => ({
  requireReseller: () => mockRequireReseller(),
}));
const mockRate = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockRate(...a),
}));
const mockForward = jest.fn();
jest.mock('@/lib/money-service/write-routes', () => {
  class MoneyServiceError extends Error {
    constructor(
      public status: number,
      public body: Record<string, unknown>
    ) {
      super('money');
    }
  }
  return {
    MoneyServiceError,
    forwardWriteRequestToMoneyService: (...a: unknown[]) => mockForward(...a),
  };
});
const mockSubmitVideo = jest.fn();
const mockPatchVideo = jest.fn();
jest.mock('@/lib/reseller/video-ops', () => ({
  submitVideo: (...a: unknown[]) => mockSubmitVideo(...a),
  patchVideo: (...a: unknown[]) => mockPatchVideo(...a),
}));
const mockReportSold = jest.fn();
jest.mock('@/lib/reseller/inventory-ops', () => ({
  reportCodesSold: (...a: unknown[]) => mockReportSold(...a),
}));
const mockSubmitClaim = jest.fn();
jest.mock('@/lib/reseller/bonus-ops', () => ({
  submitBonusClaim: (...a: unknown[]) => mockSubmitClaim(...a),
  claimOpensAt: () => new Date(),
}));
const mockReportUpload = jest.fn();
jest.mock('@/lib/security/user-ban/upload-signal', () => ({
  reportUpload: (...a: unknown[]) => mockReportUpload(...a),
}));
const mockCardSwitch = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  isResellerStripeCheckoutEnabled: () => mockCardSwitch(),
  ResellerPricingUnsetError: class extends Error {},
  resellerPricingUnsetBody: () => ({}),
}));
const mockSubmitUsdt = jest.fn();
jest.mock('@/lib/reseller/settlement-ops', () => ({
  submitUsdtSettlement: (...a: unknown[]) => mockSubmitUsdt(...a),
}));
const mockDashboard = jest.fn();
jest.mock('@/lib/reseller/portal-ops', () => ({
  buildResellerDashboard: (...a: unknown[]) => mockDashboard(...a),
  serializePortalClaim: (c: unknown) => c,
}));

import { NextRequest } from 'next/server';

import { GET as dashboardGET } from '@/app/api/reseller/dashboard/route';
import { POST as reportSoldPOST } from '@/app/api/reseller/codes/report-sold/route';
import { POST as checkoutPOST } from '@/app/api/reseller/settlements/stripe-checkout/route';
import { POST as usdtPOST } from '@/app/api/reseller/settlements/usdt-submit/route';
import { POST as claimPOST } from '@/app/api/reseller/videos/[videoId]/bonus-claim/route';
import { POST as videosPOST } from '@/app/api/reseller/videos/route';
import { AuthError } from '@/lib/auth/errors';
import { MoneyServiceError } from '@/lib/money-service/write-routes';

const context = {
  session: { user: { id: 'u1' } },
  reseller: { id: 'rs1', status: 'ACTIVE' },
};
const json = (
  url: string,
  body: unknown,
  headers: Record<string, string> = {}
) =>
  new NextRequest(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockRequireReseller.mockResolvedValue(context);
  mockCardSwitch.mockResolvedValue(true);
  mockRate.mockResolvedValue({
    success: true,
    limit: 10,
    remaining: 9,
    reset: 1,
  });
});
afterEach(() => jest.restoreAllMocks());

describe('every route refuses before doing anything when the guard refuses', () => {
  it.each([
    [401, 'UNAUTHORIZED'],
    [404, 'NOT_FOUND'],
    [403, 'RESELLER_NOT_ACTIVE'],
  ])(
    'answers %s %s with no-store and touches nothing',
    async (status, code) => {
      mockRequireReseller.mockRejectedValue(new AuthError('x', code, status));
      const params = Promise.resolve({ videoId: 'v1' });
      const responses = [
        await dashboardGET(),
        await checkoutPOST(
          json('/api/reseller/settlements/stripe-checkout', { codeIds: ['c1'] })
        ),
        await videosPOST(json('/api/reseller/videos', {})),
        await usdtPOST(json('/api/reseller/settlements/usdt-submit', {})),
        await reportSoldPOST(
          json('/api/reseller/codes/report-sold', { codeIds: ['c1'] })
        ),
        await claimPOST(json('/api/reseller/videos/v1/bonus-claim', {}), {
          params,
        }),
      ];
      for (const response of responses) {
        expect(response.status).toBe(status);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect((await response.json()).code).toBe(code);
      }
      expect(mockForward).not.toHaveBeenCalled();
      expect(mockSubmitVideo).not.toHaveBeenCalled();
      expect(mockSubmitClaim).not.toHaveBeenCalled();
      expect(mockReportSold).not.toHaveBeenCalled();
      expect(mockDashboard).not.toHaveBeenCalled();
      expect(mockSubmitUsdt).not.toHaveBeenCalled();
    }
  );
});

describe('the card checkout switch (Milestone 6a)', () => {
  it('answers 403 STRIPE_CHECKOUT_DISABLED while it is off: nothing forwarded, no budget spent', async () => {
    mockCardSwitch.mockResolvedValue(false);

    const response = await checkoutPOST(
      json('/api/reseller/settlements/stripe-checkout', { codeIds: ['c1'] })
    );

    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect((await response.json()).code).toBe('STRIPE_CHECKOUT_DISABLED');
    expect(mockForward).not.toHaveBeenCalled();
    expect(mockRate).not.toHaveBeenCalled();
  });
});

describe('POST /api/reseller/settlements/usdt-submit (Milestone 6a)', () => {
  const url = '/api/reseller/settlements/usdt-submit';
  const txid = 'AB'.repeat(32);
  const wallet = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
  const created = {
    id: 'set1',
    reference: 'RS23456789AB',
    totalAmountUsd: '16.00',
    cutoffBatchDate: '2026-12-21T03:00:00.000Z',
    needsReviewReason: null,
  };

  it('passes a lower-cased TXID and the SESSION reseller down, and answers the batch', async () => {
    mockSubmitUsdt.mockResolvedValue(created);

    const response = await usdtPOST(
      json(url, { codeIds: ['c1', 'c2'], txid, sourceAddress: wallet })
    );

    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      settlementId: 'set1',
      reference: 'RS23456789AB',
      totalUsd: '16.00',
      cutoffBatchDate: '2026-12-21T03:00:00.000Z',
      warnings: [],
    });
    expect(mockSubmitUsdt).toHaveBeenCalledWith({
      resellerId: 'rs1',
      actorId: 'u1',
      codeIds: ['c1', 'c2'],
      txid: txid.toLowerCase(),
      sourceAddress: wallet,
      ipAddress: null,
    });
  });

  it('returns the SOURCE_WALLET_MISMATCH warning', async () => {
    mockSubmitUsdt.mockResolvedValue({
      ...created,
      needsReviewReason: 'SOURCE_WALLET_MISMATCH',
    });

    const response = await usdtPOST(json(url, { codeIds: ['c1'], txid }));

    expect((await response.json()).warnings).toEqual([
      'SOURCE_WALLET_MISMATCH',
    ]);
  });

  it.each([
    [{ codeIds: ['c1'] }],
    [{ codeIds: ['c1'], txid: 'abc' }],
    [{ codeIds: ['c1'], txid: `0x${'a'.repeat(64)}` }],
    [{ codeIds: ['c1'], txid, sourceAddress: '0xabc' }],
    [{ codeIds: [], txid }],
    [{ codeIds: ['c1', 'c1'], txid }],
    [{ codeIds: ['c1'], txid, resellerId: 'rs-other' }],
    [{ codeIds: ['c1'], txid, totalAmountUsd: '0.01' }],
    [{ codeIds: ['c1'], txid, remittedAt: 'yesterday' }],
  ])('refuses the body %j with 400 and writes nothing', async (body) => {
    const response = await usdtPOST(json(url, body));

    expect(response.status).toBe(400);
    expect(mockSubmitUsdt).not.toHaveBeenCalled();
  });

  it('is rate limited before anything is written', async () => {
    mockRate.mockResolvedValueOnce({
      success: false,
      limit: 10,
      remaining: 0,
      reset: 5,
    });

    const response = await usdtPOST(json(url, { codeIds: ['c1'], txid }));

    expect(response.status).toBe(429);
    expect(mockSubmitUsdt).not.toHaveBeenCalled();
  });
});

describe('POST /api/reseller/codes/report-sold', () => {
  const url = '/api/reseller/codes/report-sold';
  const reported = {
    reported: 2,
    soldReportedAt: '2026-12-17T09:00:00.000Z',
    sequenceLabels: ['TON-001', 'TON-002'],
  };

  it('reports the codes for the SESSION reseller, as the reseller, and is never cached', async () => {
    mockReportSold.mockResolvedValue(reported);

    const response = await reportSoldPOST(
      json(url, { codeIds: ['c1', 'c2'], soldAt: '2026-12-16T08:30:00.000Z' })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual(reported);
    expect(mockReportSold).toHaveBeenCalledWith({
      resellerId: 'rs1',
      codeIds: ['c1', 'c2'],
      soldAt: new Date('2026-12-16T08:30:00.000Z'),
      actorId: 'u1',
      actorRole: 'RESELLER',
      ipAddress: null,
    });
  });

  it('defaults the collection time to now (no soldAt is passed down)', async () => {
    mockReportSold.mockResolvedValue(reported);

    await reportSoldPOST(json(url, { codeIds: ['c1'] }));

    expect(mockReportSold.mock.calls[0]![0]).not.toHaveProperty('soldAt');
  });

  it.each([
    [{ codeIds: ['c1'], resellerId: 'rs-other' }],
    [{ codeIds: ['c1'], actorRole: 'ADMIN' }],
    [{ codeIds: [] }],
    [{ codeIds: ['c1', 'c1'] }],
    [{ codeIds: ['c1'], soldAt: '' }],
    [{ codeIds: ['c1'], soldAt: 'not a date' }],
    [{ codeIds: Array.from({ length: 51 }, (_, i) => `c${i}`) }],
    [{}],
  ])('refuses the body %j with 400 and reports nothing', async (body) => {
    const response = await reportSoldPOST(json(url, body));

    expect(response.status).toBe(400);
    expect(mockReportSold).not.toHaveBeenCalled();
  });

  it('answers 404 for a code of another reseller and 409 for a duplicate or non-pending code', async () => {
    const { AdminApiError } = jest.requireActual('@/lib/reseller/admin-api');
    mockReportSold.mockRejectedValueOnce(
      new AdminApiError(404, 'NOT_FOUND', 'Code not found')
    );
    const other = await reportSoldPOST(
      json(url, { codeIds: ['c-of-another'] })
    );
    expect(other.status).toBe(404);
    expect(mockReportSold.mock.calls[0]![0].resellerId).toBe('rs1');

    mockReportSold.mockRejectedValueOnce(
      new AdminApiError(409, 'ALREADY_REPORTED', 'Already reported')
    );
    const duplicate = await reportSoldPOST(json(url, { codeIds: ['c1'] }));
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).code).toBe('ALREADY_REPORTED');

    mockReportSold.mockRejectedValueOnce(
      new AdminApiError(409, 'INVALID_STATE', 'Only unpaid codes')
    );
    expect((await reportSoldPOST(json(url, { codeIds: ['c1'] }))).status).toBe(
      409
    );
  });

  it('is rate limited (429) and fails closed (503) before anything is reported', async () => {
    mockRate.mockResolvedValueOnce({
      success: false,
      limit: 30,
      remaining: 0,
      reset: 5,
    });
    expect((await reportSoldPOST(json(url, { codeIds: ['c1'] }))).status).toBe(
      429
    );
    mockRate.mockRejectedValueOnce(new Error('redis down'));
    expect((await reportSoldPOST(json(url, { codeIds: ['c1'] }))).status).toBe(
      503
    );
    expect(mockReportSold).not.toHaveBeenCalled();
  });
});

describe('GET /api/reseller/dashboard', () => {
  it('builds the dashboard for the guard context and is never cached', async () => {
    mockDashboard.mockResolvedValue({ inventory: {} });

    const response = await dashboardGET();

    expect(mockDashboard).toHaveBeenCalledWith(context);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('POST /api/reseller/settlements/stripe-checkout', () => {
  const url = '/api/reseller/settlements/stripe-checkout';
  const ok = {
    checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
    settlementId: 'set1',
    reference: 'RS23456789AB',
  };

  it('forwards ONLY the validated codeIds to money-service and returns the Stripe URL', async () => {
    mockForward.mockResolvedValue(ok);

    const response = await checkoutPOST(
      json(url, { codeIds: ['c1', 'c2'] }, { 'idempotency-key': 'k1' })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(ok);
    const [forwarded, path] = mockForward.mock.calls[0]!;
    expect(path).toBe('/v1/reseller/stripe-checkout');
    expect(await (forwarded as NextRequest).json()).toEqual({
      codeIds: ['c1', 'c2'],
    });
    expect((forwarded as NextRequest).headers.get('idempotency-key')).toBe(
      'k1'
    );
  });

  it.each([
    [{ codeIds: ['c1'], resellerId: 'rs-other' }],
    [{ codeIds: ['c1'], successUrl: 'https://evil.example' }],
    [{ codeIds: ['c1'], cancelUrl: 'https://evil.example' }],
    [{ codeIds: [] }],
    [{ codeIds: ['c1', 'c1'] }],
    [{}],
  ])('refuses the body %j with 400 and forwards nothing', async (body) => {
    const response = await checkoutPOST(json(url, body));

    expect(response.status).toBe(400);
    expect(mockForward).not.toHaveBeenCalled();
  });

  it('refuses a checkout URL that is not on stripe.com (no open redirect, even from our own service)', async () => {
    mockForward.mockResolvedValue({
      ...ok,
      checkoutUrl: 'https://evil.example/pay',
    });

    const response = await checkoutPOST(json(url, { codeIds: ['c1'] }));

    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain('evil.example');
  });

  it("passes money-service's refusal through and has no local fallback", async () => {
    mockForward.mockRejectedValue(
      new MoneyServiceError(409, { error: 'x', code: 'CODES_NOT_AVAILABLE' })
    );

    const response = await checkoutPOST(json(url, { codeIds: ['c1'] }));

    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe('CODES_NOT_AVAILABLE');
  });

  it('is rate limited (429) before anything is forwarded, and fails closed when the limiter is down', async () => {
    mockRate.mockResolvedValueOnce({
      success: false,
      limit: 10,
      remaining: 0,
      reset: 5,
    });
    expect((await checkoutPOST(json(url, { codeIds: ['c1'] }))).status).toBe(
      429
    );

    mockRate.mockRejectedValueOnce(new Error('redis down'));
    expect((await checkoutPOST(json(url, { codeIds: ['c1'] }))).status).toBe(
      503
    );
    expect(mockForward).not.toHaveBeenCalled();
  });
});

describe('POST /api/reseller/videos', () => {
  const url = '/api/reseller/videos';
  const draft = {
    platform: 'TIKTOK',
    title: 'Clip',
    draftUrl: 'https://x.test/draft',
  };

  it('submits a draft for the SESSION reseller, signed as the reseller', async () => {
    mockSubmitVideo.mockResolvedValue({ id: 'v1' });

    const response = await videosPOST(json(url, draft));

    expect(response.status).toBe(201);
    expect(mockSubmitVideo).toHaveBeenCalledWith(
      'rs1',
      draft,
      'u1',
      null,
      'RESELLER'
    );
  });

  it('refuses an http:// draft link and a client-supplied resellerId', async () => {
    expect(
      (await videosPOST(json(url, { ...draft, draftUrl: 'http://x.test/d' })))
        .status
    ).toBe(400);
    expect(
      (await videosPOST(json(url, { ...draft, resellerId: 'rs-other' }))).status
    ).toBe(400);
    expect(mockSubmitVideo).not.toHaveBeenCalled();
  });

  it('publish and set_ad_codes go to patchVideo as the reseller', async () => {
    mockPatchVideo.mockResolvedValue({ id: 'v1' });
    const publish = {
      action: 'publish',
      videoId: 'v1',
      publishedUrl: 'https://x.test/p',
      publishedAt: '2026-12-10T10:00:00.000Z',
    };

    expect((await videosPOST(json(url, publish))).status).toBe(200);
    expect(mockPatchVideo).toHaveBeenCalledWith(
      'rs1',
      expect.objectContaining({ action: 'publish', videoId: 'v1' }),
      'u1',
      null,
      'RESELLER'
    );

    const ads = {
      action: 'set_ad_codes',
      videoId: 'v1',
      sparkAdsAuthCode: 'SPARK-SECRET-1',
      sparkAdsExpiresAt: '2027-01-10T00:00:00.000Z',
    };
    const response = await videosPOST(json(url, ads));
    expect(response.status).toBe(200);
    // the code is never echoed back
    expect(JSON.stringify(await response.json())).not.toContain(
      'SPARK-SECRET-1'
    );
  });

  it.each(['review', 'strike', 'reveal', 'anything'])(
    'the admin-only action "%s" is unreachable from the portal',
    async (action) => {
      const response = await videosPOST(
        json(url, {
          action,
          videoId: 'v1',
          decision: 'APPROVE',
          reason: 'long enough reason',
        })
      );

      expect(response.status).toBe(400);
      expect(mockPatchVideo).not.toHaveBeenCalled();
      expect(mockSubmitVideo).not.toHaveBeenCalled();
    }
  );

  it('a video that belongs to another reseller answers 404 (ownership is enforced by the id from the session)', async () => {
    const { AdminApiError } = jest.requireActual('@/lib/reseller/admin-api');
    mockPatchVideo.mockRejectedValue(
      new AdminApiError(404, 'NOT_FOUND', 'Video not found')
    );

    const response = await videosPOST(
      json(url, {
        action: 'publish',
        videoId: 'v-of-another-reseller',
        publishedUrl: 'https://x.test/p',
        publishedAt: '2026-12-10T10:00:00.000Z',
      })
    );

    expect(response.status).toBe(404);
    expect(mockPatchVideo.mock.calls[0]![0]).toBe('rs1');
  });
});

describe('POST /api/reseller/videos/[videoId]/bonus-claim', () => {
  it('passes the session reseller as the owner, signs as RESELLER, and returns the claim', async () => {
    mockSubmitClaim.mockResolvedValue({ id: 'cl1', status: 'SUBMITTED' });
    const form = new FormData();
    form.set('reportedOrganicViews', '5000');
    form.set('analyticsCapturedAt', '2026-12-10T10:00:00.000Z');
    form.set(
      'file',
      new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      's.png'
    );

    const response = await claimPOST(
      new NextRequest('http://localhost/api/reseller/videos/v1/bonus-claim', {
        method: 'POST',
        body: form,
      }),
      { params: Promise.resolve({ videoId: 'v1' }) }
    );

    expect(response.status).toBe(201);
    const args = mockSubmitClaim.mock.calls[0]!;
    expect(args[0]).toBe('v1');
    expect(args[3]).toBe('u1');
    expect(args[5]).toEqual({ role: 'RESELLER', resellerId: 'rs1' });
    expect(mockReportUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        file: {
          bytes: new Uint8Array([1, 2, 3]),
          name: 's.png',
          type: 'image/png',
        },
      })
    );
  });

  it('requires multipart', async () => {
    const response = await claimPOST(
      json('/api/reseller/videos/v1/bonus-claim', {}),
      { params: Promise.resolve({ videoId: 'v1' }) }
    );
    expect(response.status).toBe(400);
    expect(mockSubmitClaim).not.toHaveBeenCalled();
  });
});
