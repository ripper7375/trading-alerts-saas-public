/**
 * @jest-environment node
 */
/**
 * UB-6a, the attribution gate (design §8.2): which refused admin-route request is charged to the
 * account, which is kept without a name, and which is not kept at all.
 */

import { parseKeyring } from '@trading-alerts/types/user-ban-server';

const mockEmit = jest.fn();
const mockAfter = jest.fn();
let mockHeaders = new Headers();
let mockCookies = new Map<string, string>();

jest.mock('server-only', () => ({}));
jest.mock('next/headers', () => ({
  headers: async () => mockHeaders,
  cookies: async () => ({
    get: (name: string) => {
      const value = mockCookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
  }),
}));
jest.mock('next/server', () => ({
  after: (task: () => unknown) => mockAfter(task),
}));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
}));
const mockFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: { user: { findUnique: (...a: unknown[]) => mockFindUnique(...a) } },
}));

import {
  reportAdminRouteDenial,
  reportInlineAdminDenial,
} from '@/lib/security/user-ban/privileged-route';

const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: Buffer.alloc(32, 9).toString('base64') },
});
const DEVICE_ID = 'AbCdEfGhIjKlMnOpQrStUv';

function request(
  extra: Record<string, string> = {},
  method = 'GET',
  path = '/api/admin/resources'
): void {
  mockHeaders = new Headers({
    'x-request-path': path,
    'x-request-method': method,
    'sec-fetch-site': 'same-origin',
    host: 'davintrade.app',
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
    'x-vercel-forwarded-for': '203.0.113.7',
    'x-vercel-ip-country': 'TH',
    'x-vercel-id': 'sin1::abc-123',
    ...extra,
  });
}

/** Runs what was handed to `after()` and returns the draft given to the emitter. */
async function emitted(): Promise<Record<string, unknown> | null> {
  for (const [task] of mockAfter.mock.calls) await task();
  return (mockEmit.mock.calls[0]?.[0] as Record<string, unknown>) ?? null;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCookies = new Map();
  process.env['UB_KEYRING'] = KEYRING;
  request();
});
afterAll(() => {
  delete process.env['UB_KEYRING'];
});

describe('a same-origin call to an admin route', () => {
  it('is charged to the account, after the response', async () => {
    await reportAdminRouteDenial('user-1');
    expect(mockEmit).not.toHaveBeenCalled();
    expect(await emitted()).toMatchObject({
      ruleId: 'UB-AUTHZ-001',
      actorId: 'user-1',
      attributable: true,
      ctx: {
        method: 'GET',
        route: '/api/admin/resources',
        status: 403,
        fetchSite: 'same-origin',
        requestId: 'sin1::abc-123',
      },
      net: {
        ip: '203.0.113.7',
        ipSource: 'x-vercel-forwarded-for',
        country: 'TH',
      },
      device: { os: 'windows', browser: 'chrome' },
    });
  });

  it('keeps the route template, not the address the visitor typed', async () => {
    request({}, 'GET', '/api/admin/affiliates/clx999/suspend');
    await reportAdminRouteDenial('user-1');
    expect(await emitted()).toMatchObject({
      ctx: { route: '/api/admin/affiliates/[id]/suspend' },
    });
  });

  it('carries the device id of a cookie this server signed', async () => {
    const signed = parseKeyring({ UB_KEYRING: KEYRING }).signCookieValue(
      DEVICE_ID
    );
    mockCookies.set('dt_did', signed);
    await reportAdminRouteDenial('user-1');
    expect(await emitted()).toMatchObject({ device: { did: DEVICE_ID } });
  });

  it('ignores a cookie it did not sign', async () => {
    mockCookies.set('dt_did', `${DEVICE_ID}.k1.forged`);
    await reportAdminRouteDenial('user-1');
    const draft = await emitted();
    expect(
      (draft!['device'] as Record<string, unknown>)['did']
    ).toBeUndefined();
  });

  it('takes no address the platform does not vouch for', async () => {
    request({ 'x-vercel-forwarded-for': '10.0.0.1' });
    await reportAdminRouteDenial('user-1');
    expect(await emitted()).toMatchObject({ net: { ip: null } });
  });

  it('works without Sec-Fetch-Site: a non-browser client holding the cookie', async () => {
    mockHeaders.delete('sec-fetch-site');
    await reportAdminRouteDenial('user-1');
    expect(await emitted()).toMatchObject({ attributable: true });
  });

  it('is charged for a same-origin POST with a matching Origin', async () => {
    request({ origin: 'https://davintrade.app' }, 'POST');
    await reportAdminRouteDenial('user-1');
    expect(await emitted()).toMatchObject({ attributable: true });
  });
});

