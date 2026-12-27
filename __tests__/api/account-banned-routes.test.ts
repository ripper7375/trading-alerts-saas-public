/**
 * @jest-environment node
 */
/**
 * UB-2a: the two token routes name a banned account (`code: 'ACCOUNT_BANNED'`, 403), and a banned
 * or terminated account cannot cancel its deletion request (UB-F4).
 */
import type { NextRequest } from 'next/server';

const mockCookieStore = { set: jest.fn(), get: jest.fn(), delete: jest.fn() };
jest.mock('next/headers', () => ({
  cookies: jest.fn(() => Promise.resolve(mockCookieStore)),
  headers: jest.fn(),
}));
jest.mock('@/lib/csrf', () => ({
  validateOrigin: jest.fn(() => Promise.resolve(true)),
  csrfErrorResponse: jest.fn(),
}));

const mockUserFindUnique = jest.fn();
const mockRequestFindUnique = jest.fn();
const mockTransaction = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    accountDeletionRequest: {
      findUnique: (...a: unknown[]) => mockRequestFindUnique(...a),
    },
    $transaction: (...a: unknown[]) => mockTransaction(...a),
  },
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/operation-service/flags', () => ({
  shouldUseOperationServiceForUserProfile: () => false,
}));
jest.mock('@/lib/auth/auth-throttle', () => ({
  ...jest.requireActual('@/lib/auth/auth-throttle'),
  reserve: jest.fn(async () => ({ blocked: false, retryAfterSeconds: 0 })),
  release: jest.fn(async () => undefined),
}));

import { POST as tokenLogin } from '@/app/api/auth/token-login/route';
import { POST as tokenRefresh } from '@/app/api/auth/token-refresh/route';
import { POST as deletionCancel } from '@/app/api/user/account/deletion-cancel/route';

const originalFetch = global.fetch;

function serviceAnswers(status: number, body: unknown): void {
  global.fetch = jest.fn(
    async () => new Response(JSON.stringify(body), { status })
  ) as unknown as typeof fetch;
}

function request(body: unknown = {}): NextRequest {
  return {
    headers: { get: () => null },
    json: async () => body,
  } as unknown as NextRequest;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCookieStore.get.mockReturnValue({ value: 'raw-refresh' });
  jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterAll(() => {
  global.fetch = originalFetch;
});

describe.each([
  ['token-login', tokenLogin, { email: 'a@example.com', password: 'x' }],
  ['token-refresh', tokenRefresh, {}],
])('POST /api/auth/%s', (_name, route, body) => {
  it('answers 403 with code ACCOUNT_BANNED for a banned account', async () => {
    serviceAnswers(403, {
      error: 'ACCOUNT_BANNED',
      message: 'ACCOUNT_BANNED',
    });

    const response = await route(request(body));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: 'ACCOUNT_BANNED',
      code: 'ACCOUNT_BANNED',
      message: 'ACCOUNT_BANNED',
    });
  });

  it('adds no code to another refusal', async () => {
    serviceAnswers(403, {
      error: 'ACCOUNT_DEACTIVATED',
      message: 'This account is deactivated',
    });

    const response = await route(request(body));

    await expect(response.json()).resolves.toEqual({
      error: 'ACCOUNT_DEACTIVATED',
      message: 'This account is deactivated',
    });
  });
});

describe('POST /api/user/account/deletion-cancel', () => {
  const pending = {
    id: 'req-1',
    userId: 'user-1',
    status: 'PENDING',
    confirmedAt: null,
  };

  beforeEach(() => {
    mockRequestFindUnique.mockResolvedValue(pending);
    mockTransaction.mockResolvedValue(true);
  });

  it.each(['BANNED', 'TERMINATED'])(
    'refuses a %s account and changes nothing',
    async (accountStatus) => {
      mockUserFindUnique.mockResolvedValue({ role: 'USER', accountStatus });

      const response = await deletionCancel(request({ token: 'tok-1' }));

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        code: 'ACCOUNT_BANNED',
      });
      expect(mockUserFindUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: { role: true, accountStatus: true },
      });
      expect(mockTransaction).not.toHaveBeenCalled();
    }
  );

  it('cancels as before for an active account', async () => {
    mockUserFindUnique.mockResolvedValue({
      role: 'USER',
      accountStatus: 'ACTIVE',
    });

    const response = await deletionCancel(request({ token: 'tok-1' }));

    expect(response.status).toBe(200);
    expect(mockTransaction).toHaveBeenCalledTimes(1);
  });
});

// The refresh clears both cookies, so it must say why before the browser forgets who it was.
describe('the notice after a refused refresh', () => {
  const noticeWrites = () =>
    mockCookieStore.set.mock.calls.filter(
      ([name]) => name === 'dt-account-suspended'
    );

  it('is left for a banned account', async () => {
    serviceAnswers(403, {
      error: 'ACCOUNT_BANNED',
      message: 'ACCOUNT_BANNED',
    });

    await tokenRefresh(request({}));

    expect(noticeWrites()).toEqual([
      ['dt-account-suspended', '1', expect.objectContaining({ maxAge: 600 })],
    ]);
  });

  it('is not left for another refusal', async () => {
    serviceAnswers(403, {
      error: 'ACCOUNT_DEACTIVATED',
      message: 'This account is deactivated',
    });

    await tokenRefresh(request({}));

    expect(noticeWrites()).toEqual([]);
  });
});
