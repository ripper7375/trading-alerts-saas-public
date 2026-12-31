/**
 * @jest-environment node
 */
/**
 * Order UB-5a: the e-mail sign-in and sign-up bridge routes ask for the browser record once they
 * have succeeded, and only then.
 *
 * @module __tests__/api/auth/identity-record-routes.test
 */

import type { NextRequest } from 'next/server';

const mockSchedule = jest.fn(async () => undefined);
jest.mock('@/lib/identity/record', () => ({
  scheduleIdentityRecord: (...a: unknown[]) => mockSchedule(...(a as [])),
}));

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    set: jest.fn(),
    get: jest.fn(),
    delete: jest.fn(),
  })),
}));

jest.mock('@/lib/csrf', () => ({
  validateOrigin: jest.fn(async () => true),
  csrfErrorResponse: jest.fn(),
}));

jest.mock('@/lib/auth/auth-throttle', () => ({
  LOGIN_IP_LIMIT: 20,
  LOGIN_WINDOW_SECONDS: 900,
  clientIp: () => null,
  release: jest.fn(),
  reserve: jest.fn(),
  throttleKeys: { loginIp: () => 'k' },
}));

jest.mock('@/lib/auth/appeal-ticket', () => ({
  clearAppealTicket: jest.fn(async () => undefined),
  issueAppealTicket: jest.fn(async () => undefined),
}));

jest.mock('@/lib/auth/session-tracker', () => ({
  recordSessionCountry: jest.fn(async () => undefined),
}));

jest.mock('@/lib/security/turnstile', () => ({
  TURNSTILE_FAILED_CODE: 'TURNSTILE_FAILED',
  verifyTurnstile: jest.fn(async () => ({ ok: true })),
}));

jest.mock('@/lib/db/prisma', () => ({ __esModule: true, prisma: {} }));

import { POST as login } from '@/app/api/auth/token-login/route';
import { POST as register } from '@/app/api/auth/token-register/route';

const request = (body: unknown): NextRequest =>
  ({
    json: async () => body,
    headers: { get: () => null },
  }) as unknown as NextRequest;

const answer = (status: number, body: unknown): void => {
  global.fetch = jest.fn(
    async () => new Response(JSON.stringify(body), { status })
  ) as never;
};

const CREDENTIALS = { email: 'a@b.com', password: 'Sup3r$ecret1' };

beforeEach(() => mockSchedule.mockClear());

describe('POST /api/auth/token-login', () => {
  it('records a sign-in for the account that signed in', async () => {
    answer(200, {
      accessToken: 'jwe',
      refreshToken: 'refresh',
      user: { id: 'user-7' },
    });

    const response = await login(request(CREDENTIALS));

    expect(response.status).toBe(200);
    expect(mockSchedule).toHaveBeenCalledTimes(1);
    expect(mockSchedule).toHaveBeenCalledWith('user-7', 'LOGIN');
  });

  it.each([
    ['the second factor is still owed', 200, { twoFactorRequired: true }],
    ['the password is wrong', 401, { error: 'INVALID_CREDENTIALS' }],
  ])('records nothing when %s', async (_name, status, body) => {
    answer(status, body);

    await login(request(CREDENTIALS));

    expect(mockSchedule).not.toHaveBeenCalled();
  });
});

describe('POST /api/auth/token-register', () => {
  it('records a sign-up for the new account', async () => {
    answer(201, { userId: 'user-8', message: 'ok', autoVerified: false });

    const response = await register(request(CREDENTIALS));

    expect(response.status).toBe(201);
    expect(mockSchedule).toHaveBeenCalledTimes(1);
    expect(mockSchedule).toHaveBeenCalledWith('user-8', 'SIGNUP');
  });

  it('records nothing when the sign-up is refused', async () => {
    answer(409, { error: 'ACCOUNT_EXISTS', message: 'exists' });

    await register(request(CREDENTIALS));

    expect(mockSchedule).not.toHaveBeenCalled();
  });
});
