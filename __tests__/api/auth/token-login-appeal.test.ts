/**
 * @jest-environment node
 */
/**
 * UB-4c: token-login is a proof point too. operation-service answers ACCOUNT_BANNED only after the
 * password or the 2FA completion was right; then, and only then, the appeal ticket is set. A session
 * removes it.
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
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
  },
}));

const mockIssue = jest.fn();
const mockClear = jest.fn();
jest.mock('@/lib/auth/appeal-ticket', () => ({
  issueAppealTicket: (...a: unknown[]) => mockIssue(...a),
  clearAppealTicket: (...a: unknown[]) => mockClear(...a),
}));

jest.mock('@/lib/auth/session-tracker', () => ({
  recordSessionCountry: jest.fn(async () => undefined),
}));

jest.mock('@/lib/auth/auth-throttle', () => ({
  ...jest.requireActual('@/lib/auth/auth-throttle'),
  reserve: jest.fn(async () => ({ blocked: false, retryAfterSeconds: 0 })),
  release: jest.fn(async () => undefined),
}));

const mockVerifyToken = jest.fn();
jest.mock('@/lib/auth/two-factor-token', () => ({
  ...jest.requireActual('@/lib/auth/two-factor-token'),
  verifyTwoFactorToken: (...a: unknown[]) => mockVerifyToken(...a),
}));

import { POST } from '@/app/api/auth/token-login/route';

const originalFetch = global.fetch;

function serviceAnswers(status: number, body: unknown): void {
  global.fetch = jest.fn(
    async () => new Response(JSON.stringify(body), { status })
  ) as unknown as typeof fetch;
}

function request(body: unknown): NextRequest {
  return {
    headers: { get: () => null },
    json: async () => body,
  } as unknown as NextRequest;
}

const BANNED = { error: 'ACCOUNT_BANNED', message: 'ACCOUNT_BANNED' };

beforeEach(() => {
  jest.clearAllMocks();
  mockUserFindUnique.mockResolvedValue({ id: 'user-1' });
  mockVerifyToken.mockReturnValue({ userId: 'user-2', jti: 'jti-2' });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(() => {
  global.fetch = originalFetch;
});

describe('a banned account', () => {
  it('gets a ticket, found by the address the password belongs to', async () => {
    serviceAnswers(403, BANNED);

    const response = await POST(
      request({ email: ' Alice@Example.com ', password: 'right' })
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      ...BANNED,
      code: 'ACCOUNT_BANNED',
    });
    expect(mockUserFindUnique).toHaveBeenCalledWith({
      where: { email: 'alice@example.com' },
      select: { id: true },
    });
    expect(mockIssue).toHaveBeenCalledWith('user-1');
  });

  it('gets a ticket after the 2FA completion, for the account the completion names', async () => {
    serviceAnswers(403, BANNED);

    await POST(
      request({ email: '__2fa_verified__', password: 'completion-token' })
    );

    expect(mockVerifyToken).toHaveBeenCalledWith(
      'completion-token',
      '2fa_verified'
    );
    expect(mockUserFindUnique).not.toHaveBeenCalled();
    expect(mockIssue).toHaveBeenCalledWith('user-2');
  });

  it.each([
    [
      'the account cannot be read',
      () => mockUserFindUnique.mockRejectedValue(new Error('db')),
    ],
    [
      'there is no such account',
      () => mockUserFindUnique.mockResolvedValue(null),
    ],
  ])('is refused all the same when %s', async (_name, arrange) => {
    serviceAnswers(403, BANNED);
    arrange();

    const response = await POST(
      request({ email: 'alice@example.com', password: 'right' })
    );

    expect(response.status).toBe(403);
    expect(mockIssue).not.toHaveBeenCalled();
  });

  it('is refused all the same when the completion cannot be read', async () => {
    serviceAnswers(403, BANNED);
    mockVerifyToken.mockImplementation(() => {
      throw new Error('bad token');
    });

    const response = await POST(
      request({ email: '__2fa_verified__', password: 'completion-token' })
    );

    expect(response.status).toBe(403);
    expect(mockIssue).not.toHaveBeenCalled();
  });
});

describe('no ticket', () => {
  it.each([
    [401, { error: 'INVALID_CREDENTIALS', message: 'x' }],
    [403, { error: 'ACCOUNT_DEACTIVATED', message: 'x' }],
    [429, { error: 'RATE_LIMITED', message: 'x' }],
    [500, { error: 'SERVER_ERROR', message: 'x' }],
  ])('for a %d %p', async (status, body) => {
    serviceAnswers(status, body);

    await POST(request({ email: 'alice@example.com', password: 'x' }));

    expect(mockIssue).not.toHaveBeenCalled();
    expect(mockClear).not.toHaveBeenCalled();
  });

  it('for a 2FA challenge, which is not yet a session', async () => {
    serviceAnswers(200, { twoFactorRequired: true, token: 'challenge' });

    await POST(request({ email: 'alice@example.com', password: 'right' }));

    expect(mockIssue).not.toHaveBeenCalled();
    expect(mockClear).not.toHaveBeenCalled();
  });
});

describe('a session', () => {
  it('removes the ticket', async () => {
    serviceAnswers(200, {
      accessToken: 'a',
      refreshToken: 'r',
      user: {
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'FREE',
        role: 'USER',
        isAffiliate: false,
      },
    });

    const response = await POST(
      request({ email: 'alice@example.com', password: 'right' })
    );

    expect(response.status).toBe(200);
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(mockIssue).not.toHaveBeenCalled();
  });
});
