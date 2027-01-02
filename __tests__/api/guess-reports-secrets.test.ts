/**
 * @jest-environment node
 */
/**
 * UB-6c1: the routes that check a password or a one-time code for a signed-in account report a
 * wrong or limit-refused attempt, and answer exactly as they did. The attempt limits are the real
 * ones, on an in-memory Redis.
 */

import { NextRequest } from 'next/server';

const mockEmit = jest.fn();
const mockAfterTasks: Array<() => unknown> = [];
let mockAfterBroken = false;

jest.mock('server-only', () => ({}));
jest.mock('next/server', () => ({
  ...jest.requireActual('next/server'),
  after: (task: () => unknown) => {
    if (mockAfterBroken) throw new Error('outside a request');
    mockAfterTasks.push(task);
  },
}));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
}));

const mockRedisStore = new Map<string, { value: string; ttl: number }>();
let mockRedisDown = false;
const mockRedisGuard = (): void => {
  if (mockRedisDown) throw new Error('redis down');
};
const mockRedis = {
  set: async (key: string, value: string, ...args: unknown[]) => {
    mockRedisGuard();
    if (args.includes('NX') && mockRedisStore.has(key)) return null;
    mockRedisStore.set(key, { value, ttl: Number(args[1] ?? -1) });
    return 'OK';
  },
  incr: async (key: string) => {
    mockRedisGuard();
    const next = Number(mockRedisStore.get(key)?.value ?? '0') + 1;
    const ttl = mockRedisStore.get(key)?.ttl ?? -1;
    mockRedisStore.set(key, { value: String(next), ttl });
    return next;
  },
  ttl: async (key: string) => {
    mockRedisGuard();
    return mockRedisStore.get(key)?.ttl ?? -2;
  },
  expire: async (key: string, ttl: number) => {
    mockRedisGuard();
    const entry = mockRedisStore.get(key);
    if (entry) entry.ttl = ttl;
    return entry ? 1 : 0;
  },
  del: async (key: string) => {
    mockRedisGuard();
    return mockRedisStore.delete(key) ? 1 : 0;
  },
};
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => mockRedis,
}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAffiliate: async () => mockSession(),
}));
const mockRateRefusal = jest.fn();
jest.mock('@/lib/security/user-ban/rate-refusal', () => ({
  reportRateRefusal: (...a: unknown[]) => mockRateRefusal(...a),
}));
jest.mock('@/lib/reseller/guard', () => ({
  __esModule: true,
  requireReseller: async () => ({ session: await mockSession() }),
}));
jest.mock('@/lib/reseller/wise-payout', () => ({
  __esModule: true,
  requireResellerWisePayout: () => {},
}));
const mockRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  __esModule: true,
  checkRateLimit: (...a: unknown[]) => mockRateLimit(...a),
}));

const mockFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: {
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
      update: async () => ({ id: 'user-1' }),
    },
  },
}));
jest.mock('@/lib/auth/session-version', () => ({
  __esModule: true,
  withSessionBump: async () => undefined,
}));
const mockCompare = jest.fn();
jest.mock('bcryptjs', () => ({
  __esModule: true,
  compare: (...a: unknown[]) => mockCompare(...a),
  hash: async () => 'new-hash',
}));
const mockVerifyTOTP = jest.fn();
jest.mock('@/lib/auth/two-factor', () => ({
  __esModule: true,
  verifyTOTP: (...a: unknown[]) => mockVerifyTOTP(...a),
  decryptSecret: () => 'secret',
  generateBackupCodes: async () => ({ plainCodes: [], hashedCodes: [] }),
  formatBackupCodesForDisplay: () => [],
}));
jest.mock('@/lib/email/email', () => ({ __esModule: true }));
jest.mock('@/lib/security/device-detection', () => ({
  __esModule: true,
  getSecurityPreferences: async () => ({ passwordChangeAlerts: false }),
  getLoginContext: async () => ({ ipAddress: 'x', location: {} }),
  formatLocation: () => 'x',
}));

