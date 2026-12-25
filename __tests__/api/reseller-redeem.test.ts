/**
 * @jest-environment node
 */

/**
 * POST /api/reseller/redeem (Reseller M2): the session check, the body, the
 * shape of every answer (status, no-store, Retry-After, earliestRedeemAt), and
 * that nothing the user typed reaches a log. Free samples M2: `FREE-` codes go
 * to the sample flow with a first-party device cookie.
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
const mockSample = jest.fn();
jest.mock('@/lib/sample-code/redeem', () => ({
  redeemSampleCode: (...a: unknown[]) => mockSample(...a),
}));
const mockVerifyTurnstile = jest.fn();
jest.mock('@/lib/security/turnstile', () => ({
  TURNSTILE_FAILED_CODE: 'TURNSTILE_FAILED',
  verifyTurnstile: (...a: unknown[]) => mockVerifyTurnstile(...a),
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
  mockVerifyTurnstile.mockResolvedValue({ ok: true, skipped: true });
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
      carriedDays: 5,
    });
    const { status, body, res } = await call(request({ code: CODE }));
    expect(status).toBe(200);
    expect(body).toEqual({
      ok: true,
      tier: 'PRO',
      expiresAt: '2027-01-15T12:00:00.000Z',
      durationDays: 30,
      stacked: true,
      carriedDays: 5,
    });
    expect(res.headers.get('cache-control')).toBe('no-store');
    // A paid code needs no device cookie.
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(mockSample).not.toHaveBeenCalled();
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

  describe('free sample codes', () => {
    const SAMPLE = 'FREE-TON-ABCDEFGHJK';
    const granted = {
      ok: true,
      tier: 'PRO',
      expiresAt: new Date('2026-12-29T12:00:00.000Z'),
      durationDays: 7,
      stacked: false,
      kind: 'FREE_SAMPLE',
    };
    const cookieId = (res: Response): string =>
      /dt_sample_device=([0-9a-f]{32})/.exec(
        res.headers.get('set-cookie') ?? ''
      )?.[1] ?? '';

    it.each([
      [SAMPLE],
      [' free-ton-abcdefghjk '],
      ['ＦＲＥＥ‑TON-ABCDEFGHJK'],
      ['FREE-​TON-ABCDEFGHJK'],
    ])('sends %p to the sample flow', async (typed) => {
      mockSample.mockResolvedValue(granted);
      const { status, body, res } = await call(
        request(
          { code: typed },
          { 'x-real-ip': '203.0.113.9', 'x-vercel-ip-country': 'TH' }
        )
      );
      expect(status).toBe(200);
      expect(body).toEqual({
        ok: true,
        tier: 'PRO',
        expiresAt: '2026-12-29T12:00:00.000Z',
        durationDays: 7,
        stacked: false,
        kind: 'FREE_SAMPLE',
      });
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(mockRedeem).not.toHaveBeenCalled();
      expect(mockSample).toHaveBeenCalledWith({
        userId: 'u1',
        rawCode: typed,
        ip: '203.0.113.9',
        country: 'TH',
        deviceId: cookieId(res),
        deviceTraits: undefined,
        userAgent: null,
      });
    });

    it('forwards the trait digest and the user agent to the sample flow', async () => {
      mockSample.mockResolvedValue(granted);
      const digest = 'ab'.repeat(32);
      await call(
        request(
          { code: SAMPLE, deviceTraits: digest },
          { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0)' }
        )
      );
      expect(mockSample.mock.calls[0]?.[0]).toMatchObject({
        deviceTraits: digest,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0)',
      });
    });

    it('never hands traits to the paid pass flow', async () => {
      mockRedeem.mockResolvedValue({
        ok: false,
        code: 'CODE_INVALID',
        status: 404,
      });
      await call(request({ code: CODE, deviceTraits: 'ab'.repeat(32) }));
      expect(mockRedeem).toHaveBeenCalledWith({
        userId: 'u1',
        rawCode: CODE,
        ip: null,
        country: null,
      });
    });

    it('refuses a failed bot check before anything is redeemed', async () => {
      mockVerifyTurnstile.mockResolvedValue({ ok: false, reason: 'rejected' });
      const { status, body, res } = await call(request({ code: SAMPLE }));
      expect(status).toBe(400);
      expect(body).toEqual({ ok: false, code: 'TURNSTILE_FAILED' });
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(mockSample).not.toHaveBeenCalled();
    });

    it('hands the token and the client address to the bot check', async () => {
      mockSample.mockResolvedValue(granted);
      await call(
        request(
          { code: SAMPLE, turnstileToken: 'tok-1' },
          { 'x-real-ip': '203.0.113.9' }
        )
      );
      expect(mockVerifyTurnstile).toHaveBeenCalledWith('tok-1', '203.0.113.9');
    });

    it('asks a paid pass code for no bot check', async () => {
      mockRedeem.mockResolvedValue({
        ok: false,
        code: 'CODE_INVALID',
        status: 404,
      });
      await call(request({ code: CODE }));
      expect(mockRedeem).toHaveBeenCalled();
      expect(mockVerifyTurnstile).not.toHaveBeenCalled();
    });

    it('sets an HttpOnly, SameSite=Lax device cookie scoped to this route', async () => {
      mockSample.mockResolvedValue(granted);
      const { res } = await call(request({ code: SAMPLE }));
      const cookie = res.headers.get('set-cookie') ?? '';
      expect(cookieId(res)).toHaveLength(32);
      expect(cookie).toContain('HttpOnly');
      expect(cookie.toLowerCase()).toContain('samesite=lax');
      expect(cookie).toContain('Path=/api/reseller/redeem');
      expect(cookie).toContain(`Max-Age=${90 * 24 * 60 * 60}`);
      expect(cookie).not.toContain('Secure');
    });

    it('marks the cookie Secure in production', async () => {
      mockSample.mockResolvedValue(granted);
      const env = process.env as Record<string, string | undefined>;
      const before = env['NODE_ENV'];
      env['NODE_ENV'] = 'production';
      try {
        const { res } = await call(request({ code: SAMPLE }));
        expect(res.headers.get('set-cookie')).toContain('Secure');
      } finally {
        env['NODE_ENV'] = before;
      }
    });

    it('keeps the id the browser already has, and replaces a malformed one', async () => {
      mockSample.mockResolvedValue(granted);
      const known = 'a'.repeat(32);
      await call(
        request({ code: SAMPLE }, { cookie: `dt_sample_device=${known}` })
      );
      expect(mockSample.mock.calls[0]?.[0]).toMatchObject({ deviceId: known });

      await call(
        request({ code: SAMPLE }, { cookie: 'dt_sample_device=<script>' })
      );
      expect(mockSample.mock.calls[1]?.[0]?.deviceId).toMatch(/^[0-9a-f]{32}$/);
    });

    it('answers a refusal with its status, code and Retry-After, and still sets the cookie', async () => {
      mockSample.mockResolvedValue({
        ok: false,
        code: 'RATE_LIMITED',
        status: 429,
        retryAfterSeconds: 60,
      });
      const { status, body, res } = await call(request({ code: SAMPLE }));
      expect(status).toBe(429);
      expect(body).toEqual({
        ok: false,
        code: 'RATE_LIMITED',
        retryAfterSeconds: 60,
      });
      expect(res.headers.get('retry-after')).toBe('60');
      expect(cookieId(res)).toHaveLength(32);
    });

    it('sets no device cookie while the program is switched off (P-M2-1)', async () => {
      mockSample.mockResolvedValue({
        ok: false,
        code: 'SAMPLE_PROGRAM_DISABLED',
        status: 503,
      });
      const { status, body, res } = await call(request({ code: SAMPLE }));
      expect(status).toBe(503);
      expect(body).toEqual({ ok: false, code: 'SAMPLE_PROGRAM_DISABLED' });
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('logs no code, cookie or address when the sample flow throws', async () => {
      const spy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      mockSample.mockRejectedValue(new Error(`boom for ${SAMPLE}`));
      const { status, body } = await call(
        request(
          { code: SAMPLE },
          {
            'x-real-ip': '203.0.113.9',
            cookie: `dt_sample_device=${'a'.repeat(32)}`,
          }
        )
      );
      expect(status).toBe(500);
      expect(body).toEqual({ ok: false, code: 'REDEEM_FAILED' });
      const logs = JSON.stringify(spy.mock.calls);
      for (const secret of ['FREE-', '203.0.113.9', 'a'.repeat(32)]) {
        expect(logs).not.toContain(secret);
      }
      spy.mockRestore();
    });
  });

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

describe('a code registered but not yet funded', () => {
  it('answers 200 WAITING, never with a tier or an internal id', async () => {
    mockGetServerSession.mockResolvedValue({ user: { id: 'u1' } });
    mockRedeem.mockResolvedValue({ ok: true, waiting: true, codeId: 'code-1' });
    const response = await POST(request({ code: CODE }));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toMatchObject({ ok: true, state: 'WAITING' });
    expect(body).not.toHaveProperty('tier');
    expect(JSON.stringify(body)).not.toContain(CODE);
  });
});
