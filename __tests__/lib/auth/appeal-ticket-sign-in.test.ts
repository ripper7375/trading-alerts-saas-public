/**
 * @jest-environment node
 */
/**
 * UB-4c, order UB4-4 and UB4-5: a suspended account gets an appeal ticket only at a fresh proof that
 * the account is the person's (password, 2FA completion, a proven OAuth identity), never for a wrong
 * password, an unproven identity or a session that is cut off. Any successful sign-in removes it.
 * What sign-in refuses with does not change.
 */
import { randomBytes } from 'crypto';

import bcrypt from 'bcryptjs';
import jwt, { type JwtPayload } from 'jsonwebtoken';

jest.mock('next-auth/providers/credentials', () => ({
  __esModule: true,
  default: (options: { id: string }) => ({ id: options.id, options }),
}));

const mockCookieSet = jest.fn();
jest.mock('next/headers', () => ({
  cookies: async () => ({ set: (...a: unknown[]) => mockCookieSet(...a) }),
  headers: async () => new Headers(),
}));

const mockUserFindUnique = jest.fn();
const mockAccountFindUnique = jest.fn();
const mockCaseFindFirst = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    account: {
      findUnique: (...a: unknown[]) => mockAccountFindUnique(...a),
    },
    userBanCase: { findFirst: (...a: unknown[]) => mockCaseFindFirst(...a) },
    userSession: { create: async () => ({ id: 'sid-1' }) },
    $transaction: async () => [],
  },
}));

jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => ({ status: 'ready', exists: async () => 0 }),
}));

jest.mock('@/lib/auth/auth-throttle', () => ({
  ...jest.requireActual('@/lib/auth/auth-throttle'),
  reserve: jest.fn(async () => ({ blocked: false, retryAfterSeconds: 0 })),
  release: jest.fn(async () => undefined),
  clear: jest.fn(async () => undefined),
}));

jest.mock('@/lib/auth/two-factor-token', () => ({
  ...jest.requireActual('@/lib/auth/two-factor-token'),
  verifyTwoFactorToken: () => ({ userId: 'user-1', jti: 'jti-1' }),
  consumeOnce: jest.fn(async () => true),
}));

jest.mock('@/lib/security/sign-in-alerts', () => ({
  describeDevice: () => 'device',
  markSessionEnded: jest.fn(async () => undefined),
  scheduleSignInAlert: jest.fn(async () => undefined),
}));

jest.mock('@/lib/auth/user-active', () => ({
  ...jest.requireActual('@/lib/auth/user-active'),
  enforceDeviceCap: jest.fn(async () => []),
  startSession: jest.fn(async () => 'sid-1'),
}));

import { authOptions } from '@/lib/auth/auth-options';
import { clearUserActiveCache } from '@/lib/auth/user-active';

const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: randomBytes(32).toString('base64') },
});
const originalEnv = process.env['UB_KEYRING'];

type Authorize = (credentials: {
  email: string;
  password: string;
}) => Promise<unknown>;

function authorize(email: string, password: string): Promise<unknown> {
  const provider = authOptions.providers.find((p) => p.id === 'credentials') as
    | { options: { authorize: Authorize } }
    | undefined;
  if (!provider) throw new Error('credentials provider missing');
  return provider.options.authorize({ email, password });
}

const HASH = bcrypt.hashSync('correct-password', 4);

function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    email: 'alice@example.com',
    name: 'Alice',
    image: 'x',
    password: HASH,
    tier: 'FREE',
    role: 'USER',
    isAffiliate: false,
    isActive: true,
    accountStatus: 'ACTIVE',
    twoFactorEnabled: false,
    emailVerified: new Date('2026-01-01'),
    createdAt: new Date(),
    updatedAt: new Date(),
    accounts: [{ id: 'acc-1' }],
    sessionVersion: 0,
    ...overrides,
  };
}

/** The `dt_appeal` writes, as [value, maxAge]. */
function appealCookies(): Array<[string, number]> {
  return mockCookieSet.mock.calls
    .filter((call) => call[0] === 'dt_appeal')
    .map((call) => [call[1] as string, (call[2] as { maxAge: number }).maxAge]);
}

function ticketFor(): JwtPayload {
  const writes = appealCookies();
  expect(writes).toHaveLength(1);
  const [value, maxAge] = writes[0] as [string, number];
  expect(maxAge).toBe(1800);
  return jwt.decode(value) as JwtPayload;
}

function oauthSignIn(
  existing: Record<string, unknown>,
  provider = 'google',
  emailVerified = true
): unknown {
  mockUserFindUnique.mockResolvedValue(userRow(existing));
  const callback = authOptions.callbacks?.signIn;
  if (!callback) throw new Error('signIn callback missing');
  return callback({
    user: { id: 'user-1', email: 'alice@example.com' },
    account: { provider, providerAccountId: 'g-1' },
    profile: provider === 'google' ? { email_verified: emailVerified } : {},
  } as never);
}

function runJwt(input: Record<string, unknown>): Promise<unknown> {
  const callback = authOptions.callbacks?.jwt;
  if (!callback) throw new Error('jwt callback missing');
  return Promise.resolve(callback(input as never));
}

beforeEach(() => {
  process.env['UB_KEYRING'] = KEYRING;
  mockCookieSet.mockReset();
  mockUserFindUnique.mockReset();
  mockAccountFindUnique.mockReset();
  mockCaseFindFirst.mockReset();
  mockCaseFindFirst.mockResolvedValue({ id: 'case-1' });
  clearUserActiveCache();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  if (originalEnv === undefined) delete process.env['UB_KEYRING'];
  else process.env['UB_KEYRING'] = originalEnv;
});

