/**
 * @jest-environment node
 */
/**
 * UB-2a: a `BANNED` or `TERMINATED` account has no way in through NextAuth:
 *
 * - a password sign-in answers ACCOUNT_BANNED, only after the password check and before the 2FA
 *   challenge; a wrong password says nothing about the account,
 * - the completion of a 2FA sign-in refuses an account banned between the code and that step,
 * - an OAuth sign-in of an existing banned account is sent to /account-suspended, only when the
 *   identity is proven to be that account's (a verified Google address, or a linked identity),
 * - a session that already exists stops on the next read, and a ban tombstone or latch in Redis
 *   stops it without a database read.
 */

import bcrypt from 'bcryptjs';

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
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    account: {
      findUnique: (...a: unknown[]) => mockAccountFindUnique(...a),
    },
    userSession: { create: async () => ({ id: 'sid-1' }) },
    $transaction: async () => [],
  },
}));

const mockExists = jest.fn();
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => ({
    status: 'ready',
    exists: (...keys: string[]) => mockExists(...keys),
  }),
}));

jest.mock('@/lib/auth/auth-throttle', () => ({
  ...jest.requireActual('@/lib/auth/auth-throttle'),
  reserve: jest.fn(async () => ({ blocked: false, retryAfterSeconds: 0 })),
  release: jest.fn(async () => undefined),
  clear: jest.fn(async () => undefined),
}));

// The completion step of a 2FA sign-in: the token and its one-use mark are not what is tested.
jest.mock('@/lib/auth/two-factor-token', () => ({
  ...jest.requireActual('@/lib/auth/two-factor-token'),
  verifyTwoFactorToken: () => ({ userId: 'user-1', jti: 'jti-1' }),
  consumeOnce: jest.fn(async () => true),
}));

import { authOptions } from '@/lib/auth/auth-options';
import { clearUserActiveCache } from '@/lib/auth/user-active';
import { CREDENTIALS_USER_SELECT } from '@/lib/auth/user-select';

type Authorize = (credentials: {
  email: string;
  password: string;
}) => Promise<unknown>;

function authorize(): Authorize {
  const provider = authOptions.providers.find((p) => p.id === 'credentials') as
    | { options: { authorize: Authorize } }
    | undefined;
  if (!provider) throw new Error('credentials provider missing');
  return provider.options.authorize;
}

async function userRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'user-1',
    email: 'alice@example.com',
    name: 'Alice',
    image: null,
    password: await bcrypt.hash('correct-password', 4),
    tier: 'FREE',
    role: 'USER',
    isAffiliate: false,
    isActive: true,
    accountStatus: 'ACTIVE',
    twoFactorEnabled: false,
    emailVerified: new Date('2026-01-01'),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

const SHUT: Array<[string, Record<string, unknown>]> = [
  ['banned', { accountStatus: 'BANNED' }],
  ['terminated', { accountStatus: 'TERMINATED', isActive: false }],
];

function signInWith(password: string): Promise<unknown> {
  return authorize()({ email: 'alice@example.com', password });
}

beforeEach(() => {
  mockUserFindUnique.mockReset();
  mockAccountFindUnique.mockReset();
  mockCookieSet.mockReset();
  mockExists.mockReset();
  mockExists.mockResolvedValue(0);
  clearUserActiveCache();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('password sign-in', () => {
  it('reads the account status with the password', () => {
    expect(CREDENTIALS_USER_SELECT).toHaveProperty('accountStatus', true);
  });

  it.each(SHUT)(
    'answers ACCOUNT_BANNED to the right password of a %s account',
    async (_name, status) => {
      mockUserFindUnique.mockResolvedValue(await userRow(status));

      await expect(signInWith('correct-password')).rejects.toThrow(
        'ACCOUNT_BANNED'
      );
    }
  );

  it.each(SHUT)(
    'says nothing about a %s account to a wrong password',
    async (_name, status) => {
      mockUserFindUnique.mockResolvedValue(await userRow(status));

      await expect(signInWith('wrong-password')).rejects.toThrow(
        'INVALID_CREDENTIALS'
      );
    }
  );

  it('refuses before the 2FA challenge', async () => {
    mockUserFindUnique.mockResolvedValue(
      await userRow({ accountStatus: 'BANNED', twoFactorEnabled: true })
    );

    await expect(signInWith('correct-password')).rejects.toThrow(
      /^ACCOUNT_BANNED$/
    );
  });

  it.each([
    ['an active account', {}],
    ['an admin, never refused by status', { role: 'ADMIN' }],
  ])('signs in %s', async (_name, overrides) => {
    mockUserFindUnique.mockResolvedValue(
      await userRow({
        ...overrides,
        ...('role' in overrides ? { accountStatus: 'BANNED' } : {}),
      })
    );

    await expect(signInWith('correct-password')).resolves.toMatchObject({
      id: 'user-1',
    });
  });

  it('refuses the 2FA completion of an account banned after its password step', async () => {
    mockUserFindUnique.mockResolvedValue(
      await userRow({ accountStatus: 'BANNED', twoFactorEnabled: true })
    );

    await expect(
      authorize()({ email: '__2fa_verified__', password: 'completion' })
    ).rejects.toThrow('ACCOUNT_BANNED');
  });
});

describe('OAuth sign-in', () => {
  async function oauthSignIn(
    existing: Record<string, unknown>,
    provider = 'google'
  ) {
    mockUserFindUnique.mockResolvedValue({
      id: 'user-1',
      isActive: true,
      role: 'USER',
      accountStatus: 'ACTIVE',
      emailVerified: new Date('2026-01-01'),
      image: 'x',
      twoFactorEnabled: false,
      accounts: [{ id: 'acc-1' }],
      ...existing,
    });
    const callback = authOptions.callbacks?.signIn;
    if (!callback) throw new Error('signIn callback missing');
    return callback({
      user: { id: 'user-1', email: 'alice@example.com' },
      account: { provider, providerAccountId: 'g-1' },
      profile: provider === 'google' ? { email_verified: true } : {},
    } as never);
  }

  it.each(SHUT)(
    'sends a %s account to the suspended page after a verified Google sign-in',
    async (_name, status) => {
      // A string is a redirect: NextAuth makes no session and links nothing.
      await expect(oauthSignIn(status)).resolves.toBe('/account-suspended');
      expect(mockUserFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          select: expect.objectContaining({ accountStatus: true, role: true }),
        })
      );
    }
  );

  it.each(['twitter', 'linkedin'])(
    'sends a banned account to the suspended page when the %s identity is linked to it',
    async (provider) => {
      mockAccountFindUnique.mockResolvedValue({ userId: 'user-1' });

      await expect(
        oauthSignIn({ accountStatus: 'BANNED' }, provider)
      ).resolves.toBe('/account-suspended');
      expect(mockAccountFindUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            provider_providerAccountId: {
              provider,
              providerAccountId: 'g-1',
            },
          },
        })
      );
    }
  );

  it.each([
    ['nobody', null],
    ['another account', { userId: 'user-2' }],
  ])(
    'answers like any unlinked address when the identity belongs to %s',
    async (_name, link) => {
      mockAccountFindUnique.mockResolvedValue(link);

      await expect(
        oauthSignIn({ accountStatus: 'BANNED' }, 'linkedin')
      ).resolves.toBe('/login?error=OAuthAccountNotLinked');
    }
  );

  it('refuses when the link cannot be read', async () => {
    mockAccountFindUnique.mockRejectedValue(new Error('database down'));

    await expect(
      oauthSignIn({ accountStatus: 'BANNED' }, 'twitter')
    ).resolves.toBe(false);
  });

  it('lets an active account in', async () => {
    await expect(oauthSignIn({})).resolves.toBe(true);
  });
});