let mockForwarding = false;
const mockForward = jest.fn();
jest.mock('@/lib/operation-service/flags', () => ({
  __esModule: true,
  shouldUseOperationServiceForUser2FA: () => mockForwarding,
  shouldUseOperationServiceForUserProfile: () => mockForwarding,
}));
jest.mock('@/lib/operation-service/write-routes', () => {
  class OperationServiceError extends Error {
    constructor(
      readonly status: number,
      readonly body: Record<string, unknown>
    ) {
      super('refused');
    }
  }
  return {
    __esModule: true,
    OperationServiceError,
    forwardRequestToOperationService: (...a: unknown[]) => mockForward(...a),
  };
});

import { POST as affiliateStepUp } from '@/app/api/affiliate/payout-step-up/route';
import { POST as resellerStepUp } from '@/app/api/reseller/payout-step-up/route';
import { POST as backupCodes } from '@/app/api/user/2fa/backup-codes/route';
import { POST as disable } from '@/app/api/user/2fa/disable/route';
import { POST as verifySetup } from '@/app/api/user/2fa/verify-setup/route';
import { POST as changePassword } from '@/app/api/user/password/route';
import { OperationServiceError } from '@/lib/operation-service/write-routes';

const PASSWORD = 'Typed-Password-9';
const NEW_PASSWORD = 'Another-Password-7';
const CODE = '482913';

const post = (path: string, body: unknown): NextRequest =>
  new NextRequest(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'sec-fetch-site': 'same-origin',
    },
    body: JSON.stringify(body),
  });

const account = (over: Record<string, unknown> = {}): void => {
  mockFindUnique.mockResolvedValue({
    id: 'user-1',
    email: 'user@example.com',
    name: 'User',
    password: 'bcrypt-hash',
    twoFactorEnabled: true,
    twoFactorSecret: 'encrypted',
    ...over,
  });
};

/** What the route answered, and what was reported about it. */
async function answerOf(response: Response): Promise<{
  status: number;
  body: Record<string, unknown>;
  retryAfter: string | null;
  reports: Array<Record<string, unknown>>;
}> {
  for (const task of mockAfterTasks.splice(0)) await task();
  const reports = mockEmit.mock.calls.map(
    ([draft]) => draft as Record<string, unknown>
  );
  mockEmit.mockClear();
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    retryAfter: response.headers.get('retry-after'),
    reports,
  };
}

const expectOneReport = (
  reports: Array<Record<string, unknown>>,
  status: number,
  route: string
): void => {
  expect(reports).toHaveLength(1);
  expect(reports[0]).toMatchObject({
    ruleId: 'UB-AUTH-001',
    actorId: 'user-1',
    attributable: true,
    ctx: { method: 'POST', route, status },
  });
  const sent = JSON.stringify(reports[0]);
  for (const typed of [PASSWORD, NEW_PASSWORD, CODE]) {
    expect(sent).not.toContain(typed);
  }
};

beforeAll(() => {
  process.env['NEXTAUTH_SECRET'] = 'test-secret';
});

beforeEach(() => {
  jest.clearAllMocks();
  mockAfterTasks.length = 0;
  mockAfterBroken = false;
  mockRedisDown = false;
  mockForwarding = false;
  mockRedisStore.clear();
  mockSession.mockResolvedValue({ user: { id: 'user-1', role: 'USER' } });
  mockRateLimit.mockResolvedValue({ success: true, reset: 60 });
  mockCompare.mockResolvedValue(true);
  mockVerifyTOTP.mockReturnValue(true);
  account();
});

const stepUp = { password: PASSWORD, code: CODE };

