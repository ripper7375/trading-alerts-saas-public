/**
 * @jest-environment node
 */

/**
 * The web routes of Milestone 4a: the customer order routes (origin, per-address limit, reference
 * shape, refusal report), the agent desk routes, and the public country list. Money work stays in
 * money-service: there is no local fallback.
 */

jest.mock('server-only', () => ({}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));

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

const mockValidateOrigin = jest.fn();
jest.mock('@/lib/csrf', () => ({
  validateOrigin: (...a: unknown[]) => mockValidateOrigin(...a),
  csrfErrorResponse: () => new Response('{}', { status: 403 }),
}));

const mockCheckRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockCheckRateLimit(...a),
}));

const mockRefusal = jest.fn();
jest.mock('@/lib/security/user-ban/object-signal', () => ({
  reportObjectRefusal: (...a: unknown[]) => mockRefusal(...a),
}));

const mockPrisma = {
  systemConfig: { findMany: jest.fn() },
  remittanceCountryConfig: { findMany: jest.fn() },
  remittanceAgent: { findMany: jest.fn() },
};
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return mockPrisma;
  },
}));

import { NextRequest } from 'next/server';

import * as availability from '@/app/api/remittance/agent/availability/route';
import * as queue from '@/app/api/remittance/agent/queue/route';
import * as wallet from '@/app/api/remittance/agent/wallet/route';
import * as countries from '@/app/api/remittance/countries/route';
import * as orderRoute from '@/app/api/remittance/orders/[reference]/route';
import * as orders from '@/app/api/remittance/orders/route';
import { MoneyServiceError } from '@/lib/money-service/write-routes';
import { rateLimitAddress } from '@/lib/remittance/order-limit';

const REFERENCE = 'RMT-PH-20270102-ABCD2345';

const request = (method = 'GET', headers: Record<string, string> = {}) =>
  new NextRequest('http://localhost/api/remittance/x', {
    method,
    headers,
    ...(method === 'GET' ? {} : { body: '{"countryCode":"PH"}' }),
  });
const params = (reference: string) => ({
  params: Promise.resolve({ reference }),
});
const forwarded = () => {
  const [, path, options] = mockForward.mock.calls[0]!;
  return { path, method: (options as { method: string }).method };
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockSession.mockResolvedValue({ user: { id: 'user-1', role: 'USER' } });
  mockForward.mockResolvedValue({ reference: REFERENCE });
  mockValidateOrigin.mockResolvedValue(true);
  mockCheckRateLimit.mockResolvedValue({ success: true });
});

describe('signed out', () => {
  it.each([
    ['POST orders', () => orders.POST(request('POST'))],
    ['GET order', () => orderRoute.GET(request(), params(REFERENCE))],
    ['GET availability', () => availability.GET(request())],
    ['POST availability', () => availability.POST(request('POST'))],
    ['GET queue', () => queue.GET(request())],
    ['GET wallet', () => wallet.GET(request())],
  ])('%s answers 401 and forwards nothing', async (_name, call) => {
    mockSession.mockResolvedValue(null);

    expect((await call()).status).toBe(401);
    expect(mockForward).not.toHaveBeenCalled();
  });
});

describe('POST /api/remittance/orders', () => {
  it('forwards to money-service, counting the caller by address, never cached', async () => {
    const response = await orders.POST(
      request('POST', { 'x-real-ip': '203.0.113.9' })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(forwarded()).toEqual({
      path: '/v1/remittance/orders',
      method: 'POST',
    });
    expect(mockCheckRateLimit).toHaveBeenCalledWith('203.0.113.9', {
      limit: 20,
      windowSeconds: 3600,
      prefix: 'ratelimit:remittance-order-ip',
    });
  });

  it('refuses another origin', async () => {
    mockValidateOrigin.mockResolvedValue(false);

    expect((await orders.POST(request('POST'))).status).toBe(403);
    expect(mockForward).not.toHaveBeenCalled();
  });

  it('answers 429 over the limit', async () => {
    mockCheckRateLimit.mockResolvedValue({ success: false });

    const response = await orders.POST(request('POST'));

    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({
      code: 'REMITTANCE_ORDER_RATE_LIMITED',
    });
    expect(mockForward).not.toHaveBeenCalled();
  });

  it('opens nothing while the counter cannot be read', async () => {
    mockCheckRateLimit.mockRejectedValue(new Error('redis down'));

    const response = await orders.POST(request('POST'));

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      code: 'RATE_LIMIT_UNAVAILABLE',
    });
    expect(mockForward).not.toHaveBeenCalled();
  });

  it("passes money-service's refusal through", async () => {
    mockForward.mockRejectedValue(
      new MoneyServiceError(409, { code: 'ORDER_IN_REVIEW' })
    );

    const response = await orders.POST(request('POST'));

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ code: 'ORDER_IN_REVIEW' });
  });

  it.each([
    ['203.0.113.9', '203.0.113.9'],
    ['2001:db8:abcd:12:aaaa:bbbb:cccc:dddd', '2001:db8:abcd:12::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['::ffff:203.0.113.9', '203.0.113.9'],
  ])('counts %s as %s', (ip, key) => {
    expect(rateLimitAddress(ip)).toBe(key);
  });

  it('counts an unknown address in one bucket', () => {
    expect(rateLimitAddress(null)).toBe('unknown');
  });
});

