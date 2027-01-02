/**
 * @jest-environment node
 */

/**
 * POST /api/remittance/agent/step-up (Milestone 3, D-5): only an active agent, only with
 * two-factor authentication on, only with a current code; never through an admin check.
 */

jest.mock('server-only', () => ({}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));

const mockPrisma = {
  user: { findUnique: jest.fn() },
  remittanceAgent: { findUnique: jest.fn() },
};
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return mockPrisma;
  },
}));

const mockVerify = jest.fn();
jest.mock('@/lib/auth/two-factor', () => ({
  decryptSecret: (value: string) => value,
  verifyTOTP: (...a: unknown[]) => mockVerify(...a),
}));
jest.mock('@/lib/security/user-ban/guess-signal', () => ({
  reportSecretGuess: jest.fn(),
}));

const mockReserve = jest.fn();
const mockConsume = jest.fn();
jest.mock('@/lib/auth/two-factor-token', () => {
  const actual = jest.requireActual('@/lib/auth/two-factor-token');
  return {
    ...actual,
    reserveStepUpAttempt: (...a: unknown[]) => mockReserve(...a),
    clearStepUpAttempts: jest.fn(),
    consumeOnce: (...a: unknown[]) => mockConsume(...a),
  };
});
jest.mock('@/lib/redis/client', () => ({ getRedisClient: jest.fn() }));

import jwt from 'jsonwebtoken';
import { NextRequest } from 'next/server';

import { POST } from '@/app/api/remittance/agent/step-up/route';
import { TwoFactorUnavailableError } from '@/lib/auth/two-factor-token';

const SECRET = 'agent-step-up-test-secret';

const request = (body: unknown = { code: '123456' }) =>
  new NextRequest('http://localhost/api/remittance/agent/step-up', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const USER = {
  accountStatus: 'ACTIVE',
  isActive: true,
  deletedAt: null,
  twoFactorEnabled: true,
  twoFactorSecret: 'SECRET',
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  process.env['NEXTAUTH_SECRET'] = SECRET;
  mockSession.mockResolvedValue({ user: { id: 'agent-user' } });
  mockPrisma.user.findUnique.mockResolvedValue(USER);
  mockPrisma.remittanceAgent.findUnique.mockResolvedValue({
    id: 'agent-1',
    status: 'ACTIVE',
  });
  mockReserve.mockResolvedValue({ blocked: false, retryAfterSeconds: 0 });
  mockConsume.mockResolvedValue(true);
  mockVerify.mockReturnValue(true);
});

const codeOf = async (response: Response) =>
  ((await response.json()) as { code?: string }).code;

describe('POST /api/remittance/agent/step-up', () => {
  it('mints a 120-second token for the agent audience only, without any admin check', async () => {
    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const { stepUpToken } = (await response.json()) as { stepUpToken: string };
    const claims = jwt.verify(stepUpToken, SECRET, {
      audience: 'money-service:remittance-agent',
    }) as jwt.JwtPayload;
    expect(claims.sub).toBe('agent-user');
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(120);
    expect(mockRequireAdmin).not.toHaveBeenCalled();
  });

  it('401 without a session', async () => {
    mockSession.mockResolvedValue(null);
    expect((await POST(request())).status).toBe(401);
  });

  it.each([
    [
      'no agent row',
      () => mockPrisma.remittanceAgent.findUnique.mockResolvedValue(null),
    ],
    [
      'a suspended agent',
      () =>
        mockPrisma.remittanceAgent.findUnique.mockResolvedValue({
          id: 'a',
          status: 'SUSPENDED',
        }),
    ],
    [
      'a banned account',
      () =>
        mockPrisma.user.findUnique.mockResolvedValue({
          ...USER,
          accountStatus: 'BANNED',
        }),
    ],
    [
      'a locked account',
      () =>
        mockPrisma.user.findUnique.mockResolvedValue({
          ...USER,
          isActive: false,
        }),
    ],
    [
      'a deleted account',
      () =>
        mockPrisma.user.findUnique.mockResolvedValue({
          ...USER,
          deletedAt: new Date(),
        }),
    ],
  ])('403 REMITTANCE_AGENT_REQUIRED for %s', async (_label, arrange) => {
    arrange();

    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe('REMITTANCE_AGENT_REQUIRED');
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it.each([
    ['2FA off', { twoFactorEnabled: false }],
    ['no 2FA secret', { twoFactorSecret: null }],
  ])(
    '403 TWO_FACTOR_REQUIRED with %s: there is no other way in',
    async (_l, over) => {
      mockPrisma.user.findUnique.mockResolvedValue({ ...USER, ...over });

      const response = await POST(request({ code: '123456', password: 'x' }));

      expect(response.status).toBe(403);
      expect(await codeOf(response)).toBe('TWO_FACTOR_REQUIRED');
      expect(mockReserve).not.toHaveBeenCalled();
    }
  );

  it.each([{}, { code: '12345' }, { password: 'x' }])(
    '400 without a 6-digit code (%p)',
    async (body) => {
      expect((await POST(request(body))).status).toBe(400);
      expect(mockVerify).not.toHaveBeenCalled();
    }
  );

  it('400 for a wrong code and for a code already used', async () => {
    mockVerify.mockReturnValue(false);
    expect(await codeOf(await POST(request()))).toBe('INVALID_CODE');

    mockVerify.mockReturnValue(true);
    mockConsume.mockResolvedValue(false);
    expect(await codeOf(await POST(request()))).toBe('INVALID_CODE');
  });

  it('429 past the attempt budget', async () => {
    mockReserve.mockResolvedValue({ blocked: true, retryAfterSeconds: 60 });

    const response = await POST(request());

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(mockVerify).not.toHaveBeenCalled();
  });

  it('503 while Redis is down, and no token', async () => {
    mockReserve.mockRejectedValue(new TwoFactorUnavailableError());

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(await codeOf(response)).toBe('STEP_UP_UNAVAILABLE');
  });
});
