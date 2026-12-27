/**
 * @jest-environment node
 */
/**
 * POST /api/admin/user-ban/step-up (order UB-3, UB3-7): a CURRENT authenticator code buys one
 * 120-second token for terminate or its undo. The same checks as the payout step-up.
 */

import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';

const mockRedisStore = new Map<string, { value: string; ttl: number }>();
let mockRedisDown = false;
const mockGuard = (): void => {
  if (mockRedisDown) throw new Error('redis down');
};
const mockRedis = {
  set: jest.fn(async (key: string, value: string, ...args: unknown[]) => {
    mockGuard();
    if (args.includes('NX') && mockRedisStore.has(key)) return null;
    mockRedisStore.set(key, {
      value,
      ttl: args[0] === 'EX' ? (args[1] as number) : -1,
    });
    return 'OK';
  }),
  incr: jest.fn(async (key: string) => {
    mockGuard();
    const entry = mockRedisStore.get(key);
    const next = Number(entry?.value ?? '0') + 1;
    mockRedisStore.set(key, { value: String(next), ttl: entry?.ttl ?? -1 });
    return next;
  }),
  ttl: jest.fn(async (key: string) => {
    mockGuard();
    return mockRedisStore.get(key)?.ttl ?? -2;
  }),
  expire: jest.fn(async (key: string, ttl: number) => {
    mockGuard();
    const entry = mockRedisStore.get(key);
    if (entry) entry.ttl = ttl;
    return entry ? 1 : 0;
  }),
  del: jest.fn(async (key: string) => {
    mockGuard();
    return mockRedisStore.delete(key) ? 1 : 0;
  }),
};

jest.mock('server-only', () => ({}));
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => mockRedis,
}));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: () => mockRequireAdmin(),
}));

const mockUserFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
  },
}));

const mockVerifyTOTP = jest.fn();
const mockDecryptSecret = jest.fn();
jest.mock('@/lib/auth/two-factor', () => ({
  __esModule: true,
  verifyTOTP: (...a: unknown[]) => mockVerifyTOTP(...a),
  decryptSecret: (...a: unknown[]) => mockDecryptSecret(...a),
}));

import { POST } from '@/app/api/admin/user-ban/step-up/route';
import { AuthError } from '@/lib/auth/errors';

const SECRET = 'user-ban-step-up-test-secret';
const ADMIN_ID = 'admin-1';

function post(body: unknown): NextRequest {
  return new NextRequest('http://localhost:3000/api/admin/user-ban/step-up', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function answer(body: unknown) {
  const response = await POST(post(body));
  return {
    status: response.status,
    headers: response.headers,
    body: (await response.json()) as Record<string, unknown>,
  };
}

beforeEach(() => {
  mockRedisStore.clear();
  mockRedisDown = false;
  jest.clearAllMocks();
  process.env['NEXTAUTH_SECRET'] = SECRET;
  mockRequireAdmin.mockResolvedValue({
    user: { id: ADMIN_ID, role: 'ADMIN' },
  });
  mockUserFindUnique.mockResolvedValue({
    id: ADMIN_ID,
    twoFactorEnabled: true,
    twoFactorSecret: 'encrypted-secret',
  });
  mockDecryptSecret.mockReturnValue('plain-totp-secret');
  mockVerifyTOTP.mockReturnValue(true);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/user-ban/step-up', () => {
  it('gives a confirmed admin a token for the ban actions, no-store', async () => {
    const { status, headers, body } = await answer({ code: '123456' });

    expect(status).toBe(200);
    expect(headers.get('cache-control')).toBe('no-store');
    expect(body['expiresInSeconds']).toBe(120);
    const payload = jwt.verify(body['stepUpToken'] as string, SECRET, {
      audience: 'operation-service:user-ban',
      issuer: 'davintrade-2fa',
    }) as jwt.JwtPayload;
    expect(payload.sub).toBe(ADMIN_ID);
    expect(payload['purpose']).toBe('user_ban_stepup');
  });

  it('refuses a caller requireAdmin refuses, before anything else', async () => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('No', 'ADMIN_MFA_REQUIRED', 403)
    );
    const { status, body } = await answer({ code: '123456' });
    expect(status).toBe(403);
    expect(body['code']).toBe('ADMIN_MFA_REQUIRED');
    expect(mockUserFindUnique).not.toHaveBeenCalled();
    expect(mockRedis.incr).not.toHaveBeenCalled();
  });

  it.each([{}, { code: '12345' }, { code: 'abcdef' }, 'not json'])(
    'refuses the body %j without counting an attempt',
    async (input) => {
      const { status } = await answer(input);
      expect(status).toBe(400);
      expect(mockRedis.incr).not.toHaveBeenCalled();
    }
  );

  it('refuses a wrong code', async () => {
    mockVerifyTOTP.mockReturnValue(false);
    const { status, body } = await answer({ code: '000000' });
    expect(status).toBe(400);
    expect(body['code']).toBe('INVALID_CODE');
    expect(body['stepUpToken']).toBeUndefined();
  });

  it('refuses a code that was already used', async () => {
    expect((await answer({ code: '123456' })).status).toBe(200);
    const second = await answer({ code: '123456' });
    expect(second.status).toBe(400);
    expect(second.body['code']).toBe('INVALID_CODE');
  });

  it('stops after five wrong codes', async () => {
    mockVerifyTOTP.mockReturnValue(false);
    for (let i = 0; i < 5; i += 1) {
      expect((await answer({ code: '000000' })).status).toBe(400);
    }
    mockVerifyTOTP.mockReturnValue(true);
    const sixth = await answer({ code: '123456' });
    expect(sixth.status).toBe(429);
    expect(sixth.body['code']).toBe('STEP_UP_RATE_LIMITED');
    expect(sixth.headers.get('retry-after')).toBeTruthy();
  });

  it('refuses an admin without two-factor', async () => {
    mockUserFindUnique.mockResolvedValue({
      id: ADMIN_ID,
      twoFactorEnabled: false,
      twoFactorSecret: null,
    });
    const { status, body } = await answer({ code: '123456' });
    expect(status).toBe(403);
    expect(body['code']).toBe('ADMIN_2FA_REQUIRED');
  });

  it('fails closed when Redis is down', async () => {
    mockRedisDown = true;
    const { status, body } = await answer({ code: '123456' });
    expect(status).toBe(503);
    expect(body['code']).toBe('STEP_UP_UNAVAILABLE');
    expect(body['stepUpToken']).toBeUndefined();
  });
});
