/**
 * @jest-environment node
 */
/**
 * The routes through which a browser gets or refreshes a session record the device's country.
 * Password sign-ins mint their `UserSession` row in operation-service, which never sees the
 * platform's country header, so the monolith writes it onto that row afterwards.
 */
import type { NextRequest } from 'next/server';

const mockUpdateMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    userSession: {
      updateMany: (...a: unknown[]) => mockUpdateMany(...a),
      findMany: jest.fn(async () => []),
    },
  },
}));

// jest.config.js maps `next-auth` and every `next-auth/*` import to one stub.
const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
  decode: jest.fn(async () => ({ id: 'user-1', sid: 'sess-1' })),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
jest.mock('@/lib/auth/session-version', () => ({ endAllSessions: jest.fn() }));

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    set: jest.fn(),
    delete: jest.fn(),
    get: () => ({ value: 'cookie-value' }),
  })),
  headers: jest.fn(),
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
  throttleKeys: { loginIp: (ip: string) => ip },
}));

const mockForward = jest.fn();
jest.mock('@/lib/operation-service/write-routes', () => ({
  forwardRequestToOperationService: (...a: unknown[]) => mockForward(...a),
  OperationServiceError: class extends Error {},
}));

import { POST as login } from '@/app/api/auth/token-login/route';
import { POST as refresh } from '@/app/api/auth/token-refresh/route';
import { GET as listSessions } from '@/app/api/user/sessions/route';

function request(body: unknown = {}, country = 'TH'): NextRequest {
  const headers = new Headers({ 'x-vercel-ip-country': country });
  return {
    json: async () => body,
    headers,
    cookies: { get: () => ({ value: 'cookie-value' }) },
  } as unknown as NextRequest;
}

function operationServiceAnswers(status: number, body: unknown): void {
  global.fetch = jest.fn(
    async () => new Response(JSON.stringify(body), { status })
  );
}

const THE_WRITE = {
  where: { id: 'sess-1', userId: 'user-1', isActive: true },
  data: { country: 'TH' },
};

const credentials = { email: 'a@b.test', password: 'secret123' };

beforeAll(() => {
  process.env['NEXTAUTH_SECRET'] = 'test-secret';
});

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdateMany.mockResolvedValue({ count: 1 });
  mockGetServerSession.mockResolvedValue({ user: { id: 'user-1' } });
  mockForward.mockResolvedValue({ status: 200, body: { sessions: [] } });
  delete process.env['MIGRATE_USER_SESSIONS'];
});

describe('POST /api/auth/token-login', () => {
  it('records the country on the row of the new session', async () => {
    operationServiceAnswers(200, {
      accessToken: 'jwe',
      refreshToken: 'raw',
      user: { id: 'user-1' },
    });

    const response = await login(request(credentials));

    expect(response.status).toBe(200);
    expect(mockUpdateMany).toHaveBeenCalledWith(THE_WRITE);
  });

  it('records nothing while the second factor is still owed', async () => {
    operationServiceAnswers(200, { twoFactorRequired: true, token: 't' });

    await login(request(credentials));

    expect(mockUpdateMany).not.toHaveBeenCalled();
  });

  it('records nothing for a refused sign-in', async () => {
    operationServiceAnswers(401, { error: 'INVALID_CREDENTIALS' });

    const response = await login(request(credentials));

    expect(response.status).toBe(401);
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });
});

describe('POST /api/auth/token-refresh', () => {
  it('records the country on the row of the refreshed session', async () => {
    operationServiceAnswers(200, { accessToken: 'jwe', refreshToken: 'raw' });

    const response = await refresh(request());

    expect(response.status).toBe(200);
    expect(mockUpdateMany).toHaveBeenCalledWith(THE_WRITE);
  });

  it('records nothing when the rotation is refused', async () => {
    operationServiceAnswers(401, { error: 'INVALID_TOKEN' });

    await refresh(request());

    expect(mockUpdateMany).not.toHaveBeenCalled();
  });
});

describe('GET /api/user/sessions', () => {
  it('records the country before forwarding to operation-service', async () => {
    process.env['MIGRATE_USER_SESSIONS'] = 'true';

    const response = await listSessions(request());

    expect(response.status).toBe(200);
    expect(mockUpdateMany).toHaveBeenCalledWith(THE_WRITE);
    expect(mockForward).toHaveBeenCalled();
  });

  it('passes the country to the tracker when it is not forwarded', async () => {
    await listSessions(request());

    expect(mockUpdateMany.mock.calls[0][0].data).toMatchObject({
      country: 'TH',
      ipAddress: 'Unknown',
    });
    expect(mockForward).not.toHaveBeenCalled();
  });
});
