/**
 * @jest-environment node
 */
/**
 * WS-20 (D-22): the `mfa` claim of a session, and what an ADMIN without it is.
 *
 * The claim says "a second factor was completed for THIS sign-in". Only a completed code sets it
 * (the `user` object the credentials completion returns carries `mfa: true`); a password sign-in,
 * an OAuth sign-in and a token without the claim never do. The `session` callback reports an ADMIN
 * without the claim as a USER, so every check of `session.user.role`, the eight inline admin routes
 * included, refuses that session.
 */

import { NextResponse } from 'next/server';

const mockUserFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    account: { findUnique: jest.fn() },
  },
}));

const mockStartSession = jest.fn(async () => 'sid-1');
jest.mock('@/lib/auth/user-active', () => ({
  ...jest.requireActual('@/lib/auth/user-active'),
  startSession: (...a: unknown[]) => mockStartSession(...(a as [])),
  // WS-22: a sign-in writes its device row and applies the two-device limit (nobody to evict).
  enforceDeviceCap: async () => [],
}));

// Every `next-auth` import resolves to one stub file (see jest.config.js), and Jest keys a mock by the
// resolved file: one factory serves `getServerSession` and the provider factory (the credentials
// provider is the only one configured here).
const mockGetServerSession = jest.fn();
jest.mock('next-auth', () => ({
  __esModule: true,
  default: (options: { id: string }) => ({ id: options.id, options }),
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));

import { authOptions } from '@/lib/auth/auth-options';
import { clearUserActiveCache } from '@/lib/auth/user-active';

type Claims = Record<string, unknown>;

function accountRow(overrides: Claims = {}): Claims {
  return {
    id: 'user-1',
    email: 'admin@example.com',
    name: 'Admin',
    image: null,
    tier: 'PRO',
    role: 'ADMIN',
    isAffiliate: false,
    isActive: true,
    deletedAt: null,
    sessionVersion: 0,
    twoFactorEnabled: true,
    ...overrides,
  };
}

function serveAccount(row: Claims | null): void {
  mockUserFindUnique.mockImplementation(
    async (args: { select: Record<string, boolean> }) => {
      if (!row) return null;
      return Object.fromEntries(
        Object.entries(args.select)
          .filter(([, wanted]) => wanted)
          .map(([column]) => [column, row[column]])
      );
    }
  );
}

async function runJwt(token: Claims, user?: Claims): Promise<Claims> {
  const callback = authOptions.callbacks?.jwt;
  if (!callback) throw new Error('jwt callback missing');
  return (await callback({
    token,
    user,
    trigger: undefined,
  } as never)) as never;
}

async function runSession(
  token: Claims
): Promise<{ user: Record<string, unknown> }> {
  const callback = authOptions.callbacks?.session;
  if (!callback) throw new Error('session callback missing');
  return (await callback({
    session: { user: { email: 'admin@example.com' }, expires: '2099-01-01' },
    token,
  } as never)) as never;
}

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

const adminToken = (extra: Claims = {}): Claims => ({
  id: 'user-1',
  email: 'admin@example.com',
  role: 'ADMIN',
  tier: 'PRO',
  isAffiliate: false,
  sessionVersion: 0,
  authTime: nowSeconds(),
  ...extra,
});

describe('the mfa claim (WS-20)', () => {
  beforeEach(() => {
    mockUserFindUnique.mockReset();
    mockGetServerSession.mockReset();
    mockStartSession.mockClear();
    clearUserActiveCache();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  describe('jwt callback, at sign-in', () => {
    it('copies mfa: true from the user a completed code produced onto the token', async () => {
      serveAccount(accountRow());

      const token = await runJwt(
        { sub: 'user-1' },
        { id: 'user-1', email: 'admin@example.com', mfa: true }
      );

      expect(token['mfa']).toBe(true);
    });

    it.each([
      ['no mfa field (a password or an OAuth sign-in)', {}],
      ['mfa: false', { mfa: false }],
      ['the string "true"', { mfa: 'true' }],
      ['1', { mfa: 1 }],
    ])('does not set the claim for a user with %s', async (_label, extra) => {
      serveAccount(accountRow());

      const token = await runJwt(
        { sub: 'user-1' },
        { id: 'user-1', email: 'admin@example.com', ...extra }
      );

      expect(token['mfa']).toBeUndefined();
    });

    it('drops a claim the token carried when the new sign-in did not complete a code', async () => {
      serveAccount(accountRow());

      const token = await runJwt(
        { sub: 'user-1', mfa: true },
        { id: 'user-1', email: 'admin@example.com' }
      );

      expect(token['mfa']).toBeUndefined();
    });
  });

  describe('jwt callback, on a later read', () => {
    it('keeps the claim the token carries', async () => {
      serveAccount(accountRow());

      const token = await runJwt(adminToken({ mfa: true }));

      expect(token['mfa']).toBe(true);
    });

    it('does not invent one for a token without it (a session from before this release)', async () => {
      serveAccount(accountRow());

      const token = await runJwt(adminToken());

      expect(token['mfa']).toBeUndefined();
    });
  });

  describe('session callback', () => {
    it('shows an ADMIN with the claim as an ADMIN, with mfa: true', async () => {
      const { user } = await runSession(adminToken({ mfa: true }));

      expect(user['role']).toBe('ADMIN');
      expect(user['mfa']).toBe(true);
    });

    it('shows an ADMIN without the claim as a USER (every inline role check refuses it)', async () => {
      const { user } = await runSession(adminToken());

      expect(user['role']).toBe('USER');
      expect(user['mfa']).toBe(false);
    });

    it.each([
      ['mfa: false', false],
      ['the string "true"', 'true'],
      ['1', 1],
    ])('treats %s as no claim', async (_label, value) => {
      const { user } = await runSession(adminToken({ mfa: value }));

      expect(user['role']).toBe('USER');
      expect(user['mfa']).toBe(false);
    });

    it('leaves a USER a USER, claim or not', async () => {
      const without = await runSession(adminToken({ role: 'USER' }));
      const withClaim = await runSession(
        adminToken({ role: 'USER', mfa: true })
      );

      expect(without.user['role']).toBe('USER');
      expect(withClaim.user['role']).toBe('USER');
    });

    it('still reports an unverified ADMIN as a USER, claim or not (WS-12b)', async () => {
      const { user } = await runSession(
        adminToken({ mfa: true, adminUnverified: true })
      );

      expect(user['role']).toBe('USER');
      expect(user['adminUnverified']).toBe(true);
    });
  });

  describe('an inline admin route (app/api/admin/analytics)', () => {
    async function callAnalytics(token: Claims): Promise<NextResponse> {
      // The route reads the session through getServerSession; hand it what the real callback built.
      const session = await runSession(token);
      mockGetServerSession.mockResolvedValue(session);
      const { GET } = await import('@/app/api/admin/analytics/route');
      return (await GET()) as NextResponse;
    }

    it('refuses the session of an ADMIN who has not completed a code (403)', async () => {
      const response = await callAnalytics(adminToken());

      expect(response.status).toBe(403);
    });

    it('does not refuse the session of an ADMIN with the claim at the role check', async () => {
      const response = await callAnalytics(adminToken({ mfa: true }));

      expect([401, 403]).not.toContain(response.status);
    });
  });
});
