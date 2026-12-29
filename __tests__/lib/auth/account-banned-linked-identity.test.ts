/**
 * @jest-environment node
 */
/**
 * UB-4: an identity already linked to a suspended account is refused at sign-in and gets an appeal
 * ticket, whatever address the provider reports.
 *
 * NextAuth is part of that rule, not only the `signIn` callback: for a linked identity its callback
 * route hands `signIn` the linked account's own row, not the provider's profile. So these tests run
 * NextAuth's own callback route with the shipped `authOptions` (callbacks and adapter) over a fake
 * database; only the token exchange with the provider is replaced. Should an upgrade ever hand over
 * the profile instead, the suspended account would not be found by its address and these fail.
 */
import { randomBytes } from 'crypto';

import jwt, { type JwtPayload } from 'jsonwebtoken';

const mockExchange = jest.fn();
jest.mock('../../../node_modules/next-auth/core/lib/oauth/callback', () => ({
  __esModule: true,
  default: (...a: unknown[]) => mockExchange(...a),
}));

jest.mock('next-auth/providers/credentials', () => ({
  __esModule: true,
  default: (options: { id: string }) => ({ id: options.id, options }),
}));

const mockCookieSet = jest.fn();
jest.mock('next/headers', () => ({
  cookies: async () => ({ set: (...a: unknown[]) => mockCookieSet(...a) }),
  headers: async () => new Headers(),
}));

interface Row {
  id: string;
  email: string;
  [column: string]: unknown;
}

const mockUsers: Row[] = [];
/** `provider:providerAccountId` -> the id of the account the identity is linked to. */
const mockLinks = new Map<string, string>();
const mockWrite = jest.fn();

/** A row as Prisma returns it: only the selected columns. */
function mockPick(row: Row, select: Record<string, unknown> | undefined): Row {
  if (!select) return row;
  return Object.fromEntries(
    Object.keys(select).map((column) => [column, row[column]])
  ) as Row;
}

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: {
      findUnique: async ({
        where,
        select,
      }: {
        where: { id?: string; email?: string };
        select?: Record<string, unknown>;
      }) => {
        const row = mockUsers.find((user) =>
          where.id ? user.id === where.id : user.email === where.email
        );
        return row ? mockPick(row, select) : null;
      },
      create: (...a: unknown[]) => mockWrite('user.create', ...a),
      update: (...a: unknown[]) => mockWrite('user.update', ...a),
    },
    account: {
      findUnique: async ({
        where,
        select,
      }: {
        where: {
          provider_providerAccountId: {
            provider: string;
            providerAccountId: string;
          };
        };
        select: { user?: { select: Record<string, unknown> } };
      }) => {
        const { provider, providerAccountId } =
          where.provider_providerAccountId;
        const userId = mockLinks.get(`${provider}:${providerAccountId}`);
        const owner = mockUsers.find((user) => user.id === userId);
        if (!owner) return null;
        return { userId, user: mockPick(owner, select.user?.select) };
      },
      create: (...a: unknown[]) => mockWrite('account.create', ...a),
    },
    userBanCase: {
      findFirst: async ({ where }: { where: { userId: string } }) => ({
        id: `case-of-${where.userId}`,
      }),
    },
  },
}));

jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => ({ status: 'ready', exists: async () => 0 }),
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

const BASE_URL = 'https://app.example/api/auth';
const CALLBACK_URL = 'https://app.example/dashboard';
const ACCOUNT_ADDRESS = 'alice@example.com';
/** What the provider reports today: not the address of the account. */
const PROVIDER_ADDRESS = 'alice.work@example.net';

type Provider = 'google' | 'linkedin' | 'twitter';

interface RouteResult {
  redirect: string;
  cookies: unknown[];
}

const mockEncode = jest.fn();

/** NextAuth's OAuth callback, as the provider's redirect reaches it. */
async function oauthCallback(
  provider: Provider,
  address: string = PROVIDER_ADDRESS
): Promise<RouteResult> {
  // X reports no address at all.
  const email = provider === 'twitter' ? null : address;
  mockExchange.mockResolvedValue({
    profile: { id: 'identity-1', name: 'Alice', email, image: null },
    account: { provider, type: 'oauth', providerAccountId: 'identity-1' },
    OAuthProfile:
      provider === 'twitter'
        ? { data: { id: 'identity-1' } }
        : {
            sub: 'identity-1',
            email,
            ...(provider === 'google' ? { email_verified: true } : {}),
          },
    cookies: [],
  });

  const route = jest.requireActual<{
    default: (params: unknown) => Promise<RouteResult>;
  }>('../../../node_modules/next-auth/core/routes/callback').default;

  return route({
    options: {
      provider: { type: 'oauth', id: provider },
      adapter: authOptions.adapter,
      callbacks: authOptions.callbacks,
      url: BASE_URL,
      callbackUrl: CALLBACK_URL,
      events: {},
      pages: {},
      jwt: { encode: mockEncode },
      session: { strategy: 'jwt', maxAge: 60 },
      logger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
    },
    query: {},
    body: {},
    method: 'GET',
    headers: {},
    sessionStore: { value: undefined, chunk: () => [] },
  });
}

