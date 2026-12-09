/**
 * @jest-environment node
 */
/**
 * TA-T2: POST /api/tracking/consent records the visitor's choice in two cookies: `dt_consent` (the
 * choice and policy version) and, only after Accept, the HttpOnly visitor token `dt_vt`. It is
 * body-capped, version-checked, rate-limited per client address, fails open without Redis, and is
 * under the central CSRF check of `middleware.ts`. What TA-T3 records besides is in
 * `tracking-consent-attribution.test.ts`.
 */
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: jest.fn(),
}));
jest.mock('@/lib/auth/session', () => ({ getSession: jest.fn() }));
jest.mock('@/lib/redis/client', () => ({
  getRedisClient: () => ({ set: jest.fn(), del: jest.fn() }),
}));
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: jest.fn(),
}));
jest.mock('@/lib/auth/auth-throttle', () => ({
  clientIp: jest.fn(() => '203.0.113.7'),
}));
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }));

import fs from 'fs';
import path from 'path';

import { NextRequest } from 'next/server';

import {
  POST,
  CONSENT_RATE_LIMIT,
  MAX_CONSENT_BODY_BYTES,
} from '@/app/api/tracking/consent/route';
import { middleware } from '@/middleware';
import { checkRateLimit } from '@/lib/rate-limit';

const URL_ = 'http://localhost:3000/api/tracking/consent';