describe.each([
  ['/api/affiliate/payout-step-up', affiliateStepUp],
  ['/api/reseller/payout-step-up', resellerStepUp],
])('%s', (route, POST) => {
  const call = async () => answerOf(await POST(post(route, stepUp)));

  it('reports a wrong password, answering as before', async () => {
    mockCompare.mockResolvedValue(false);
    const answer = await call();
    expect(answer.status).toBe(401);
    expect(answer.body).toEqual({
      error: 'Incorrect password',
      code: 'INVALID_PASSWORD',
    });
    expectOneReport(answer.reports, 401, route);
  });

  it('reports a wrong code, answering as before', async () => {
    mockVerifyTOTP.mockReturnValue(false);
    const answer = await call();
    expect(answer.status).toBe(400);
    expect(answer.body).toEqual({
      error: 'Invalid verification code',
      code: 'INVALID_CODE',
    });
    expectOneReport(answer.reports, 400, route);
  });

  it('reports the attempts the limit refuses, and the limit is unchanged', async () => {
    mockCompare.mockResolvedValue(false);
    const answers = [];
    for (let i = 0; i < 7; i += 1) answers.push(await call());

    expect(answers.map((a) => a.status)).toEqual([
      401, 401, 401, 401, 401, 429, 429,
    ]);
    expect(answers[5]!.body).toEqual({
      error: 'Too many attempts. Try again later.',
      code: 'STEP_UP_RATE_LIMITED',
    });
    expect(answers[5]!.retryAfter).toBe('900');
    expectOneReport(answers[5]!.reports, 429, route);
    expect(answers.flatMap((a) => a.reports)).toHaveLength(7);
  });

  it('reports nothing for a right password and code', async () => {
    const answer = await call();
    expect(answer.status).toBe(200);
    expect(answer.reports).toEqual([]);
  });

  it.each([
    ['no code typed', 400, {}, { password: PASSWORD }],
    ['an account with no password', 403, { password: null }, stepUp],
    ['a code that is not a 2FA secret', 500, { twoFactorSecret: null }, stepUp],
    ['no password in the request', 400, {}, {}],
  ])('reports nothing for %s', async (_name, status, over, body) => {
    account(over);
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const answer = await answerOf(await POST(post(route, body)));
    error.mockRestore();
    expect(answer.status).toBe(status);
    expect(answer.reports).toEqual([]);
  });

  it('reports nothing while the attempts cannot be counted', async () => {
    mockRedisDown = true;
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const answer = await call();
    error.mockRestore();
    expect(answer.status).toBe(503);
    expect(answer.reports).toEqual([]);
  });

  it('reports nothing for an administrator', async () => {
    mockSession.mockResolvedValue({ user: { id: 'user-1', role: 'ADMIN' } });
    mockCompare.mockResolvedValue(false);
    const answer = await call();
    expect(answer.status).toBe(401);
    expect(answer.reports).toEqual([]);
  });

  it('answers the same when the report cannot be made', async () => {
    mockCompare.mockResolvedValue(false);
    mockAfterBroken = true;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const answer = await call();
    warn.mockRestore();
    expect(answer.status).toBe(401);
    expect(answer.body).toEqual({
      error: 'Incorrect password',
      code: 'INVALID_PASSWORD',
    });
  });
});

describe('the reseller portal budget of step-ups', () => {
  it('is a refused attempt too, answered as before', async () => {
    mockRateLimit.mockResolvedValue({ success: false, reset: 120 });
    const answer = await answerOf(
      await resellerStepUp(post('/api/reseller/payout-step-up', stepUp))
    );
    expect(answer.status).toBe(429);
    expect(answer.body).toMatchObject({ code: 'RATE_LIMITED' });
    expectOneReport(answer.reports, 429, '/api/reseller/payout-step-up');
    // Reported once, as a guess: not again as a refusal for rate (UB-7c3a).
    expect(mockRateRefusal).not.toHaveBeenCalled();
  });
});

const secrets = {
  password: PASSWORD,
  code: CODE,
};
const passwords = {
  currentPassword: PASSWORD,
  newPassword: NEW_PASSWORD,
};

