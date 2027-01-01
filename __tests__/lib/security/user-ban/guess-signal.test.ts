/**
 * @jest-environment node
 */
/**
 * UB-6c1, the report of a refused secret or code: who is charged, what is sent, and that nothing
 * typed is ever read and nothing is ever thrown.
 */

import { parseUbSignalEnvelope } from '@trading-alerts/types/user-ban';

const mockEmit = jest.fn();
const mockAfter = jest.fn();

jest.mock('server-only', () => ({}));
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
  isRedeemGuess,
  reportCodeGuess,
  reportForwardedCodeGuess,
  reportForwardedSecretGuess,
  reportSecretGuess,
} from '@/lib/security/user-ban/guess-signal';
import { REDEEM_STATUS } from '@/lib/reseller/redeem';
import { SAMPLE_REDEEM_STATUS } from '@/lib/sample-code/redeem';

const USER = { id: 'user-1', role: 'USER' };
const TYPED = 'Typed-Password-9';

function request(
  headers: Record<string, string> = {},
  path = '/api/user/password'
): Request {
  return new Request(`https://davintrade.app${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      host: 'davintrade.app',
      origin: 'https://davintrade.app',
      'sec-fetch-site': 'same-origin',
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
      'x-vercel-forwarded-for': '203.0.113.7',
      'x-vercel-ip-country': 'TH',
      'x-vercel-id': 'sin1::abc-123',
      cookie: 'next-auth.session-token=a-session',
      ...headers,
    },
    body: JSON.stringify({ currentPassword: TYPED, code: 'DAVIN-AAA-BBB' }),
  });
}

/** Runs what was handed to `after()` and returns the drafts given to the emitter. */
async function emitted(): Promise<Array<Record<string, unknown>>> {
  for (const [task] of mockAfter.mock.calls) await task();
  return mockEmit.mock.calls.map(([draft]) => draft as Record<string, unknown>);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEmit.mockReset();
  mockFindUnique.mockReset();
  mockFindUnique.mockResolvedValue({ id: 'user-1', role: 'USER' });
});

describe('a refused secret', () => {
  it('is reported for the account, after the response, without what was typed', async () => {
    const req = request();
    reportSecretGuess({ user: USER, request: req, status: 401 });
    expect(mockEmit).not.toHaveBeenCalled();

    const [draft] = await emitted();
    expect(draft).toEqual({
      ruleId: 'UB-AUTH-001',
      actorId: 'user-1',
      attributable: true,
      ctx: {
        method: 'POST',
        route: '/api/user/password',
        status: 401,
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
    expect(JSON.stringify(draft)).not.toContain(TYPED);
    expect(JSON.stringify(draft)).not.toContain('a-session');
    // The body was not read: the route still owns it.
    expect(req.bodyUsed).toBe(false);
  });

  it('fits the shared envelope', async () => {
    reportSecretGuess({ user: USER, request: request(), status: 429 });
    const [draft] = await emitted();
    const { actorId, attributable, ...rest } = draft!;
    expect(
      parseUbSignalEnvelope({
        v: 1,
        id: '01MB5ZH9G0QFABXG9QAH6Q889E',
        ts: '2027-01-01T00:00:00.000Z',
        src: 'web-api',
        authKind: 'cookie',
        userId: actorId,
        attributable,
        ...rest,
      }).success
    ).toBe(true);
  });

  it('is a code guess under its own rule', async () => {
    reportCodeGuess({
      user: USER,
      request: request({}, '/api/reseller/redeem'),
      status: 404,
    });
    await expect(emitted()).resolves.toMatchObject([
      {
        ruleId: 'UB-CODE-001',
        ctx: { route: '/api/reseller/redeem', status: 404 },
      },
    ]);
  });

  it('is not reported for an administrator', async () => {
    reportSecretGuess({
      user: { id: 'admin-1', role: 'ADMIN' },
      request: request(),
      status: 401,
    });
    await expect(emitted()).resolves.toEqual([]);
  });

  // A session that did not complete the second factor reads as a user (WS-20).
  it('is not reported for an administrator whose session reads as a user', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user-1', role: 'ADMIN' });
    reportSecretGuess({ user: USER, request: request(), status: 401 });
    await expect(emitted()).resolves.toEqual([]);
  });

  it('is not reported, and throws nothing, when the account cannot be read', async () => {
    mockFindUnique.mockRejectedValue(new Error('database down'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    reportSecretGuess({ user: USER, request: request(), status: 401 });
    await expect(emitted()).resolves.toEqual([]);
    warn.mockRestore();
  });

  it.each(['cross-site', 'same-site', 'none'])(
    'is not kept when Sec-Fetch-Site is %s: nobody can be charged',
    async (site) => {
      reportSecretGuess({
        user: USER,
        request: request({ 'sec-fetch-site': site }),
        status: 401,
      });
      await expect(emitted()).resolves.toEqual([]);
    }
  );

  it('is not kept from another origin', async () => {
    reportSecretGuess({
      user: USER,
      request: request({ origin: 'https://evil.example' }),
      status: 401,
    });
    await expect(emitted()).resolves.toEqual([]);
  });

  it('is not kept for a prefetch', async () => {
    reportSecretGuess({
      user: USER,
      request: request({ 'sec-purpose': 'prefetch' }),
      status: 401,
    });
    await expect(emitted()).resolves.toEqual([]);
  });

  it('throws nothing when the response cannot be waited for', () => {
    mockAfter.mockImplementationOnce(() => {
      throw new Error('outside a request');
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() =>
      reportSecretGuess({ user: USER, request: request(), status: 401 })
    ).not.toThrow();
    expect(warn.mock.calls.flat().join(' ')).not.toContain(TYPED);
    warn.mockRestore();
  });

  it('throws nothing when the publish fails', async () => {
    mockEmit.mockRejectedValue(new Error(`refused ${TYPED}`));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    reportSecretGuess({ user: USER, request: request(), status: 401 });
    await expect(emitted()).resolves.toHaveLength(1);
    expect(warn).toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(' ')).not.toContain(TYPED);
    warn.mockRestore();
  });
});

describe('an answer of operation-service', () => {
  const answer = (status: number, message: unknown) => ({
    status,
    body: { message },
  });
  const report = async (error: unknown): Promise<number> => {
    reportForwardedSecretGuess({ user: USER, request: request() }, error);
    return (await emitted()).length;
  };

  it.each([
    [401, 'Current password is incorrect'],
    [401, 'Incorrect password'],
    [400, 'Invalid verification code'],
    [400, 'Invalid verification code. Please try again.'],
    [429, 'Too many failed attempts. Please try again later.'],
  ])('%i "%s" is a refused secret', async (status, message) => {
    await expect(report(answer(status, message))).resolves.toBe(1);
    expect(mockEmit.mock.calls[0]![0]).toMatchObject({ ctx: { status } });
  });

  it.each([
    [401, 'Unauthorized'],
    [400, 'Two-factor authentication is not enabled'],
    [400, 'New password must be different from current password'],
    [400, ['code must be a string']],
    [404, 'User not found'],
    [429, 'ThrottlerException: Too Many Requests'],
    [503, 'Service temporarily unavailable. Please try again later.'],
    [500, 'Internal server error'],
  ])('%i "%s" is not', async (status, message) => {
    await expect(report(answer(status, message))).resolves.toBe(0);
  });

  it.each([new Error('network'), null, undefined, 'x'])(
    'anything else (%p) is not',
    async (error) => {
      await expect(report(error)).resolves.toBe(0);
    }
  );

  it('uses the words operation-service really answers', () => {
    const source = [
      'operation-service/src/users/users.service.ts',
      'operation-service/src/auth/two-factor.service.ts',
    ]
      .map((file) =>
        jest
          .requireActual<typeof import('node:fs')>('node:fs')
          .readFileSync(file, 'utf8')
      )
      .join('\n');
    for (const words of [
      "'Current password is incorrect'",
      "'Incorrect password'",
      "'Invalid verification code'",
      "'Invalid verification code. Please try again.'",
      "'Too many failed attempts. Please try again later.'",
    ]) {
      expect(source).toContain(words);
    }
  });
});

describe('an answer of money-service to checkout', () => {
  const report = async (error: unknown): Promise<number> => {
    reportForwardedCodeGuess({ user: USER, request: request() }, error);
    return (await emitted()).length;
  };

  it('is a code guess when it refuses the code', async () => {
    await expect(
      report({ status: 400, body: { code: 'INVALID_AFFILIATE_CODE' } })
    ).resolves.toBe(1);
    expect(mockEmit.mock.calls[0]![0]).toMatchObject({
      ruleId: 'UB-CODE-001',
    });
  });

  it.each([
    [{ status: 400, body: { code: 'AFFILIATE_CODE_FIRST_TIME_ONLY' } }],
    [{ status: 400, body: { code: 'ALREADY_PRO' } }],
    [{ status: 503, body: { code: 'PRICE_UNAVAILABLE' } }],
    [new Error('timeout')],
  ])('is not one for %p', async (error) => {
    await expect(report(error)).resolves.toBe(0);
  });
});

describe('which redemption answers are guesses', () => {
  const GUESSES = [
    'CODE_INVALID',
    'CODE_NOT_ACTIVATED',
    'CODE_UNAVAILABLE',
    'CODE_ALREADY_REDEEMED',
    'CODE_CLAIMED_BY_ANOTHER',
    'RATE_LIMITED',
  ];

  // Every answer a redemption can give is decided here: a new one fails this until it is.
  const HONEST = [
    'RESELLER_PROGRAM_DISABLED',
    'SAMPLE_PROGRAM_DISABLED',
    'CONSENT_REQUIRED',
    'RATE_LIMIT_UNAVAILABLE',
    'ACCOUNT_INACTIVE',
    'SELF_REDEMPTION_FORBIDDEN',
    'LIVE_CARD_SUBSCRIPTION',
    'COMP_ACCOUNT_BLOCKED',
    'OTHER_PREPAID_PLAN_ACTIVE',
    'MAX_STACK_EXCEEDED',
    'TOO_MANY_WAITING',
    'ALREADY_PRO',
    'FREE_TRIAL_ALREADY_USED',
    'ACCOUNT_NOT_ELIGIBLE',
    'SAMPLE_LIMIT_REACHED',
  ];

  const answers = Object.keys({ ...REDEEM_STATUS, ...SAMPLE_REDEEM_STATUS });

  it('covers every answer there is', () => {
    expect([...GUESSES, ...HONEST].sort()).toEqual([...answers].sort());
  });

  it.each(GUESSES)('%s is a guess', (code) => {
    expect(isRedeemGuess(code)).toBe(true);
  });

  it.each(HONEST)('%s is not', (code) => {
    expect(isRedeemGuess(code)).toBe(false);
  });
});
