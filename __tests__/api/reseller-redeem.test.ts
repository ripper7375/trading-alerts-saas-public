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
const mockCardForCode = jest.fn();
const mockCardForTyped = jest.fn();
jest.mock('@/lib/reseller/seller-card', () => ({
  sellerCardForCode: (...a: unknown[]) => mockCardForCode(...a),
  sellerCardForTypedCode: (...a: unknown[]) => mockCardForTyped(...a),
}));
const mockClaimsOn = jest.fn();
const mockReviewsOn = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  isResellerClaimEnabled: () => mockClaimsOn(),
  isResellerReviewsEnabled: () => mockReviewsOn(),
}));
const mockUpsertAttempt = jest.fn();
const mockProfile = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerCodeAttempt: {
      upsert: (...a: unknown[]) => mockUpsertAttempt(...a),
    },
    resellerProfile: {
      findUnique: (...a: unknown[]) => mockProfile(...a),
    },
  },
}));
const mockEligibility = jest.fn();
jest.mock('@/lib/reseller/review-eligibility', () => ({
  reviewEligibility: (...a: unknown[]) => mockEligibility(...a),
}));
const mockListClaims = jest.fn();
jest.mock('@/lib/reseller/claims', () => ({
  listClaimsForUser: (...a: unknown[]) => mockListClaims(...a),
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

const mockReplacement = jest.fn();
jest.mock('@/lib/reseller/replacement-redeem', () => ({
  redeemReplacementCode: (...a: unknown[]) => mockReplacement(...a),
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
        consentVersion: undefined,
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

    it('hands the agreed text version to the sample flow as typed', async () => {
      mockSample.mockResolvedValue(granted);
      await call(request({ code: SAMPLE, consentVersion: '2026-12-30' }));
      expect(mockSample.mock.calls[0]?.[0]).toMatchObject({
        consentVersion: '2026-12-30',
      });
    });

    it('sets no device cookie for someone who did not agree', async () => {
      mockSample.mockResolvedValue({
        ok: false,
        code: 'CONSENT_REQUIRED',
        status: 400,
      });
      const { status, body, res } = await call(request({ code: SAMPLE }));
      expect(status).toBe(400);
      expect(body).toEqual({ ok: false, code: 'CONSENT_REQUIRED' });
      expect(res.headers.get('set-cookie')).toBeNull();
    });

    it('never hands traits to the paid pass flow', async () => {
      mockRedeem.mockResolvedValue({
        ok: false,
        code: 'CODE_INVALID',
        status: 404,
      });
      await call(
        request({
          code: CODE,
          deviceTraits: 'ab'.repeat(32),
          consentVersion: '2026-12-30',
        })
      );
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
  const claim = { codeId: 'code-1', state: 'AWAITING_PAYMENT' };

  beforeEach(() => {
    mockRedeem.mockResolvedValue({ ok: true, waiting: true, codeId: 'code-1' });
    mockListClaims.mockResolvedValue([{ codeId: 'other' }, claim]);
  });

  it('answers 200 WAITING with that claim, never with a tier', async () => {
    const { status, body, res } = await call(request({ code: CODE }));
    expect(status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(body).toEqual({ ok: true, state: 'WAITING', claim });
    expect(mockListClaims).toHaveBeenCalledWith('u1');
  });

  it('still answers WAITING when the claim cannot be read', async () => {
    mockListClaims.mockRejectedValue(new Error('db'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { status, body } = await call(request({ code: CODE }));
    expect(status).toBe(200);
    expect(body).toEqual({ ok: true, state: 'WAITING', claim: null });
    log.mockRestore();
  });
});

describe('the seller card on a warning', () => {
  const seller = { partnerHandle: 'TON' };
  const refusal = (code: string, over: Record<string, unknown> = {}) => ({
    ok: false,
    code,
    status: 409,
    ...over,
  });

  beforeEach(() => {
    mockClaimsOn.mockResolvedValue(true);
    mockCardForCode.mockResolvedValue(seller);
    mockCardForTyped.mockResolvedValue(seller);
  });

  it.each([
    ['CODE_INVALID', {}],
    ['CODE_UNAVAILABLE', { resellerId: 'res-1' }],
    ['CODE_ALREADY_REDEEMED', { resellerId: 'res-1', mine: true }],
  ])(
    'adds nothing to a %s refusal while claims are off',
    async (code, over) => {
      mockClaimsOn.mockResolvedValue(false);
      mockRedeem.mockResolvedValue(refusal(code, over));
      const { body } = await call(request({ code: CODE }));
      expect(body).toEqual({ ok: false, code });
      expect(mockCardForCode).not.toHaveBeenCalled();
      expect(mockCardForTyped).not.toHaveBeenCalled();
    }
  );

  it('takes the seller of an unknown code from the typed text', async () => {
    mockRedeem.mockResolvedValue(refusal('CODE_INVALID', { status: 404 }));
    const { body } = await call(request({ code: CODE }));
    expect(body).toEqual({ ok: false, code: 'CODE_INVALID', seller });
    expect(mockCardForTyped).toHaveBeenCalledWith(CODE);
    expect(mockCardForCode).not.toHaveBeenCalled();
  });

  it.each([
    'CODE_UNAVAILABLE',
    'CODE_ALREADY_REDEEMED',
    'CODE_CLAIMED_BY_ANOTHER',
  ])('takes the seller of a %s code from the database', async (code) => {
    mockRedeem.mockResolvedValue(refusal(code, { resellerId: 'res-1' }));
    const { body } = await call(request({ code: CODE }));
    expect(body).toEqual({ ok: false, code, seller });
    expect(mockCardForCode).toHaveBeenCalledWith('res-1');
    expect(JSON.stringify(body)).not.toContain('res-1');
  });

  it('says mine and shows no seller for a code this account already used', async () => {
    mockRedeem.mockResolvedValue(
      refusal('CODE_ALREADY_REDEEMED', { resellerId: 'res-1', mine: true })
    );
    const { body } = await call(request({ code: CODE }));
    expect(body).toEqual({
      ok: false,
      code: 'CODE_ALREADY_REDEEMED',
      mine: true,
    });
    expect(mockCardForCode).not.toHaveBeenCalled();
  });

  it('still returns the refusal when the seller look-up fails', async () => {
    mockRedeem.mockResolvedValue(refusal('CODE_INVALID', { status: 404 }));
    mockCardForTyped.mockRejectedValue(new Error('db'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { status, body } = await call(request({ code: CODE }));
    expect(status).toBe(404);
    expect(body).toEqual({ ok: false, code: 'CODE_INVALID', seller: null });
    expect(JSON.stringify(log.mock.calls)).not.toContain('DAVIN');
    log.mockRestore();
  });

  it('looks nothing up for a refusal that is not about the code', async () => {
    mockRedeem.mockResolvedValue(
      refusal('LIVE_CARD_SUBSCRIPTION', { resellerId: 'res-1' })
    );
    const { body } = await call(request({ code: CODE }));
    expect(body).toEqual({ ok: false, code: 'LIVE_CARD_SUBSCRIPTION' });
    expect(mockCardForCode).not.toHaveBeenCalled();
    expect(mockCardForTyped).not.toHaveBeenCalled();
  });
});

describe('a genuine code that could not be used (ratings and reviews)', () => {
  const refusal = (over: Record<string, unknown>) => ({
    ok: false,
    code: 'CODE_ALREADY_REDEEMED',
    status: 409,
    codeId: 'code-9',
    resellerId: 'res-9',
    ...over,
  });
  const tried = (country = 'TH') =>
    call(request({ code: CODE }, { 'x-vercel-ip-country': country }));
  const recorded = () => mockUpsertAttempt.mock.calls[0]?.[0];

  beforeEach(() => {
    mockReviewsOn.mockResolvedValue(true);
    mockClaimsOn.mockResolvedValue(false);
    mockUpsertAttempt.mockResolvedValue({});
    mockEligibility.mockResolvedValue({ allowed: false });
  });

  it.each(['CODE_ALREADY_REDEEMED', 'CODE_CLAIMED_BY_ANOTHER'])(
    'records USED for %s',
    async (code) => {
      mockRedeem.mockResolvedValue(refusal({ code }));
      await tried();
      expect(recorded()).toEqual({
        where: { userId_codeId: { userId: 'u1', codeId: 'code-9' } },
        create: {
          userId: 'u1',
          codeId: 'code-9',
          resellerId: 'res-9',
          answer: 'USED',
          country: 'TH',
        },
        update: {},
      });
    }
  );

  it('records UNAVAILABLE for a revoked or expired genuine code', async () => {
    mockRedeem.mockResolvedValue(
      refusal({ code: 'CODE_UNAVAILABLE', status: 410 })
    );
    await tried();
    expect(recorded().create.answer).toBe('UNAVAILABLE');
  });

  it.each([
    [
      'an unknown code, even with a real partner handle in it',
      { ok: false, code: 'CODE_INVALID', status: 404 },
    ],
    [
      'a code that is not activated yet',
      refusal({ code: 'CODE_NOT_ACTIVATED' }),
    ],
    ["the customer's own redeemed code", refusal({ mine: true })],
    [
      'a rate limited request',
      { ok: false, code: 'RATE_LIMITED', status: 429 },
    ],
  ])('records nothing for %s', async (_, result) => {
    mockRedeem.mockResolvedValue(result);
    await tried();
    expect(mockUpsertAttempt).not.toHaveBeenCalled();
  });

  it('records nothing while reviews are off', async () => {
    mockReviewsOn.mockResolvedValue(false);
    mockRedeem.mockResolvedValue(refusal({}));
    await tried();
    expect(mockUpsertAttempt).not.toHaveBeenCalled();
  });

  it('records nothing for a free sample code', async () => {
    mockSample.mockResolvedValue({
      ok: false,
      code: 'SAMPLE_ALREADY_USED',
      status: 409,
    });
    await call(request({ code: 'FREE-ABCDEFGHJK' }));
    expect(mockUpsertAttempt).not.toHaveBeenCalled();
  });

  it('gives the same answer when recording fails, and logs no code', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockRedeem.mockResolvedValue(refusal({}));
    const fine = await tried();
    mockUpsertAttempt.mockRejectedValue(new Error(`no ${CODE}`));
    const broken = await tried();
    expect(broken.status).toBe(fine.status);
    expect(broken.body).toEqual(fine.body);
    expect(JSON.stringify(log.mock.calls)).not.toContain('DAVIN');
    log.mockRestore();
  });

  it('never serializes codeId or resellerId', async () => {
    mockRedeem.mockResolvedValue(refusal({}));
    const refused = await tried();
    mockRedeem.mockResolvedValue({
      ok: true,
      tier: 'PRO',
      expiresAt: new Date('2027-01-15T12:00:00.000Z'),
      durationDays: 30,
      stacked: false,
      carriedDays: 0,
      resellerId: 'res-9',
    });
    const done = await tried();
    for (const answer of [refused, done]) {
      expect(JSON.stringify(answer.body)).not.toMatch(
        /code-9|res-9|codeId|resellerId/
      );
    }
  });
});

describe('the invitation to rate in a redeem answer', () => {
  const allowed = {
    allowed: true,
    maxStars: 5,
    held: false,
    codeId: 'code-9',
    country: 'TH',
  };
  const invite = { partnerHandle: 'TONY', held: false };
  const genuine = { codeId: 'code-9', resellerId: 'res-9' };
  const passed = {
    ok: true,
    tier: 'PRO',
    expiresAt: new Date('2027-01-15T12:00:00.000Z'),
    durationDays: 30,
    stacked: false,
    carriedDays: 0,
    resellerId: 'res-9',
  };
  const waiting = { ok: true, waiting: true, ...genuine };
  const refused = (code: string, extra: Record<string, unknown> = {}) => ({
    ok: false,
    code,
    status: 409,
    ...genuine,
    ...extra,
  });
  const answerFor = async (result: unknown) => {
    mockRedeem.mockResolvedValue(result);
    return (await call(request({ code: CODE }))).body;
  };

  beforeEach(() => {
    mockReviewsOn.mockResolvedValue(true);
    mockClaimsOn.mockResolvedValue(false);
    mockUpsertAttempt.mockResolvedValue({});
    mockEligibility.mockResolvedValue(allowed);
    mockProfile.mockResolvedValue({ partnerHandle: 'TONY' });
  });

  it.each([
    ['a successful pass', passed],
    ['a used code', refused('CODE_ALREADY_REDEEMED')],
    ['a code claimed by another', refused('CODE_CLAIMED_BY_ANOTHER')],
    ['a cancelled code', refused('CODE_UNAVAILABLE')],
    ['your own used code', refused('CODE_ALREADY_REDEEMED', { mine: true })],
  ])('invites after %s', async (_, result) => {
    expect((await answerFor(result))['review']).toEqual(invite);
    expect(mockEligibility).toHaveBeenCalledWith('u1', 'res-9');
  });

  it('invites a registration whose claim is closed, not one still waiting', async () => {
    mockListClaims.mockResolvedValue([{ codeId: 'code-9', state: 'CLOSED' }]);
    expect((await answerFor(waiting))['review']).toEqual(invite);
    mockListClaims.mockResolvedValue([{ codeId: 'code-9', state: 'CHECKING' }]);
    expect(await answerFor(waiting)).not.toHaveProperty('review');
  });

  it('records the attempt before it looks at who may rate', async () => {
    await answerFor(refused('CODE_ALREADY_REDEEMED'));
    expect(mockUpsertAttempt.mock.invocationCallOrder[0]).toBeLessThan(
      mockEligibility.mock.invocationCallOrder[0]!
    );
  });

  it('says when the review will be checked first', async () => {
    mockEligibility.mockResolvedValue({ ...allowed, held: true });
    expect(
      (await answerFor(refused('CODE_ALREADY_REDEEMED')))['review']
    ).toEqual({ partnerHandle: 'TONY', held: true });
  });

  it.each([
    ['an unknown code', { ok: false, code: 'CODE_INVALID', status: 404 }],
    ['a code not activated yet', refused('CODE_NOT_ACTIVATED')],
  ])('never invites after %s', async (_, result) => {
    expect(await answerFor(result)).not.toHaveProperty('review');
    expect(mockEligibility).not.toHaveBeenCalled();
  });

  it('never invites after a free sample', async () => {
    mockSample.mockResolvedValue({
      ok: true,
      tier: 'PRO',
      expiresAt: new Date('2027-01-15T12:00:00.000Z'),
      durationDays: 3,
      stacked: false,
      kind: 'FREE_SAMPLE',
    });
    const { body } = await call(request({ code: 'FREE-ABCDEFGHJK' }));
    expect(body).not.toHaveProperty('review');
  });

  it('does not invite a customer who may not rate yet', async () => {
    mockEligibility.mockResolvedValue({
      allowed: false,
      reason: 'TOO_EARLY',
      openFrom: null,
    });
    expect(await answerFor(passed)).not.toHaveProperty('review');
  });

  it('adds nothing while reviews are off', async () => {
    mockReviewsOn.mockResolvedValue(false);
    expect(await answerFor(passed)).not.toHaveProperty('review');
    expect(mockEligibility).not.toHaveBeenCalled();
  });

  it('keeps the answer when the look-up fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    mockEligibility.mockRejectedValue(new Error('db'));
    const body = await answerFor(passed);
    expect(body).toMatchObject({ ok: true, tier: 'PRO' });
    expect(body).not.toHaveProperty('review');
  });
});

describe('a DavinTrade replacement code (DTR-)', () => {
  it('goes to its own redeemer, however it was typed', async () => {
    mockReplacement.mockResolvedValue({
      ok: true,
      tier: 'PRO',
      expiresAt: new Date('2027-02-01T00:00:00.000Z'),
      durationDays: 30,
      stacked: false,
      carriedDays: 0,
      resellerId: '',
    });
    const { status, body } = await call(request({ code: ' dtr-ab2cd3ef4g ' }));
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, tier: 'PRO', durationDays: 30 });
    expect(mockReplacement).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', rawCode: ' dtr-ab2cd3ef4g ' })
    );
    expect(mockRedeem).not.toHaveBeenCalled();
    expect(mockSample).not.toHaveBeenCalled();
  });

  it('answers a refusal without a seller card', async () => {
    mockReplacement.mockResolvedValue({
      ok: false,
      code: 'CODE_INVALID',
      status: 404,
    });
    mockClaimsOn.mockResolvedValue(true);
    const { status, body } = await call(request({ code: 'DTR-AB2CD3EF4G' }));
    expect(status).toBe(404);
    expect(body).toEqual({ ok: false, code: 'CODE_INVALID' });
  });
});
