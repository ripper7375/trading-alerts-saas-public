/**
 * @jest-environment node
 */

/**
 * UB-7c3a: every place where the web app refuses a signed-in account for its rate reports it, once,
 * for the account; an accepted request, and a refusal made elsewhere, report nothing.
 */

jest.mock('server-only', () => ({}));

const mockReport = jest.fn();
jest.mock('@/lib/security/user-ban/rate-refusal', () => ({
  reportRateRefusal: (...a: unknown[]) => mockReport(...a),
}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));

const mockCheckRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockCheckRateLimit(...a),
}));

const mockForward = jest.fn();
jest.mock('@/lib/money-service/write-routes', () => {
  class MoneyServiceError extends Error {
    constructor(
      public readonly status: number,
      public readonly body: unknown
    ) {
      super('money-service');
    }
  }
  return {
    MoneyServiceError,
    forwardWriteRequestToMoneyService: (...a: unknown[]) => mockForward(...a),
  };
});

jest.mock('@/lib/remittance/proof', () => ({
  ProofError: class ProofError extends Error {},
  createUploadIntent: async () => ({}),
  commitProof: async () => ({}),
}));
jest.mock('@/lib/money-service/routes', () => ({
  getMoneyServiceToken: async () => 'token',
}));

jest.mock('@/lib/csrf', () => ({
  validateOrigin: async () => true,
  csrfErrorResponse: () => new Response('{}', { status: 403 }),
}));
jest.mock('@/lib/email/email', () => ({
  sendEmail: async () => ({ success: true }),
}));
jest.mock('@/lib/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('@/lib/billing/pro-countdown/read', () => ({
  isProCountdownEnabled: () => true,
  readProCountdownSnapshot: async () => ({ state: 'ACTIVE' }),
  PRO_COUNTDOWN_RATE_LIMIT: {
    limit: 30,
    windowSeconds: 60,
    prefix: 'ratelimit:pro-countdown',
  },
}));
jest.mock('@/lib/affiliate/db', () => ({ getDiscountPercent: async () => 10 }));
jest.mock('@/lib/security/user-ban/guess-signal', () => ({
  reportCodeGuess: jest.fn(),
}));
jest.mock('@/lib/security/user-ban/object-signal', () => ({
  reportObjectRefusal: jest.fn(),
}));
jest.mock('@/lib/security/turnstile', () => ({
  TURNSTILE_FAILED_CODE: 'TURNSTILE_FAILED',
  verifyTurnstile: async () => ({ ok: false }),
}));

const mockPending = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    affiliateCode: { findFirst: async () => null },
    resellerApplicationUpload: {
      count: (...a: unknown[]) => mockPending(...a),
    },
  },
}));
jest.mock('@/lib/storage/r2', () => ({
  putPrivateObject: jest.fn(),
  deleteObject: jest.fn(),
}));
jest.mock('@/lib/reseller/application-ops', () => ({
  ...jest.requireActual('@/lib/reseller/application-ops'),
  requireApplicant: async () => ({ userId: 'user-1' }),
}));

import { NextRequest } from 'next/server';

import * as discount from '@/app/api/payments/dlocal/validate-discount/route';
import * as lateProof from '@/app/api/remittance/orders/[reference]/late-proof/route';
import * as proof from '@/app/api/remittance/orders/[reference]/proof/route';
import * as uploadUrl from '@/app/api/remittance/orders/[reference]/proof-upload-url/route';
import * as orders from '@/app/api/remittance/orders/route';
import * as documents from '@/app/api/reseller/apply/documents/route';
import * as apply from '@/app/api/reseller/apply/route';
import * as support from '@/app/api/support/contact/route';
import * as countdown from '@/app/api/usage/pro-countdown/route';
import { MoneyServiceError } from '@/lib/money-service/write-routes';
import { enforcePortalRateLimit } from '@/lib/reseller/portal-api';

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost/api/x', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

const over = { success: false, limit: 1, remaining: 0, reset: 0 };
const under = { success: true, limit: 1, remaining: 1, reset: 0 };

const order = {
  params: Promise.resolve({ reference: 'RMT-PH-20270102-ABCD1234' }),
};

