/**
 * @jest-environment node
 *
 * GET /api/auth/suspension-status: may this browser be told its account is suspended? Only the
 * holder of a session cookie this app signed for the account, or a browser that was left the notice
 * after such a cookie was refused. It answers one boolean and grants nothing.
 */
import { NextRequest } from 'next/server';
import { encode } from 'next-auth/jwt';

// jest.config.js stubs every `next-auth/*`. The real token code is the point here: a cookie counts
// only when this app's secret made it.
jest.mock('next-auth/jwt', () =>
  jest.requireActual('../../../node_modules/next-auth/jwt')
);

const mockUserFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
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

import { GET } from '@/app/api/auth/suspension-status/route';
import { SUSPENDED_NOTICE_COOKIE } from '@/lib/auth/account-suspended';
import { clearUserActiveCache } from '@/lib/auth/user-active';
import { SESSION_COOKIE_NAME } from '@/lib/operation-service/cookies';

const SECRET = 'test-secret-for-suspension-status';
const originalSecret = process.env['NEXTAUTH_SECRET'];

const row = (overrides: Record<string, unknown> = {}) => ({
  isActive: true,
  deletedAt: null,
  sessionVersion: 0,
  role: 'USER',
  tier: 'FREE',
  twoFactorEnabled: false,
  accountStatus: 'ACTIVE',
  ...overrides,
});

async function sessionCookie(secret = SECRET, id = 'user-1'): Promise<string> {
  const token = await encode({ token: { id, sessionVersion: 0 }, secret });
  return `${SESSION_COOKIE_NAME}=${token}`;
}

const NOTICE = `${SUSPENDED_NOTICE_COOKIE}=1`;

async function ask(cookies: string[] = [], query = '') {
  const response = await GET(
    new NextRequest(`http://localhost/api/auth/suspension-status${query}`, {
      headers: cookies.length ? { cookie: cookies.join('; ') } : {},
    })
  );
  return { response, body: await response.json() };
}

beforeEach(() => {
  process.env['NEXTAUTH_SECRET'] = SECRET;
  mockUserFindUnique.mockReset();
  mockExists.mockReset();
  mockExists.mockResolvedValue(0);
  clearUserActiveCache();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterAll(() => {
  process.env['NEXTAUTH_SECRET'] = originalSecret;
});

describe('GET /api/auth/suspension-status', () => {
  it.each([
    ['banned', { accountStatus: 'BANNED' }],
    ['terminated', { accountStatus: 'TERMINATED', isActive: false }],
  ])(
    'tells the session of a %s account, and nothing else',
    async (_n, status) => {
      mockUserFindUnique.mockResolvedValue(row(status));

      const { response, body } = await ask([await sessionCookie()]);

      expect(body).toEqual({ suspended: true });
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('set-cookie')).toBeNull();
    }
  );

  it('sees a ban from the Redis tombstone without a database read', async () => {
    mockExists.mockImplementation(async (...keys: string[]) =>
      keys.includes('ub:ban:user-1') ? 1 : 0
    );

    const { body } = await ask([await sessionCookie()]);

    expect(body).toEqual({ suspended: true });
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['an active account', {}],
    ['an admin, never refused by status', { role: 'ADMIN' }],
  ])('says no for %s, even beside an old notice', async (_n, overrides) => {
    mockUserFindUnique.mockResolvedValue(
      row({
        ...overrides,
        ...('role' in overrides ? { accountStatus: 'BANNED' } : {}),
      })
    );

    const { body } = await ask([await sessionCookie(), NOTICE]);

    expect(body).toEqual({ suspended: false });
  });

  it('asks about the account in the cookie, whatever the request names', async () => {
    mockUserFindUnique.mockResolvedValue(row());

    await ask(
      [await sessionCookie()],
      '?id=user-2&email=other%40example.com&userId=user-2'
    );

    expect(mockUserFindUnique).toHaveBeenCalledTimes(1);
    expect(mockUserFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-1' } })
    );
  });

  it('says nothing to a cookie this app did not sign', async () => {
    mockUserFindUnique.mockResolvedValue(row({ accountStatus: 'BANNED' }));

    const { body } = await ask([await sessionCookie('another-secret')]);

    expect(body).toEqual({ suspended: false });
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  it('says nothing to a visitor with no cookie, and reads nothing', async () => {
    const { body } = await ask([], '?userId=user-1');

    expect(body).toEqual({ suspended: false });
    expect(mockUserFindUnique).not.toHaveBeenCalled();
    expect(mockExists).not.toHaveBeenCalled();
  });

  // The refusal that cleared the session cookie left this one (refuseSession, token-refresh).
  it('says yes to the notice left after the session cookie was cleared', async () => {
    const { body } = await ask([NOTICE]);

    expect(body).toEqual({ suspended: true });
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  it('says no when the account cannot be read', async () => {
    mockUserFindUnique.mockRejectedValue(new Error('database down'));

    const { body } = await ask([await sessionCookie()]);

    expect(body).toEqual({ suspended: false });
  });
});