function post(
  body: unknown,
  headers: Record<string, string> = {}
): NextRequest {
  return new NextRequest(URL_, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const OK = { success: true, limit: 30, remaining: 29, reset: 0 };

function setCookies(response: Response): string[] {
  return response.headers.getSetCookie();
}

function cookieLine(response: Response, name: string): string {
  return setCookies(response).find((c) => c.startsWith(`${name}=`)) ?? '';
}

function cookieValue(response: Response, name: string): string {
  return decodeURIComponent(
    cookieLine(response, name)
      .split(';')[0]!
      .slice(name.length + 1)
  );
}

describe('POST /api/tracking/consent', () => {
  const env = process.env as Record<string, string | undefined>;
  const originalEnv = env['NODE_ENV'];

  beforeEach(() => {
    jest.clearAllMocks();
    (checkRateLimit as jest.Mock).mockResolvedValue(OK);
  });

  afterEach(() => {
    env['NODE_ENV'] = originalEnv;
  });

  it('accept: records the choice and mints an HttpOnly visitor token for 13 months', async () => {
    const response = await POST(post({ choice: 'accept', version: 'v1' }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      choice: 'accept',
      version: 'v1',
    });

    expect(cookieValue(response, 'dt_consent')).toBe('v1:accept');
    const consent = cookieLine(response, 'dt_consent');
    expect(consent).toContain('Max-Age=31536000');
    expect(consent).toContain('Path=/');
    expect(consent).toMatch(/SameSite=lax/i);
    expect(consent).not.toMatch(/HttpOnly/i);
    expect(consent).not.toMatch(/;\s*Secure/i);

    expect(cookieValue(response, 'dt_vt')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    const token = cookieLine(response, 'dt_vt');
    expect(token).toContain('Max-Age=33696000');
    expect(token).toContain('Path=/');
    expect(token).toMatch(/HttpOnly/i);
    expect(token).toMatch(/SameSite=lax/i);
  });

  it('accept: keeps a valid visitor token the browser already has', async () => {
    const existing = '3f2b8c1a-9d7e-4a52-bc0f-6e1d2a9b7c44';
    const response = await POST(
      post({ choice: 'accept', version: 'v1' }, { cookie: `dt_vt=${existing}` })
    );

    expect(cookieValue(response, 'dt_vt')).toBe(existing);
  });

  it('accept: replaces a malformed visitor token', async () => {
    const response = await POST(
      post({ choice: 'accept', version: 'v1' }, { cookie: 'dt_vt=short' })
    );

    expect(cookieValue(response, 'dt_vt')).toHaveLength(36);
  });

  it('reject (and withdrawal): records the choice and deletes the visitor token', async () => {
    const response = await POST(
      post(
        { choice: 'reject', version: 'v1' },
        { cookie: 'dt_vt=3f2b8c1a-9d7e-4a52-bc0f-6e1d2a9b7c44' }
      )
    );

    expect(response.status).toBe(200);
    expect(cookieValue(response, 'dt_consent')).toBe('v1:reject');
    const token = cookieLine(response, 'dt_vt');
    expect(token.startsWith('dt_vt=;')).toBe(true);
    expect(token).toContain('Max-Age=0');
    expect(token).toContain('Path=/');
  });

  it('adds Secure to both cookies in production', async () => {
    env['NODE_ENV'] = 'production';

    const response = await POST(post({ choice: 'accept', version: 'v1' }));

    expect(cookieLine(response, 'dt_consent')).toMatch(/;\s*Secure/i);
    expect(cookieLine(response, 'dt_vt')).toMatch(/;\s*Secure/i);
  });

  it('never echoes the visitor address or token, and is not cached', async () => {
    const response = await POST(post({ choice: 'accept', version: 'v1' }));
    const body = await response.text();

    expect(body).not.toContain('203.0.113.7');
    expect(body).not.toContain(cookieValue(response, 'dt_vt'));
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['a stale version', { choice: 'accept', version: 'v0' }],
    ['a missing version', { choice: 'accept' }],
    ['an unknown choice', { choice: 'maybe', version: 'v1' }],
    ['a missing choice', { version: 'v1' }],
    ['a JSON array', ['accept', 'v1']],
    ['null', null],
    ['text that is not JSON', 'choice=accept'],
    ['an empty body', ''],
  ])('answers 400 and sets no cookie for %s', async (_name, body) => {
    const response = await POST(post(body));

    expect(response.status).toBe(400);
    expect(setCookies(response)).toEqual([]);
  });

  it('answers 400 for a body over the cap, declared or not', async () => {
    const big = JSON.stringify({
      choice: 'accept',
      version: 'v1',
      pad: 'x'.repeat(MAX_CONSENT_BODY_BYTES),
    });

    const declared = await POST(
      post(big, { 'content-length': String(big.length) })
    );
    const undeclared = await POST(post(big));

    expect(declared.status).toBe(400);
    expect(undeclared.status).toBe(400);
    expect(setCookies(undeclared)).toEqual([]);
  });

  it('rate-limits per client address and answers 429 with Retry-After', async () => {
    (checkRateLimit as jest.Mock).mockResolvedValue({
      ...OK,
      success: false,
      remaining: 0,
    });

    const response = await POST(post({ choice: 'accept', version: 'v1' }));

    expect(checkRateLimit).toHaveBeenCalledWith(
      '203.0.113.7',
      CONSENT_RATE_LIMIT
    );
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe(
      String(CONSENT_RATE_LIMIT.windowSeconds)
    );
    expect(setCookies(response)).toEqual([]);
  });

  it('fails open when the limiter is unavailable, so a withdrawal is never lost', async () => {
    const warn = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    (checkRateLimit as jest.Mock).mockRejectedValue(new Error('redis down'));

    const response = await POST(post({ choice: 'reject', version: 'v1' }));

    expect(response.status).toBe(200);
    expect(cookieValue(response, 'dt_consent')).toBe('v1:reject');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('imports no dictionary', () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), 'app/api/tracking/consent/route.ts'),
      'utf8'
    );
    expect(source).not.toMatch(/from '.*(get-dictionary|dictionaries)/);
  });
});

describe('the central CSRF check covers /api/tracking/consent', () => {
  function viaMiddleware(origin: string): Promise<Response> {
    return middleware(
      post(
        { choice: 'accept', version: 'v1' },
        { origin, host: 'localhost:3000' }
      )
    );
  }

  it.each([
    'https://evil.example',
    'https://localhost.evil.example:3000',
    'null',
  ])('refuses the origin %s with 403', async (origin) => {
    expect((await viaMiddleware(origin)).status).toBe(403);
  });

  it('refuses a cross-site request that has no Origin', async () => {
    const response = await middleware(
      post(
        { choice: 'accept', version: 'v1' },
        { 'sec-fetch-site': 'cross-site', host: 'localhost:3000' }
      )
    );
    expect(response.status).toBe(403);
  });

  it('lets the site itself through', async () => {
    expect((await viaMiddleware('http://localhost:3000')).status).toBe(200);
  });
});