const ROUTES: Array<[string, () => Promise<Response>]> = [
  [
    'the support form',
    () => support.POST(post({ category: 'Other', message: 'Hello' })),
  ],
  ['the PRO countdown', () => countdown.GET()],
  [
    'the discount-code check',
    () => discount.POST(post({ code: 'good10', planType: 'MONTHLY' })),
  ],
  ['a remittance order', () => orders.POST(post({ countryCode: 'PH' }))],
  ['a proof upload URL', () => uploadUrl.POST(post({}), order)],
  ['a payment proof', () => proof.POST(post({}), order)],
  ['a late payment proof', () => lateProof.POST(post({}), order)],
];

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockSession.mockResolvedValue({
    user: { id: 'user-1', email: 'trader@example.com', role: 'USER' },
  });
  mockCheckRateLimit.mockResolvedValue(under);
  mockForward.mockResolvedValue({});
  mockPending.mockResolvedValue(0);
});

describe.each(ROUTES)('%s', (_name, call) => {
  it('reports the account it refuses for its rate', async () => {
    mockCheckRateLimit.mockResolvedValue(over);

    expect((await call()).status).toBe(429);
    expect(mockReport).toHaveBeenCalledTimes(1);
    expect(mockReport).toHaveBeenCalledWith('user-1');
  });

  it('reports nothing for a request within the limit', async () => {
    expect((await call()).status).not.toBe(429);
    expect(mockReport).not.toHaveBeenCalled();
  });

  it('reports nothing for a visitor who is not signed in', async () => {
    mockSession.mockResolvedValue(null);
    mockCheckRateLimit.mockResolvedValue(over);

    expect((await call()).status).toBe(401);
    expect(mockReport).not.toHaveBeenCalled();
  });
});

describe('a refusal money-service made', () => {
  it('is passed on and not counted again', async () => {
    mockForward.mockRejectedValue(
      new MoneyServiceError(429, { code: 'TOO_MANY' })
    );

    const response = await orders.POST(post({ countryCode: 'PH' }));

    expect(response.status).toBe(429);
    expect(mockReport).not.toHaveBeenCalled();
  });
});

describe('the reseller portal limit', () => {
  const budget = { prefix: 'reseller:test', limit: 1, windowSeconds: 60 };
  beforeEach(() => mockCheckRateLimit.mockResolvedValue(over));

  it('reports the account it refuses', async () => {
    await expect(
      enforcePortalRateLimit('user-1', budget)
    ).rejects.toMatchObject({ status: 429 });
    expect(mockReport.mock.calls).toEqual([['user-1']]);
  });

  it('reports the account named for a budget counted by something else', async () => {
    await expect(
      enforcePortalRateLimit('203.0.113.7', budget, 'user-1')
    ).rejects.toMatchObject({ status: 429 });
    expect(mockReport.mock.calls).toEqual([['user-1']]);
  });

  it('reports nothing where the caller reports it itself', async () => {
    await expect(
      enforcePortalRateLimit('user-1', budget, null)
    ).rejects.toMatchObject({ status: 429 });
    expect(mockReport).not.toHaveBeenCalled();
  });

  it('reports nothing within the limit, or without the limiter', async () => {
    mockCheckRateLimit.mockResolvedValue(under);
    await enforcePortalRateLimit('user-1', budget);
    mockCheckRateLimit.mockRejectedValue(new Error('no redis'));
    await expect(
      enforcePortalRateLimit('user-1', budget)
    ).rejects.toMatchObject({ status: 503 });
    expect(mockReport).not.toHaveBeenCalled();
  });

  it('names the applicant for the budget of an address', async () => {
    mockCheckRateLimit.mockResolvedValueOnce(under).mockResolvedValueOnce(over);

    const response = await apply.POST(
      post({}, { 'x-forwarded-for': '203.0.113.7' })
    );

    expect(response.status).toBe(429);
    expect(mockCheckRateLimit).toHaveBeenLastCalledWith(
      '203.0.113.7',
      expect.anything()
    );
    expect(mockReport.mock.calls).toEqual([['user-1']]);
  });
});

describe('the cap on waiting application uploads', () => {
  const upload = () => {
    const form = new FormData();
    form.set('document', 'id');
    form.set(
      'file',
      new Blob([
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
      ]),
      'id.png'
    );
    return documents.POST(
      new NextRequest('http://localhost/api/reseller/apply/documents', {
        method: 'POST',
        body: form,
      })
    );
  };

  it('reports the account it refuses', async () => {
    mockPending.mockResolvedValue(1_000);

    const response = await upload();

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: 'TOO_MANY_UPLOADS' });
    expect(mockReport.mock.calls).toEqual([['user-1']]);
  });
});