describe.each([
  ['banned', { accountStatus: 'BANNED' }],
  ['terminated', { accountStatus: 'TERMINATED', isActive: false }],
])('a %s account', (_name, status) => {
  it('gets a ticket after the right password, and is still refused', async () => {
    mockUserFindUnique.mockResolvedValue(userRow(status));

    await expect(
      authorize('alice@example.com', 'correct-password')
    ).rejects.toThrow(/^ACCOUNT_BANNED$/);

    expect(ticketFor()).toMatchObject({ sub: 'user-1', case: 'case-1' });
  });

  it('gets a ticket after the 2FA completion', async () => {
    mockUserFindUnique.mockResolvedValue(
      userRow({ ...status, twoFactorEnabled: true })
    );

    await expect(authorize('__2fa_verified__', 'completion')).rejects.toThrow(
      'ACCOUNT_BANNED'
    );

    expect(ticketFor()).toMatchObject({ sub: 'user-1', case: 'case-1' });
  });

  it('gets a ticket after a verified Google sign-in', async () => {
    await expect(oauthSignIn(status)).resolves.toBe('/account-suspended');

    expect(ticketFor()).toMatchObject({ sub: 'user-1' });
  });

  it('gets a ticket after a linked X identity', async () => {
    mockAccountFindUnique.mockResolvedValue({ userId: 'user-1' });

    await expect(oauthSignIn(status, 'twitter')).resolves.toBe(
      '/account-suspended'
    );

    expect(ticketFor()).toMatchObject({ sub: 'user-1' });
  });
});

describe('no ticket', () => {
  it('for a wrong password', async () => {
    mockUserFindUnique.mockResolvedValue(userRow({ accountStatus: 'BANNED' }));

    await expect(
      authorize('alice@example.com', 'wrong-password')
    ).rejects.toThrow('INVALID_CREDENTIALS');

    expect(appealCookies()).toEqual([]);
  });

  it('for an identity that is not that account’s', async () => {
    mockAccountFindUnique.mockResolvedValue(null);

    await expect(
      oauthSignIn({ accountStatus: 'BANNED' }, 'linkedin')
    ).resolves.toBe('/login?error=OAuthAccountNotLinked');

    expect(appealCookies()).toEqual([]);
  });

  it('for a Google address that is not verified', async () => {
    await expect(
      oauthSignIn({ accountStatus: 'BANNED' }, 'google', false)
    ).resolves.toBe(false);

    expect(appealCookies()).toEqual([]);
  });

  it('for a deactivated account that is not suspended', async () => {
    await expect(oauthSignIn({ isActive: false })).resolves.toBe(
      '/login?error=ACCOUNT_DEACTIVATED'
    );

    expect(appealCookies()).toEqual([]);
  });

  it('for an admin, whose status never refuses sign-in', async () => {
    mockUserFindUnique.mockResolvedValue(
      userRow({ role: 'ADMIN', accountStatus: 'BANNED' })
    );

    await authorize('alice@example.com', 'correct-password');

    expect(appealCookies()).toEqual([]);
  });

  it('for a session that is cut off while in use', async () => {
    mockUserFindUnique.mockResolvedValue(
      userRow({ accountStatus: 'BANNED', deletedAt: null })
    );

    await expect(
      runJwt({ token: { id: 'user-1', sessionVersion: 0 } })
    ).rejects.toThrow('ACCOUNT_BANNED');

    expect(appealCookies()).toEqual([]);
    expect(mockCaseFindFirst).not.toHaveBeenCalled();
  });
});

describe('a successful sign-in', () => {
  it.each(['credentials', 'google'])(
    'removes the ticket (%s)',
    async (provider) => {
      mockUserFindUnique.mockResolvedValue(userRow());

      await runJwt({
        token: {},
        user: { id: 'user-1' },
        account: { provider },
      });

      expect(appealCookies()).toEqual([['', 0]]);
    }
  );

  it('keeps the ticket when a session is only read', async () => {
    mockUserFindUnique.mockResolvedValue(userRow({ deletedAt: null }));

    await runJwt({ token: { id: 'user-1', sessionVersion: 0 } });

    expect(appealCookies()).toEqual([]);
  });
});

describe('when signing fails, sign-in refuses as before', () => {
  beforeEach(() => {
    delete process.env['UB_KEYRING'];
  });

  it('password', async () => {
    mockUserFindUnique.mockResolvedValue(userRow({ accountStatus: 'BANNED' }));

    await expect(
      authorize('alice@example.com', 'correct-password')
    ).rejects.toThrow(/^ACCOUNT_BANNED$/);

    expect(appealCookies()).toEqual([]);
  });

  it('OAuth', async () => {
    await expect(oauthSignIn({ accountStatus: 'BANNED' })).resolves.toBe(
      '/account-suspended'
    );

    expect(appealCookies()).toEqual([]);
  });

  it('a database failure while finding the case', async () => {
    process.env['UB_KEYRING'] = KEYRING;
    mockCaseFindFirst.mockRejectedValue(new Error('database down'));

    await expect(oauthSignIn({ accountStatus: 'BANNED' })).resolves.toBe(
      '/account-suspended'
    );

    expect(appealCookies()).toEqual([]);
  });
});