describe('a request the account cannot be charged with', () => {
  it.each(['cross-site', 'same-site', 'none'])(
    'is kept without a name when Sec-Fetch-Site is %s',
    async (site) => {
      request({ 'sec-fetch-site': site });
      await reportAdminRouteDenial('user-1');
      expect(await emitted()).toMatchObject({ attributable: false });
    }
  );

  it('is kept without a name for a state-changing request from another origin', async () => {
    request({ origin: 'https://evil.example' }, 'POST');
    await reportAdminRouteDenial('user-1');
    expect(await emitted()).toMatchObject({ attributable: false });
  });
});

describe('a request that is not kept', () => {
  it.each([
    ['a prefetch', { 'sec-purpose': 'prefetch;prerender' }],
    ['an old-style prefetch', { purpose: 'prefetch' }],
  ])('%s', async (_name, extra) => {
    request(extra);
    await reportAdminRouteDenial('user-1');
    expect(mockAfter).not.toHaveBeenCalled();
  });

  it.each(['/admin/users/u1', '/api/alerts'])(
    'a refusal on %s, which is not an admin API route',
    async (path) => {
      request({}, 'POST', path);
      await reportAdminRouteDenial('user-1');
      expect(mockAfter).not.toHaveBeenCalled();
    }
  );

  it('a request the proxy did not describe', async () => {
    mockHeaders = new Headers();
    await reportAdminRouteDenial('user-1');
    expect(mockAfter).not.toHaveBeenCalled();
  });
});

describe('failures change nothing for the request', () => {
  it('throws nothing when the request cannot be read', async () => {
    mockAfter.mockImplementationOnce(() => {
      throw new Error('outside a request');
    });
    await expect(reportAdminRouteDenial('user-1')).resolves.toBeUndefined();
  });
});

describe('a route that checks the role itself (order UB-6c1)', () => {
  beforeEach(() => {
    mockFindUnique.mockReset();
    mockFindUnique.mockResolvedValue({ id: 'user-1', role: 'USER' });
  });

  it('is reported like the others when the account is not an administrator', async () => {
    request({}, 'GET', '/api/admin/users');
    await reportInlineAdminDenial('user-1');
    // Nothing is read before the response.
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(await emitted()).toMatchObject({
      ruleId: 'UB-AUTHZ-001',
      actorId: 'user-1',
      attributable: true,
      ctx: { route: '/api/admin/users', status: 403 },
    });
  });

  it.each([
    [
      'an administrator whose session is behind',
      { id: 'user-1', role: 'ADMIN' },
    ],
    ['an account that is gone', null],
  ])('is not reported for %s', async (_name, account) => {
    mockFindUnique.mockResolvedValue(account);
    request({}, 'GET', '/api/admin/users');
    await reportInlineAdminDenial('user-1');
    expect(await emitted()).toBeNull();
  });

  it('is not reported, and throws nothing, when the account cannot be read', async () => {
    mockFindUnique.mockRejectedValue(new Error('database down'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    request({}, 'GET', '/api/admin/users');
    await expect(reportInlineAdminDenial('user-1')).resolves.toBeUndefined();
    expect(await emitted()).toBeNull();
    warn.mockRestore();
  });
});
