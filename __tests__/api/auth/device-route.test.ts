/**
 * @jest-environment node
 */
/**
 * POST /api/auth/device (order UB-5a): the sign-up and sign-in pages hand over the browser digest
 * and receive the signed cookies. Nothing happens while the setting is off.
 *
 * @module __tests__/api/auth/device-route.test
 */

import { NextRequest } from 'next/server';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';

let mockSetting: string | null = 'true';
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    systemConfig: {
      findUnique: async () =>
        mockSetting === null ? null : { value: mockSetting },
    },
  },
}));

const mockOrigin = jest.fn();
jest.mock('@/lib/csrf', () => ({
  validateOrigin: () => mockOrigin(),
  csrfErrorResponse: () => new Response('{}', { status: 403 }),
}));

const mockRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...args: unknown[]) => mockRateLimit(...args),
}));

import { POST } from '@/app/api/auth/device/route';

const DIGEST = 'cd'.repeat(32);
const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: Buffer.alloc(32, 7).toString('base64') },
});

const ENV = process.env as Record<string, string | undefined>;
const savedNodeEnv = ENV['NODE_ENV'];

function request(
  body: unknown = { digest: DIGEST },
  cookie?: string
): NextRequest {
  return new NextRequest('https://davintrade.app/api/auth/device', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-real-ip': '203.0.113.9',
      ...(cookie ? { cookie } : {}),
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const ring = () => parseKeyring(process.env);

/** The id inside a signed cookie value. */
function idOf(value: string | undefined): string {
  const checked = ring().verifyCookieValue(value);
  if (!checked.ok) throw new Error('cookie does not verify');
  return checked.id;
}

beforeEach(() => {
  process.env['UB_KEYRING'] = KEYRING;
  mockSetting = 'true';
  mockOrigin.mockResolvedValue(true);
  mockRateLimit.mockResolvedValue({ success: true });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  delete process.env['UB_KEYRING'];
  delete process.env['VERCEL_ENV'];
  ENV['NODE_ENV'] = savedNodeEnv;
  jest.restoreAllMocks();
});

describe('POST /api/auth/device', () => {
  it('sets the signed device cookie for 400 days', async () => {
    const response = await POST(request());

    expect(response.status).toBe(204);
    const cookie = response.cookies.get('dt_did');
    expect(cookie).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 400 * 24 * 60 * 60,
    });
    expect(idOf(cookie?.value)).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });

  it('keeps the digest for a short time, signed', async () => {
    const response = await POST(request());

    const cookie = response.cookies.get('dt_fp');
    expect(cookie).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 30 * 60,
    });
    expect(idOf(cookie?.value)).toBe(DIGEST);
  });

  it('is scoped like the session cookie in production', async () => {
    ENV['NODE_ENV'] = 'production';
    process.env['VERCEL_ENV'] = 'production';

    const response = await POST(request());

    for (const name of ['dt_did', 'dt_fp']) {
      expect(response.cookies.get(name)).toMatchObject({
        secure: true,
        domain: '.davintrade.app',
      });
    }
  });

  it('renews the cookie a browser already has, with the same id', async () => {
    const first = await POST(request());
    const value = first.cookies.get('dt_did')!.value;

    const second = await POST(request({ digest: DIGEST }, `dt_did=${value}`));

    expect(idOf(second.cookies.get('dt_did')?.value)).toBe(idOf(value));
    expect(second.cookies.get('dt_did')?.maxAge).toBe(400 * 24 * 60 * 60);
  });

  it.each([
    ['a made-up value', 'abcdefghijklmnopqrstuv.k1.bad'],
    ['nonsense', 'hello'],
  ])('replaces %s with a new id', async (_name, value) => {
    const response = await POST(request({ digest: DIGEST }, `dt_did=${value}`));

    expect(idOf(response.cookies.get('dt_did')?.value)).not.toBe(
      value.split('.')[0]
    );
  });

  it('does not take a signed digest for a device id', async () => {
    const digestCookie = ring().signCookieValue(DIGEST);

    const response = await POST(
      request({ digest: DIGEST }, `dt_did=${digestCookie}`)
    );

    expect(idOf(response.cookies.get('dt_did')?.value)).not.toBe(DIGEST);
  });

  it.each([
    ['no digest', {}],
    ['a digest of the wrong shape', { digest: 'abc' }],
    ['a body that is not JSON', 'not json'],
  ])('sets only the device cookie for %s', async (_name, body) => {
    const response = await POST(request(body));

    expect(response.status).toBe(204);
    expect(response.cookies.get('dt_did')).toBeDefined();
    expect(response.cookies.get('dt_fp')).toBeUndefined();
  });

  it.each([
    ['is off', 'false'],
    ['has no row', null],
  ])('sets nothing while the setting %s', async (_name, value) => {
    mockSetting = value;

    const response = await POST(request());

    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('sets nothing without a key ring', async () => {
    delete process.env['UB_KEYRING'];

    const response = await POST(request());

    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('refuses another origin', async () => {
    mockOrigin.mockResolvedValue(false);

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('refuses a caller over the limit, counted by address', async () => {
    mockRateLimit.mockResolvedValue({ success: false });

    const response = await POST(request());

    expect(response.status).toBe(429);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(mockRateLimit.mock.calls[0][0]).toBe('203.0.113.9');
  });

  it('still answers when the limiter is down', async () => {
    mockRateLimit.mockRejectedValue(new Error('redis down'));

    const response = await POST(request());

    expect(response.status).toBe(204);
    expect(response.cookies.get('dt_did')).toBeDefined();
  });

  it('is not cached', async () => {
    const response = await POST(request());

    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
