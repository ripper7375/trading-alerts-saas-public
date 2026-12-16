/**
 * @jest-environment node
 */

/**
 * POST /api/reseller/redeem (Reseller M2): the session check, the body, the
 * shape of every answer (status, no-store, Retry-After, earliestRedeemAt), and
 * that nothing the user typed reaches a log.
 *
 * @module __tests__/api/reseller-redeem.test
 */

const mockGetServerSession = jest.fn();
const mockRedeem = jest.fn();

jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
jest.mock('@/lib/auth/auth-throttle', () => ({
  clientIp: (headers: Headers) => headers.get('x-real-ip'),
}));
jest.mock('@/lib/reseller/redeem', () => ({
  redeemResellerCode: (...a: unknown[]) => mockRedeem(...a),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/reseller/redeem/route';

const CODE = 'DAVIN-TON-ABCDEFGHJK';

function request(
  body: unknown,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest('http://localhost/api/reseller/redeem', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function call(
  req: NextRequest
): Promise<{ status: number; body: Record<string, unknown>; res: Response }> {
  const res = await POST(req);
  return { status: res.status, body: await res.json(), res };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockGetServerSession.mockResolvedValue({ user: { id: 'u1' } });
});

describe('POST /api/reseller/redeem', () => {
  it('answers 401 without a session and never calls the redeemer', async () => {
    mockGetServerSession.mockResolvedValue(null);
    const { status, body, res } = await call(request({ code: CODE }));
    expect(status).toBe(401);
    expect(body['code']).toBe('UNAUTHORIZED');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(mockRedeem).not.toHaveBeenCalled();
  });

  it('passes the user, the raw code, the address and the edge country to the redeemer', async () => {
    mockRedeem.mockResolvedValue({
      ok: true,
      tier: 'PRO',
      expiresAt: new Date('2027-01-15T12:00:00.000Z'),
      durationDays: 30,
      stacked: false,
    });
    await call(
      request(
        { code: ' davin-ton-abcdefghjk ' },
        { 'x-real-ip': '203.0.113.9', 'x-vercel-ip-country': 'TH' }
      )
    );
    expect(mockRedeem).toHaveBeenCalledWith({
      userId: 'u1',
      rawCode: ' davin-ton-abcdefghjk ',
      ip: '203.0.113.9',
      country: 'TH',
    });
  });

  it.each([['XX'], ['T1'], ['usa'], ['']])(
    'reads %p as no country',
    async (country) => {
      mockRedeem.mockResolvedValue({
        ok: false,
        code: 'CODE_INVALID',
        status: 404,
      });
      await call(request({ code: CODE }, { 'x-vercel-ip-country': country }));
      expect(mockRedeem).toHaveBeenCalledWith(
        expect.objectContaining({ country: null })
      );
    }
  );

  it('answers 200 with the tier, the end, the days and stacked, and nothing else', async () => {
    mockRedeem.mockResolvedValue({
      ok: true,
      tier: 'PRO',
      expiresAt: new Date('2027-01-15T12:00:00.000Z'),
      durationDays: 30,
      stacked: true,
    });
    const { status, body, res } = await call(request({ code: CODE }));
    expect(status).toBe(200);
    expect(body).toEqual({
      ok: true,
      tier: 'PRO',
      expiresAt: '2027-01-15T12:00:00.000Z',
      durationDays: 30,
      stacked: true,
    });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('answers the refusal status and code, with no-store', async () => {
    mockRedeem.mockResolvedValue({
      ok: false,
      code: 'CODE_NOT_ACTIVATED',
      status: 409,
    });
    const { status, body, res } = await call(request({ code: CODE }));
    expect(status).toBe(409);
    expect(body).toEqual({ ok: false, code: 'CODE_NOT_ACTIVATED' });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('sets Retry-After on 429', async () => {
    mockRedeem.mockResolvedValue({
      ok: false,
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterSeconds: 540,
    });
    const { status, body, res } = await call(request({ code: CODE }));
    expect(status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('540');
    expect(body).toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 540,
    });
  });

  it('returns earliestRedeemAt on MAX_STACK_EXCEEDED', async () => {
    mockRedeem.mockResolvedValue({
      ok: false,
      code: 'MAX_STACK_EXCEEDED',
      status: 409,
      earliestRedeemAt: new Date('2026-12-21T12:00:00.000Z'),
    });
    const { status, body } = await call(request({ code: CODE }));
    expect(status).toBe(409);
    expect(body).toEqual({
      ok: false,
      code: 'MAX_STACK_EXCEEDED',
      earliestRedeemAt: '2026-12-21T12:00:00.000Z',
    });
  });

  it.each([
    ['RESELLER_PROGRAM_DISABLED', 503],
    ['RATE_LIMIT_UNAVAILABLE', 503],
  ])('passes %s as %i', async (code, status) => {
    mockRedeem.mockResolvedValue({ ok: false, code, status });
    expect((await call(request({ code: CODE }))).status).toBe(status);
  });

  it.each([['not json'], ['null'], ['[]'], ['{"code":42}'], ['{}']])(
    'treats the body %p as no usable code (the redeemer decides)',
    async (raw) => {
      mockRedeem.mockResolvedValue({
        ok: false,
        code: 'CODE_INVALID',
        status: 404,
      });
      const { status } = await call(request(raw));
      expect(status).toBe(404);
      const arg = mockRedeem.mock.calls[0]?.[0] as { rawCode: unknown };
      expect([undefined, 42]).toContain(arg.rawCode);
    }
  );

  it('answers 500 REDEEM_FAILED and logs no request text when the redeemer throws', async () => {
    const spy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mockRedeem.mockRejectedValue(new Error(`boom for ${CODE}`));
    const { status, body, res } = await call(request({ code: CODE }));
    expect(status).toBe(500);
    expect(body).toEqual({ ok: false, code: 'REDEEM_FAILED' });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(JSON.stringify(spy.mock.calls)).not.toContain('DAVIN');
    spy.mockRestore();
  });
});