describe('GET /api/remittance/orders/[reference]', () => {
  it('reads the order as its owner', async () => {
    const response = await orderRoute.GET(request(), params(REFERENCE));

    expect(response.status).toBe(200);
    expect(forwarded()).toEqual({
      path: `/v1/remittance/orders/${REFERENCE}`,
      method: 'GET',
    });
    expect(mockRefusal).not.toHaveBeenCalled();
  });

  it.each(['..%2Fagent%2Fwallet', 'RMT-PH-2027-x', 'rmt-ph-20270102-abcd'])(
    'never puts %p into the address of money-service',
    async (reference) => {
      const response = await orderRoute.GET(request(), params(reference));

      expect(response.status).toBe(404);
      expect(mockForward).not.toHaveBeenCalled();
      expect(mockRefusal).toHaveBeenCalledTimes(1);
    }
  );

  it("reports the order's own not-found, and nothing else", async () => {
    mockForward.mockRejectedValueOnce(
      new MoneyServiceError(404, { code: 'REMITTANCE_ORDER_NOT_FOUND' })
    );
    const missing = await orderRoute.GET(request(), params(REFERENCE));

    expect(missing.status).toBe(404);
    expect(mockRefusal).toHaveBeenCalledWith(
      expect.objectContaining({
        route: '/api/remittance/orders/[reference]',
        user: { id: 'user-1', role: 'USER' },
        objectId: REFERENCE,
      }),
      404
    );

    mockRefusal.mockClear();
    mockForward.mockRejectedValueOnce(
      new MoneyServiceError(404, { message: 'Cannot GET /v1/remittance' })
    );
    expect((await orderRoute.GET(request(), params(REFERENCE))).status).toBe(
      404
    );
    expect(mockRefusal).not.toHaveBeenCalled();
  });
});

describe('the agent desk routes', () => {
  it.each([
    ['availability', () => availability.GET(request()), 'GET'],
    ['availability', () => availability.POST(request('POST')), 'POST'],
    ['queue', () => queue.GET(request()), 'GET'],
    ['wallet', () => wallet.GET(request()), 'GET'],
  ])('forward %s', async (path, call, method) => {
    expect((await call()).status).toBe(200);
    expect(forwarded()).toEqual({
      path: `/v1/remittance/agent/${path}`,
      method,
    });
  });
});

describe('GET /api/remittance/countries', () => {
  const settings = (enabled: string) => [
    { key: 'remittance_program_enabled', value: enabled },
    { key: 'remittance_monthly_retail_price_usd', value: '20.00' },
    { key: 'remittance_fee_pct', value: '15' },
  ];
  const country = (countryCode: string, extra: object = {}) => ({
    countryCode,
    currencyCode: 'PHP',
    thailandRoutingMode: null,
    slaOperatingSeconds: 10_800,
    agentFeePctOverride: null,
    ...extra,
  });
  const agent = (countryCode: string, extra: object = {}) => ({
    countryCode,
    isOnline: true,
    slaPaused: false,
    adminPaused: false,
    acceptsOffHours: false,
    timezone: 'Asia/Manila',
    // Always open, every day.
    operatingHoursJson: Object.fromEntries(
      ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((day) => [
        day,
        [['00:00', '24:00']],
      ])
    ),
    holidaysJson: [],
    wallet: { availableFloatUsdt: '17' },
    railAccounts: [{ countryCode, railCode: 'GCASH' }],
    ...extra,
  });

  beforeEach(() => {
    mockPrisma.systemConfig.findMany.mockResolvedValue(settings('true'));
    mockPrisma.remittanceCountryConfig.findMany.mockResolvedValue([
      country('ID'),
      country('MX'),
      country('PH'),
      country('TH'),
    ]);
    mockPrisma.remittanceAgent.findMany.mockResolvedValue([
      agent('PH'),
      agent('ID', {
        operatingHoursJson: {},
        acceptsOffHours: true,
        railAccounts: [{ countryCode: 'ID', railCode: 'DANA' }],
      }),
      // Too little float for one sale, and not online.
      agent('MX', { wallet: { availableFloatUsdt: '16.99' } }),
      agent('MX', { isOnline: false }),
    ]);
  });

  it('answers each country with its badge, rails and time, and nothing about agents', async () => {
    const response = await countries.GET();
    const body = await response.json();

    expect(response.headers.get('Cache-Control')).toBe(
      'public, s-maxage=45, stale-while-revalidate=15'
    );
    expect(body).toEqual({
      programEnabled: true,
      countries: [
        expect.objectContaining({
          countryCode: 'ID',
          availability: 'LIMITED_HOURS',
          rails: ['DANA'],
          confirmationSlaSeconds: 10_800,
        }),
        expect.objectContaining({
          countryCode: 'MX',
          availability: 'PAUSED',
          rails: ['GCASH'],
        }),
        expect.objectContaining({
          countryCode: 'PH',
          availability: 'AVAILABLE',
        }),
        expect.objectContaining({
          countryCode: 'TH',
          availability: 'PAUSED',
          thailandRoutingMode: 'DIRECT_ONLY',
        }),
      ],
    });
    expect(Object.keys(body.countries[2]).sort()).toEqual([
      'availability',
      'confirmationSlaSeconds',
      'countryCode',
      'currencyCode',
      'rails',
    ]);
  });

  it('is empty while the program is off', async () => {
    mockPrisma.systemConfig.findMany.mockResolvedValue(settings('false'));

    expect(await (await countries.GET()).json()).toEqual({
      programEnabled: false,
      countries: [],
    });
    expect(mockPrisma.remittanceCountryConfig.findMany).not.toHaveBeenCalled();
  });

  it('answers 503, uncached, when it cannot be read', async () => {
    mockPrisma.systemConfig.findMany.mockRejectedValue(new Error('down'));

    const response = await countries.GET();

    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
