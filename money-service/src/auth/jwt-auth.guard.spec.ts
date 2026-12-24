import {
  ExecutionContext,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import hkdf from '@panva/hkdf';
import { EncryptJWT } from 'jose';

import type { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard, AuthenticatedRequest } from './jwt-auth.guard';
import {
  clearUserActiveCache,
  forgetSessionState,
  judgeSession,
} from './user-active.util';

const TEST_SECRET = 'test-nextauth-secret-value-not-real';
const HOUR = 3600;
const nowSec = (): number => Math.floor(Date.now() / 1000);

// Mirrors next-auth/jwt's own encode() (verified against the real function
// in Session 3-1's F7 round-trip check, DECISION-LOG.md) without depending
// on the next-auth package in this service.
async function mintTestToken(
  claims: Record<string, unknown>,
  secret = TEST_SECRET,
  opts: { expiresInSeconds?: number } = {}
): Promise<string> {
  const key = await hkdf(
    'sha256',
    secret,
    '',
    'NextAuth.js Generated Encryption Key',
    32
  );
  const expiresIn = opts.expiresInSeconds ?? 30 * 24 * 60 * 60;
  return new EncryptJWT(claims)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + expiresIn)
    .encrypt(key);
}

function contextWithAuthHeader(header?: string): ExecutionContext {
  const request: Partial<AuthenticatedRequest> = {
    headers: header ? { authorization: header } : {},
  };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

/** What the session-state read selects (CODE-02A): what the database says about a user now. */
function stateRow(overrides: Record<string, unknown> = {}) {
  return {
    isActive: true,
    deletedAt: null,
    sessionVersion: 0,
    role: 'USER',
    tier: 'PRO',
    twoFactorEnabled: false,
    ...overrides,
  };
}

describe('JwtAuthGuard', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const originalNodeEnv = process.env['NODE_ENV'];
  const findUnique = jest.fn();

  function makeGuard(): JwtAuthGuard {
    return new JwtAuthGuard({
      user: { findUnique },
    } as unknown as PrismaService);
  }

  beforeEach(() => {
    process.env['NEXTAUTH_SECRET'] = TEST_SECRET;
    findUnique.mockReset();
    findUnique.mockResolvedValue(stateRow());
    clearUserActiveCache();
  });

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv;
  });

  afterAll(() => {
    process.env['NEXTAUTH_SECRET'] = originalSecret;
  });

  it('lets a valid token through and attaches the correct claims to the request', async () => {
    const guard = makeGuard();
    const token = await mintTestToken({
      sub: 'user-1',
      id: 'user-1',
      email: 'alice@example.com',
      tier: 'PRO',
      role: 'USER',
      isAffiliate: true,
    });

    const request: Partial<AuthenticatedRequest> = {
      headers: { authorization: `Bearer ${token}` },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;

    const result = await guard.canActivate(context);

    expect(result).toBe(true);
    expect(request.user).toEqual({
      id: 'user-1',
      email: 'alice@example.com',
      tier: 'PRO',
      role: 'USER',
      isAffiliate: true,
      mfa: false,
    });
  });

  // WS-20 (D-22): the proof of a completed second factor travels in the token as `mfa: true`.
  describe('the mfa claim (WS-20)', () => {
    async function requestUserFor(
      claims: Record<string, unknown>
    ): Promise<AuthenticatedRequest['user']> {
      const token = await mintTestToken({
        sub: 'user-1',
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'PRO',
        role: 'USER',
        isAffiliate: false,
        ...claims,
      });
      const request: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };
      const context = {
        switchToHttp: () => ({ getRequest: () => request }),
      } as unknown as ExecutionContext;

      await makeGuard().canActivate(context);

      return (request as AuthenticatedRequest).user;
    }

    it('puts mfa: true on the request user for a token that carries it', async () => {
      const user = await requestUserFor({ mfa: true });

      expect((user as unknown as { mfa?: unknown }).mfa).toBe(true);
    });

    it.each([[undefined], [false], ['true'], [1], [null]])(
      'puts mfa: false on the request user for a claim of %s',
      async (value) => {
        const user = await requestUserFor({ mfa: value });

        expect((user as unknown as { mfa?: unknown }).mfa).toBe(false);
      }
    );

    it('takes the claim from the token, not from the database', async () => {
      findUnique.mockResolvedValue(stateRow({ twoFactorEnabled: true }));

      const user = await requestUserFor({});

      expect((user as unknown as { mfa?: unknown }).mfa).toBe(false);
    });
  });

  it('rejects a request with no Authorization header (401, not a silent pass-through)', async () => {
    const guard = makeGuard();
    await expect(guard.canActivate(contextWithAuthHeader())).rejects.toThrow(
      UnauthorizedException
    );
  });

  it('rejects a non-Bearer Authorization header', async () => {
    const guard = makeGuard();
    await expect(
      guard.canActivate(contextWithAuthHeader('Basic sometoken'))
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a malformed token (401, not a 500)', async () => {
    const guard = makeGuard();
    await expect(
      guard.canActivate(contextWithAuthHeader('Bearer not-a-real-jwe'))
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a token encrypted with a different secret', async () => {
    const guard = makeGuard();
    const token = await mintTestToken(
      {
        sub: 'user-1',
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'PRO',
        role: 'USER',
        isAffiliate: false,
      },
      'a-completely-different-secret'
    );

    await expect(
      guard.canActivate(contextWithAuthHeader(`Bearer ${token}`))
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects an expired token', async () => {
    const guard = makeGuard();
    const token = await mintTestToken(
      {
        sub: 'user-1',
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'PRO',
        role: 'USER',
        isAffiliate: false,
      },
      TEST_SECRET,
      { expiresInSeconds: -60 }
    );

    await expect(
      guard.canActivate(contextWithAuthHeader(`Bearer ${token}`))
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a validly-decrypted token missing required claims', async () => {
    const guard = makeGuard();
    const token = await mintTestToken({ sub: 'user-1' }); // no id/email

    await expect(
      guard.canActivate(contextWithAuthHeader(`Bearer ${token}`))
    ).rejects.toThrow(UnauthorizedException);
  });

  it('does not touch the database for a token that fails to decode', async () => {
    await expect(
      makeGuard().canActivate(contextWithAuthHeader('Bearer not-a-real-jwe'))
    ).rejects.toThrow(UnauthorizedException);

    expect(findUnique).not.toHaveBeenCalled();
  });

  // CODE-02A: after decoding, the token is compared with the account behind it, as in
  // operation-service's guard (cached 30 s).
  describe('session state (CODE-02A)', () => {
    const claims = {
      sub: 'user-1',
      id: 'user-1',
      email: 'alice@example.com',
      tier: 'PRO',
      role: 'USER',
      isAffiliate: false,
    };

    async function request(
      tokenClaims: Record<string, unknown>
    ): Promise<{ result: Promise<boolean>; user: () => unknown }> {
      const token = await mintTestToken(tokenClaims);
      const req: Partial<AuthenticatedRequest> = {
        headers: { authorization: `Bearer ${token}` },
      };
      const context = {
        switchToHttp: () => ({ getRequest: () => req }),
      } as unknown as ExecutionContext;
      return {
        result: makeGuard().canActivate(context),
        user: () => req.user,
      };
    }

    it('reads exactly the six columns the checks need', async () => {
      const { result } = await request(claims);
      await result;

      expect(findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: {
          isActive: true,
          deletedAt: true,
          sessionVersion: true,
          role: true,
          tier: true,
          twoFactorEnabled: true,
          accountStatus: true,
        },
      });
    });

    it('answers 401 with ACCOUNT_DEACTIVATED for a locked account', async () => {
      findUnique.mockResolvedValue(stateRow({ isActive: false }));
      const { result } = await request(claims);

      await expect(result).rejects.toThrow(UnauthorizedException);
      await expect(result).rejects.toMatchObject({
        response: expect.objectContaining({
          statusCode: 401,
          error: 'ACCOUNT_DEACTIVATED',
        }),
      });
    });

    it('answers 401 for a soft-deleted account', async () => {
      findUnique.mockResolvedValue(
        stateRow({ deletedAt: new Date('2026-10-01') })
      );
      const { result } = await request(claims);

      await expect(result).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'ACCOUNT_DEACTIVATED' }),
      });
    });

    it('answers 401 with SESSION_REVOKED when the token is behind the database sessionVersion', async () => {
      findUnique.mockResolvedValue(stateRow({ sessionVersion: 1 }));
      const { result } = await request({ ...claims, sessionVersion: 0 });

      await expect(result).rejects.toMatchObject({
        response: expect.objectContaining({
          statusCode: 401,
          error: 'SESSION_REVOKED',
        }),
      });
    });

    it('accepts a token with no sessionVersion claim while the row is still 0, and a matching bumped one', async () => {
      const unclaimed = await request(claims);
      await expect(unclaimed.result).resolves.toBe(true);

      clearUserActiveCache();
      findUnique.mockResolvedValue(stateRow({ sessionVersion: 3 }));
      const matching = await request({ ...claims, sessionVersion: 3 });
      await expect(matching.result).resolves.toBe(true);
    });

    it('overwrites role and tier on the request from the database, whatever the token says', async () => {
      findUnique.mockResolvedValue(stateRow({ role: 'USER', tier: 'FREE' }));
      const { result, user } = await request({
        ...claims,
        role: 'ADMIN',
        tier: 'PRO',
        authTime: nowSec(),
      });

      await expect(result).resolves.toBe(true);
      expect(user()).toEqual({
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'FREE',
        role: 'USER',
        isAffiliate: false,
        mfa: false,
      });
    });

    it('ends an ADMIN session 13 hours after sign-in, and keeps a USER session of the same age', async () => {
      findUnique.mockResolvedValue(stateRow({ role: 'ADMIN' }));
      const stale = await request({
        ...claims,
        role: 'ADMIN',
        authTime: nowSec() - 13 * HOUR,
      });
      await expect(stale.result).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'SESSION_EXPIRED' }),
      });

      clearUserActiveCache();
      findUnique.mockResolvedValue(stateRow({ role: 'USER' }));
      const user = await request({ ...claims, authTime: nowSec() - 13 * HOUR });
      await expect(user.result).resolves.toBe(true);
    });

    it('keeps an ADMIN session that is 11 hours old, and ends one with no authTime at all', async () => {
      findUnique.mockResolvedValue(stateRow({ role: 'ADMIN' }));
      const fresh = await request({
        ...claims,
        role: 'ADMIN',
        authTime: nowSec() - 11 * HOUR,
      });
      await expect(fresh.result).resolves.toBe(true);

      clearUserActiveCache();
      const noAuthTime = await request({ ...claims, role: 'ADMIN' });
      await expect(noAuthTime.result).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'SESSION_EXPIRED' }),
      });
    });

    it('answers 503 when the account lookup fails (D-18), even for a USER token with no sid', async () => {
      findUnique.mockRejectedValue(new Error('connection reset'));
      process.env['NODE_ENV'] = 'production';
      const { result, user } = await request({ ...claims, sessionVersion: 4 });

      await expect(result).rejects.toThrow(ServiceUnavailableException);
      await expect(result).rejects.toMatchObject({
        status: 503,
        response: expect.objectContaining({
          error: 'SESSION_CHECK_UNAVAILABLE',
        }),
      });
      expect(user()).toBeUndefined();
    });

    it('rejects a token whose row is missing in production, and keeps one outside production (D-7)', async () => {
      findUnique.mockResolvedValue(null);
      process.env['NODE_ENV'] = 'production';
      const prod = await request(claims);
      await expect(prod.result).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'ACCOUNT_DEACTIVATED' }),
      });

      process.env['NODE_ENV'] = 'test';
      const dev = await request(claims);
      await expect(dev.result).resolves.toBe(true);
    });

    it('asks the database once per user inside the 30 s window, and sees a bump once the snapshot is forgotten', async () => {
      const guard = makeGuard();
      const token = await mintTestToken({ ...claims, sessionVersion: 0 });
      const call = (): Promise<boolean> =>
        guard.canActivate(contextWithAuthHeader(`Bearer ${token}`));

      await call();
      await call();
      expect(findUnique).toHaveBeenCalledTimes(1);

      forgetSessionState('user-1');
      findUnique.mockResolvedValue(stateRow({ sessionVersion: 1 }));
      await expect(call()).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'SESSION_REVOKED' }),
      });
    });
  });
});