describe('an existing session (jwt callback)', () => {
  const token = { id: 'user-1', email: 'alice@example.com', sessionVersion: 0 };

  function runJwt(): Promise<unknown> {
    const callback = authOptions.callbacks?.jwt;
    if (!callback) throw new Error('jwt callback missing');
    return Promise.resolve(
      callback({ token: { ...token }, trigger: undefined } as never)
    );
  }

  const stateRow = (overrides: Record<string, unknown> = {}) => ({
    isActive: true,
    deletedAt: null,
    sessionVersion: 0,
    role: 'USER',
    tier: 'FREE',
    twoFactorEnabled: false,
    accountStatus: 'ACTIVE',
    ...overrides,
  });

  it.each(SHUT)('ends the session of a %s account', async (_name, status) => {
    mockUserFindUnique.mockResolvedValue(stateRow(status));

    await expect(runJwt()).rejects.toThrow('ACCOUNT_BANNED');
  });

  it.each([
    ['tombstone', 'ub:ban:user-1'],
    ['latch', 'ub:latch:user-1'],
  ])('ends a session on a %s without a database read', async (_name, key) => {
    mockExists.mockImplementation(async (...keys: string[]) =>
      keys.includes(key) ? 1 : 0
    );

    await expect(runJwt()).rejects.toThrow('ACCOUNT_BANNED');
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  // NextAuth clears the session cookie on this refusal, so the browser is left a short notice:
  // without it, nothing would say afterwards why the session ended.
  const NOTICE = [
    'dt-account-suspended',
    '1',
    expect.objectContaining({ maxAge: 600, path: '/', sameSite: 'lax' }),
  ];

  it.each(SHUT)('leaves the notice for a %s account', async (_name, status) => {
    mockUserFindUnique.mockResolvedValue(stateRow(status));

    await expect(runJwt()).rejects.toThrow('ACCOUNT_BANNED');

    expect(mockCookieSet).toHaveBeenCalledWith(...NOTICE);
  });

  it.each([
    ['an active account', {}],
    ['a deactivated account', { isActive: false }],
    ['a revoked session', { sessionVersion: 7 }],
  ])('leaves no suspension notice for %s', async (_name, overrides) => {
    mockUserFindUnique.mockResolvedValue(stateRow(overrides));

    await runJwt().catch(() => undefined);

    expect(mockCookieSet).not.toHaveBeenCalledWith(
      'dt-account-suspended',
      expect.anything(),
      expect.anything()
    );
  });

  it('refuses all the same where cookies cannot be written', async () => {
    mockCookieSet.mockImplementation(() => {
      throw new Error('Cookies can only be modified in a Server Action');
    });
    mockUserFindUnique.mockResolvedValue(stateRow({ accountStatus: 'BANNED' }));

    await expect(runJwt()).rejects.toThrow(/^ACCOUNT_BANNED$/);
  });

  it('keeps the session of an active account', async () => {
    mockUserFindUnique.mockResolvedValue(stateRow());

    await expect(runJwt()).resolves.toMatchObject({ id: 'user-1' });
  });
});