function account(id: string, email: string, columns: object = {}): Row {
  return {
    id,
    email,
    name: 'Alice',
    image: 'x',
    emailVerified: new Date('2026-01-01'),
    tier: 'FREE',
    role: 'USER',
    isAffiliate: false,
    isActive: true,
    accountStatus: 'ACTIVE',
    twoFactorEnabled: false,
    sessionVersion: 0,
    accounts: [{ id: 'acc-1' }],
    ...columns,
  };
}

function link(provider: Provider, userId: string): void {
  mockLinks.set(`${provider}:identity-1`, userId);
}

/** The `dt_appeal` writes, as their values. */
function appealCookies(): string[] {
  return mockCookieSet.mock.calls
    .filter((call) => call[0] === 'dt_appeal')
    .map((call) => call[1] as string);
}

/** Refused to the suspended page, with a ticket for that account and nothing else done. */
function expectRefusedWithTicket(result: RouteResult, userId: string): void {
  expect(result).toEqual({ redirect: '/account-suspended', cookies: [] });
  expect(appealCookies()).toHaveLength(1);
  expect(jwt.decode(appealCookies()[0] as string) as JwtPayload).toMatchObject({
    sub: userId,
    case: `case-of-${userId}`,
  });
  expect(mockEncode).not.toHaveBeenCalled();
  expect(mockWrite).not.toHaveBeenCalled();
}

const originalKeyring = process.env['UB_KEYRING'];

beforeEach(() => {
  process.env['UB_KEYRING'] = JSON.stringify({
    active: 'k1',
    keys: { k1: randomBytes(32).toString('base64') },
  });
  mockUsers.length = 0;
  mockLinks.clear();
  mockWrite.mockReset();
  mockExchange.mockReset();
  mockCookieSet.mockReset();
  mockEncode.mockReset();
  mockEncode.mockResolvedValue('session-token');
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  if (originalKeyring === undefined) delete process.env['UB_KEYRING'];
  else process.env['UB_KEYRING'] = originalKeyring;
});

const PROVIDERS: Provider[] = ['google', 'linkedin', 'twitter'];
const SHUT: Array<[string, object]> = [
  ['banned', { accountStatus: 'BANNED' }],
  ['terminated', { accountStatus: 'TERMINATED', isActive: false }],
];

describe.each(PROVIDERS)(
  'a linked %s identity whose provider address is not the account’s',
  (provider) => {
    it.each(SHUT)(
      'is refused and gets a ticket when the account is %s',
      async (_name, status) => {
        mockUsers.push(account('user-1', ACCOUNT_ADDRESS, status));
        link(provider, 'user-1');

        expectRefusedWithTicket(await oauthCallback(provider), 'user-1');
      }
    );
  }
);

describe('the linked account decides, not the address', () => {
  it.each(['google', 'linkedin'] as const)(
    'refuses a %s identity even when its address belongs to another, active account',
    async (provider) => {
      mockUsers.push(
        account('user-1', ACCOUNT_ADDRESS, { accountStatus: 'BANNED' }),
        account('user-2', PROVIDER_ADDRESS)
      );
      link(provider, 'user-1');

      expectRefusedWithTicket(await oauthCallback(provider), 'user-1');
    }
  );

  it('gives an unlinked identity no ticket, whatever address it carries', async () => {
    mockUsers.push(
      account('user-1', ACCOUNT_ADDRESS, { accountStatus: 'BANNED' })
    );

    await expect(oauthCallback('linkedin', ACCOUNT_ADDRESS)).resolves.toEqual({
      redirect: '/login?error=OAuthAccountNotLinked',
      cookies: [],
    });
    expect(appealCookies()).toEqual([]);
  });

  it.each([
    ['an active account', {}],
    [
      'an admin, never refused by status',
      { role: 'ADMIN', accountStatus: 'BANNED' },
    ],
  ])('signs in %s', async (_name, columns) => {
    mockUsers.push(account('user-1', ACCOUNT_ADDRESS, columns));
    link('linkedin', 'user-1');

    const result = await oauthCallback('linkedin');

    expect(result.redirect).toBe(CALLBACK_URL);
    expect(mockEncode).toHaveBeenCalledWith(
      expect.objectContaining({
        token: expect.objectContaining({ id: 'user-1' }),
      })
    );
    // A sign-in only ever clears a ticket.
    expect(appealCookies()).toEqual(['']);
  });
});