describe.each([
  {
    route: '/api/user/2fa/disable',
    POST: disable,
    body: secrets,
    before: () => account(),
    wrong: () => mockCompare.mockResolvedValue(false),
    refusal: [401, { error: 'Incorrect password' }] as const,
    limited: true,
  },
  {
    route: '/api/user/2fa/backup-codes',
    POST: backupCodes,
    body: { password: PASSWORD },
    before: () => account(),
    wrong: () => mockCompare.mockResolvedValue(false),
    refusal: [401, { error: 'Incorrect password' }] as const,
    limited: true,
  },
  {
    route: '/api/user/2fa/verify-setup',
    POST: verifySetup,
    body: { code: CODE },
    before: () => account({ twoFactorEnabled: false }),
    wrong: () => mockVerifyTOTP.mockReturnValue(false),
    refusal: [
      400,
      { error: 'Invalid verification code. Please try again.' },
    ] as const,
    limited: false,
  },
  {
    route: '/api/user/password',
    POST: changePassword,
    body: passwords,
    before: () => account(),
    wrong: () => mockCompare.mockResolvedValue(false),
    refusal: [401, { error: 'Current password is incorrect' }] as const,
    limited: true,
  },
])('$route', ({ route, POST, body, before, wrong, refusal, limited }) => {
  const call = async () => answerOf(await POST(post(route, body)));

  beforeEach(() => before());

  it('reports a wrong secret, answering as before', async () => {
    wrong();
    const answer = await call();
    expect([answer.status, answer.body]).toEqual(refusal);
    expectOneReport(answer.reports, refusal[0], route);
  });

  it('answers the same when the report cannot be made', async () => {
    wrong();
    mockAfterBroken = true;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const answer = await call();
    warn.mockRestore();
    expect([answer.status, answer.body]).toEqual(refusal);
  });

  // The 2FA setup check has no attempt limit of its own.
  if (limited) {
    it('reports the attempts the limit refuses, and the limit is unchanged', async () => {
      wrong();
      const answers = [];
      for (let i = 0; i < 6; i += 1) answers.push(await call());
      expect(answers.map((a) => a.status)).toEqual([
        401, 401, 401, 401, 401, 429,
      ]);
      expect(answers[5]!.retryAfter).toBe('900');
      expectOneReport(answers[5]!.reports, 429, route);
    });
  }

  it('reports nothing for a request it cannot read', async () => {
    const answer = await answerOf(await POST(post(route, { other: 1 })));
    expect(answer.status).toBe(400);
    expect(answer.reports).toEqual([]);
  });

  describe('when operation-service checks the secret', () => {
    beforeEach(() => {
      mockForwarding = true;
    });

    const refused = (status: number, message: string): void => {
      mockForward.mockRejectedValue(
        new OperationServiceError(status, {
          statusCode: status,
          message,
          error: 'x',
        })
      );
    };
    const words: Record<string, [number, string]> = {
      '/api/user/2fa/disable': [401, 'Incorrect password'],
      '/api/user/2fa/backup-codes': [401, 'Incorrect password'],
      '/api/user/2fa/verify-setup': [
        400,
        'Invalid verification code. Please try again.',
      ],
      '/api/user/password': [401, 'Current password is incorrect'],
    };

    it('reports what it refuses as wrong, passing its answer on', async () => {
      const [status, message] = words[route]!;
      refused(status, message);
      const answer = await call();
      expect(answer.status).toBe(status);
      expect(answer.body).toEqual({
        statusCode: status,
        message,
        error: 'x',
      });
      expectOneReport(answer.reports, status, route);
    });

    it('reports what its limit refuses', async () => {
      refused(429, 'Too many failed attempts. Please try again later.');
      const answer = await call();
      expect(answer.status).toBe(429);
      expectOneReport(answer.reports, 429, route);
    });

    it.each([
      [401, 'Unauthorized'],
      [503, 'Service temporarily unavailable. Please try again later.'],
    ])('reports nothing for its %i "%s"', async (status, message) => {
      refused(status, message);
      const answer = await call();
      expect(answer.status).toBe(status);
      expect(answer.reports).toEqual([]);
    });

    it('reports nothing for a success', async () => {
      mockForward.mockResolvedValue({ status: 200, body: { success: true } });
      const answer = await call();
      expect(answer.status).toBe(200);
      expect(answer.reports).toEqual([]);
    });
  });
});