// WS-12b (CODE-02C): a token that names a device row (`sid`) is refused once that row is revoked.
// money-service only ever reads user_sessions.
describe('JwtAuthGuard: the device of the token (WS-12b)', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const findUser = jest.fn();
  const session = {
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    upsert: jest.fn(),
    delete: jest.fn(),
    deleteMany: jest.fn(),
  };
  const claims = {
    sub: 'user-1',
    id: 'user-1',
    email: 'alice@example.com',
    tier: 'PRO',
    role: 'USER',
    isAffiliate: false,
    sid: 'sid-1',
  };

  async function attempt(
    tokenClaims: Record<string, unknown> = claims
  ): Promise<{ result: Promise<boolean> }> {
    const token = await mintTestToken(tokenClaims);
    const guard = new JwtAuthGuard({
      user: { findUnique: findUser },
      userSession: session,
    } as unknown as PrismaService);
    return {
      result: guard.canActivate(contextWithAuthHeader(`Bearer ${token}`)),
    };
  }

  beforeEach(() => {
    process.env['NEXTAUTH_SECRET'] = TEST_SECRET;
    findUser.mockReset();
    findUser.mockResolvedValue(stateRow());
    for (const fn of Object.values(session)) fn.mockReset();
    session.findUnique.mockResolvedValue({ userId: 'user-1', isActive: true });
    clearUserActiveCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    process.env['NEXTAUTH_SECRET'] = originalSecret;
  });

  it('lets an active device through, reading exactly its owner and its flag', async () => {
    await expect((await attempt()).result).resolves.toBe(true);

    expect(session.findUnique).toHaveBeenCalledWith({
      where: { id: 'sid-1' },
      select: { userId: true, isActive: true },
    });
  });

  it('refuses a revoked device with 401 SESSION_REVOKED', async () => {
    session.findUnique.mockResolvedValue({ userId: 'user-1', isActive: false });
    const { result } = await attempt();

    await expect(result).rejects.toThrow(UnauthorizedException);
    await expect(result).rejects.toMatchObject({
      response: expect.objectContaining({
        statusCode: 401,
        error: 'SESSION_REVOKED',
      }),
    });
  });

  it('refuses a missing or foreign row', async () => {
    for (const row of [null, { userId: 'someone-else', isActive: true }]) {
      clearUserActiveCache();
      session.findUnique.mockResolvedValue(row);

      await expect((await attempt()).result).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'SESSION_REVOKED' }),
      });
    }
  });

  it('allows a token with no sid, or an empty one, without querying', async () => {
    for (const sid of [undefined, '', 7]) {
      await expect((await attempt({ ...claims, sid })).result).resolves.toBe(
        true
      );
    }

    expect(session.findUnique).not.toHaveBeenCalled();
  });

  it('answers 503, not 401 or 200, when the lookup throws', async () => {
    session.findUnique.mockRejectedValue(new Error('permission denied'));
    const { result } = await attempt();

    await expect(result).rejects.toThrow(ServiceUnavailableException);
    await expect(result).rejects.toMatchObject({
      status: 503,
      response: expect.objectContaining({
        error: 'SESSION_CHECK_UNAVAILABLE',
      }),
    });
  });

  it('does not cache a lookup error', async () => {
    session.findUnique.mockRejectedValueOnce(new Error('connection reset'));
    await expect((await attempt()).result).rejects.toThrow(
      ServiceUnavailableException
    );

    await expect((await attempt()).result).resolves.toBe(true);
    expect(session.findUnique).toHaveBeenCalledTimes(2);
  });

  it('reads an active row once in 30 s, and again after it', async () => {
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);

    await (
      await attempt()
    ).result;
    clock.mockReturnValue(start + 29_000);
    await (
      await attempt()
    ).result;
    expect(session.findUnique).toHaveBeenCalledTimes(1);

    clock.mockReturnValue(start + 31_000);
    session.findUnique.mockResolvedValue({ userId: 'user-1', isActive: false });
    await expect((await attempt()).result).rejects.toMatchObject({
      response: expect.objectContaining({ error: 'SESSION_REVOKED' }),
    });
    expect(session.findUnique).toHaveBeenCalledTimes(2);
  });

  it('does not answer for another user from the snapshot of a sid', async () => {
    await (
      await attempt()
    ).result;

    await expect(
      (await attempt({ ...claims, id: 'user-2', sub: 'user-2' })).result
    ).rejects.toMatchObject({
      response: expect.objectContaining({ error: 'SESSION_REVOKED' }),
    });
  });

  it('never writes user_sessions', async () => {
    await (
      await attempt()
    ).result;
    clearUserActiveCache();
    session.findUnique.mockResolvedValue({ userId: 'user-1', isActive: false });
    await expect((await attempt()).result).rejects.toThrow(
      UnauthorizedException
    );

    for (const [name, fn] of Object.entries(session)) {
      if (name !== 'findUnique') expect(fn).not.toHaveBeenCalled();
    }
  });
});

// The same pure rules as the monolith's `judgeSession` (lib/auth/user-active.ts); a JWT cannot
// carry NaN or Infinity, so the non-finite `authTime` guard is only reachable here.
describe('judgeSession (CODE-02A)', () => {
  const admin = {
    isActive: true,
    deletedAt: null,
    sessionVersion: 0,
    role: 'ADMIN',
    tier: 'PRO',
    twoFactorEnabled: true,
  };
  const nowMs = 2_000_000_000_000;

  it('treats an authTime that is not a finite number as missing for an ADMIN', () => {
    for (const authTime of ['yesterday', NaN, Infinity, null, {}]) {
      expect(judgeSession({ authTime }, admin, { nowMs })).toEqual({
        ok: false,
        code: 'SESSION_EXPIRED',
      });
    }
  });

  it('ends an ADMIN session just past 12 hours and keeps one just inside', () => {
    const at = (seconds: number): number => Math.floor(nowMs / 1000) - seconds;

    expect(
      judgeSession({ authTime: at(12 * HOUR - 60) }, admin, { nowMs })
    ).toMatchObject({ ok: true });
    expect(
      judgeSession({ authTime: at(12 * HOUR + 60) }, admin, { nowMs })
    ).toEqual({ ok: false, code: 'SESSION_EXPIRED' });
  });

  it("lets the request through on 'error', and refuses 'missing' in production only", () => {
    expect(judgeSession({}, 'error', { production: true })).toEqual({
      ok: true,
      state: null,
    });
    expect(judgeSession({}, 'missing', { production: true })).toEqual({
      ok: false,
      code: 'ACCOUNT_DEACTIVATED',
    });
    expect(judgeSession({}, 'missing', { production: false })).toEqual({
      ok: true,
      state: null,
    });
  });
});
