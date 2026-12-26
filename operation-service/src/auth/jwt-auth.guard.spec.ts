import {
  ExecutionContext,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import hkdf from '@panva/hkdf';
import { EncryptJWT } from 'jose';

import {
  currentAuthenticatedEmail,
  EmailLocaleContextMiddleware,
} from '../email/email-locale.context';
import type { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard, AuthenticatedRequest } from './jwt-auth.guard';
import {
  clearUserActiveCache,
  forgetSessionState,
  judgeSession,
} from './user-active.util';

const TEST_SECRET = 'test-nextauth-secret-value-not-real';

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

/** The columns the session-state read selects (CODE-02A): what the database says about a user now. */
function stateRow(overrides: Record<string, unknown> = {}) {
  return {
    isActive: true,
    deletedAt: null,
    sessionVersion: 0,
    role: 'USER',
    tier: 'PRO',
    ...overrides,
  };
}

const HOUR = 3600;
const nowSec = (): number => Math.floor(Date.now() / 1000);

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

  it.each([
    ['the claim is true', true, true],
    ['there is no claim', undefined, false],
    ['the claim is not a boolean', 'true', false],
  ])('sets mfa only when %s', async (_name, claim, expected) => {
    const token = await mintTestToken({
      id: 'user-1',
      email: 'alice@example.com',
      tier: 'PRO',
      role: 'USER',
      mfa: claim,
    });
    const request: Partial<AuthenticatedRequest> = {
      headers: { authorization: `Bearer ${token}` },
    };

    await makeGuard().canActivate({
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext);

    expect(request.user?.mfa).toBe(expected);
  });

  describe('the verified e-mail owner of the request (language matching)', () => {
    /** Runs the guard inside the per-request e-mail locale context. */
    async function guardInRequest(
      header: string | undefined
    ): Promise<{ owner: string | undefined; ok: boolean }> {
      const guard = makeGuard();
      const middleware = new EmailLocaleContextMiddleware();
      return new Promise((resolve) => {
        middleware.use(
          { header: () => undefined } as never,
          {} as never,
          () => {
            guard
              .canActivate(contextWithAuthHeader(header))
              .then(
                () => true,
                () => false
              )
              .then((ok) =>
                resolve({ owner: currentAuthenticatedEmail(), ok })
              );
          }
        );
      });
    }

    it('records the token e-mail once every check has passed', async () => {
      const token = await mintTestToken({
        sub: 'user-1',
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'PRO',
        role: 'USER',
      });
      await expect(guardInRequest(`Bearer ${token}`)).resolves.toEqual({
        owner: 'alice@example.com',
        ok: true,
      });
    });

    it('records nothing for a token that is refused', async () => {
      findUnique.mockResolvedValue(stateRow({ isActive: false }));
      const token = await mintTestToken({
        sub: 'user-1',
        id: 'user-1',
        email: 'alice@example.com',
        tier: 'PRO',
        role: 'USER',
      });
      await expect(guardInRequest(`Bearer ${token}`)).resolves.toEqual({
        owner: undefined,
        ok: false,
      });
    });

    it('records nothing without a token', async () => {
      await expect(guardInRequest(undefined)).resolves.toEqual({
        owner: undefined,
        ok: false,
      });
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

  describe('deactivated accounts (F21)', () => {
    const claims = {
      sub: 'user-1',
      id: 'user-1',
      email: 'alice@example.com',
      tier: 'PRO',
      role: 'USER',
      isAffiliate: false,
    };

    it('rejects a valid token whose user is deactivated, with the ACCOUNT_DEACTIVATED code', async () => {
      findUnique.mockResolvedValue(stateRow({ isActive: false }));
      const token = await mintTestToken(claims);

      const attempt = makeGuard().canActivate(
        contextWithAuthHeader(`Bearer ${token}`)
      );

      await expect(attempt).rejects.toThrow(UnauthorizedException);
      await expect(attempt).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'ACCOUNT_DEACTIVATED' }),
      });
      // CODE-02A: one read answers the account's state, version, role and tier together.
      expect(findUnique).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        select: {
          isActive: true,
          deletedAt: true,
          sessionVersion: true,
          role: true,
          tier: true,
          accountStatus: true,
        },
      });
    });

    it('rejects a valid token whose user was soft-deleted', async () => {
      findUnique.mockResolvedValue(
        stateRow({ deletedAt: new Date('2026-10-01') })
      );
      const token = await mintTestToken(claims);

      await expect(
        makeGuard().canActivate(contextWithAuthHeader(`Bearer ${token}`))
      ).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'ACCOUNT_DEACTIVATED' }),
      });
    });

    it('asks the database once per user inside the cache window', async () => {
      const guard = makeGuard();
      const token = await mintTestToken(claims);

      await guard.canActivate(contextWithAuthHeader(`Bearer ${token}`));
      await guard.canActivate(contextWithAuthHeader(`Bearer ${token}`));

      expect(findUnique).toHaveBeenCalledTimes(1);
    });

    it('re-reads a deactivated user every time, so a cancelled deletion lets them back in at once', async () => {
      findUnique.mockResolvedValueOnce(stateRow({ isActive: false }));
      const guard = makeGuard();
      const token = await mintTestToken(claims);

      await expect(
        guard.canActivate(contextWithAuthHeader(`Bearer ${token}`))
      ).rejects.toThrow(UnauthorizedException);

      findUnique.mockResolvedValueOnce(stateRow());
      await expect(
        guard.canActivate(contextWithAuthHeader(`Bearer ${token}`))
      ).resolves.toBe(true);
    });

    it('lets the request through when the lookup fails (a database blip must not sign everyone out)', async () => {
      findUnique.mockRejectedValue(new Error('connection reset'));
      const token = await mintTestToken(claims);

      await expect(
        makeGuard().canActivate(contextWithAuthHeader(`Bearer ${token}`))
      ).resolves.toBe(true);
    });

    it('lets the request through when the row is not found (the F58 flaky id lookup)', async () => {
      findUnique.mockResolvedValue(null);
      const token = await mintTestToken(claims);

      await expect(
        makeGuard().canActivate(contextWithAuthHeader(`Bearer ${token}`))
      ).resolves.toBe(true);
    });

    it('does not touch the database for a token that fails to decode', async () => {
      await expect(
        makeGuard().canActivate(contextWithAuthHeader('Bearer not-a-real-jwe'))
      ).rejects.toThrow(UnauthorizedException);

      expect(findUnique).not.toHaveBeenCalled();
    });
  });

  // CODE-02A: the token is compared with the user's row on every request (cached 30 s).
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

    it('rejects a token whose sessionVersion is behind the database, with the SESSION_REVOKED code', async () => {
      findUnique.mockResolvedValue(stateRow({ sessionVersion: 1 }));
      const { result } = await request({ ...claims, sessionVersion: 0 });

      await expect(result).rejects.toThrow(UnauthorizedException);
      await expect(result).rejects.toMatchObject({
        response: expect.objectContaining({
          statusCode: 401,
          error: 'SESSION_REVOKED',
        }),
      });
    });

    it('accepts a token that has no sessionVersion claim while the row is still 0', async () => {
      findUnique.mockResolvedValue(stateRow({ sessionVersion: 0 }));
      const { result } = await request(claims);

      await expect(result).resolves.toBe(true);
    });

    it('accepts a token whose version matches a bumped row', async () => {
      findUnique.mockResolvedValue(stateRow({ sessionVersion: 3 }));
      const { result } = await request({ ...claims, sessionVersion: 3 });

      await expect(result).resolves.toBe(true);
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

    it('promotes a token to the role and tier the database now holds', async () => {
      findUnique.mockResolvedValue(stateRow({ role: 'USER', tier: 'PRO' }));
      const { result, user } = await request({ ...claims, tier: 'FREE' });

      await expect(result).resolves.toBe(true);
      expect(user()).toMatchObject({ tier: 'PRO', role: 'USER' });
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

    it('lets the request through when the lookup fails (D-7), with the claims of the token', async () => {
      findUnique.mockRejectedValue(new Error('connection reset'));
      process.env['NODE_ENV'] = 'production';
      const { result, user } = await request({ ...claims, sessionVersion: 4 });

      await expect(result).resolves.toBe(true);
      expect(user()).toMatchObject({ role: 'USER', tier: 'PRO' });
    });

    it('rejects a token whose row is missing in production (D-7)', async () => {
      findUnique.mockResolvedValue(null);
      process.env['NODE_ENV'] = 'production';
      const { result } = await request(claims);

      await expect(result).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'ACCOUNT_DEACTIVATED' }),
      });
    });

    it('keeps a token whose row is missing outside production (the F58 id lookup, dev test ids)', async () => {
      findUnique.mockResolvedValue(null);
      process.env['NODE_ENV'] = 'development';
      const { result } = await request(claims);

      await expect(result).resolves.toBe(true);
    });

    it('sees a version bump at once on this instance once the snapshot is forgotten (forgetSessionState)', async () => {
      const guard = makeGuard();
      const token = await mintTestToken({ ...claims, sessionVersion: 0 });
      const call = (): Promise<boolean> =>
        guard.canActivate(contextWithAuthHeader(`Bearer ${token}`));

      await expect(call()).resolves.toBe(true);
      forgetSessionState('user-1');
      findUnique.mockResolvedValue(stateRow({ sessionVersion: 1 }));

      await expect(call()).rejects.toMatchObject({
        response: expect.objectContaining({ error: 'SESSION_REVOKED' }),
      });
    });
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

// WS-12b (CODE-02C): a token that names a device row (`sid`) is refused once that row is revoked,
// and an authenticated request is what "active" means (D-21).
describe('JwtAuthGuard: the device of the token (WS-12b)', () => {
  const MINUTE = 60_000;
  const THIRTY_DAYS = 30 * 24 * 60 * MINUTE;
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const findUser = jest.fn();
  const findSession = jest.fn();
  const updateSession = jest.fn();
  let now: number;

  const claims = {
    sub: 'user-1',
    id: 'user-1',
    email: 'alice@example.com',
    tier: 'PRO',
    role: 'USER',
    isAffiliate: false,
    sid: 'sid-1',
  };
  const adminClaims = { ...claims, role: 'ADMIN', authTime: nowSec() };

  const device = (overrides: Record<string, unknown> = {}) => ({
    userId: 'user-1',
    isActive: true,
    lastActiveAt: new Date(now),
    ...overrides,
  });

  async function attempt(
    tokenClaims: Record<string, unknown> = claims
  ): Promise<{ result: Promise<boolean> }> {
    const token = await mintTestToken(tokenClaims);
    const guard = new JwtAuthGuard({
      user: { findUnique: findUser },
      userSession: { findUnique: findSession, updateMany: updateSession },
    } as unknown as PrismaService);
    return {
      result: guard.canActivate(contextWithAuthHeader(`Bearer ${token}`)),
    };
  }

  const unavailable = expect.objectContaining({
    status: 503,
    response: expect.objectContaining({ error: 'SESSION_CHECK_UNAVAILABLE' }),
  });
  const revoked = expect.objectContaining({
    status: 401,
    response: expect.objectContaining({ error: 'SESSION_REVOKED' }),
  });

  beforeEach(() => {
    process.env['NEXTAUTH_SECRET'] = TEST_SECRET;
    now = Date.now();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    findUser.mockReset();
    findUser.mockResolvedValue(stateRow());
    findSession.mockReset();
    findSession.mockImplementation(async () => device());
    updateSession.mockReset();
    updateSession.mockResolvedValue({ count: 1 });
    clearUserActiveCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    process.env['NEXTAUTH_SECRET'] = originalSecret;
  });

  it('lets an active device through, reading its owner, its flag and when it was last used', async () => {
    await expect((await attempt()).result).resolves.toBe(true);

    expect(findSession).toHaveBeenCalledWith({
      where: { id: 'sid-1' },
      select: { userId: true, isActive: true, lastActiveAt: true },
    });
  });

  it('refuses a revoked device with 401 SESSION_REVOKED', async () => {
    findSession.mockResolvedValue(device({ isActive: false }));
    const { result } = await attempt();

    await expect(result).rejects.toThrow(UnauthorizedException);
    await expect(result).rejects.toEqual(revoked);
    expect(updateSession).not.toHaveBeenCalled();
  });

  it('refuses a missing or foreign row', async () => {
    for (const row of [null, device({ userId: 'someone-else' })]) {
      clearUserActiveCache();
      findSession.mockResolvedValue(row);

      await expect((await attempt()).result).rejects.toEqual(revoked);
    }
  });

  it('passes a token with no sid, or an empty one, without querying', async () => {
    for (const sid of [undefined, '', 7]) {
      await expect((await attempt({ ...claims, sid })).result).resolves.toBe(
        true
      );
    }

    expect(findSession).not.toHaveBeenCalled();
  });

  it('lets a USER through, and answers an ADMIN 503, when the device lookup throws', async () => {
    findSession.mockRejectedValue(new Error('connection reset'));

    await expect((await attempt()).result).resolves.toBe(true);

    clearUserActiveCache();
    findUser.mockResolvedValue(stateRow({ role: 'ADMIN' }));
    const { result } = await attempt(adminClaims);
    await expect(result).rejects.toThrow(ServiceUnavailableException);
    await expect(result).rejects.toEqual(unavailable);
  });

  it('takes the role from the database for that rule, not from the token', async () => {
    findSession.mockRejectedValue(new Error('connection reset'));
    findUser.mockResolvedValue(stateRow({ role: 'ADMIN' }));

    // The token still says USER; the account is an ADMIN.
    await expect(
      (await attempt({ ...claims, authTime: nowSec() })).result
    ).rejects.toEqual(unavailable);

    // The token says ADMIN; the account was demoted.
    clearUserActiveCache();
    findUser.mockResolvedValue(stateRow({ role: 'USER' }));
    await expect((await attempt(adminClaims)).result).resolves.toBe(true);
  });

  it('answers an ADMIN token 503 when the account lookup throws, with or without a sid', async () => {
    findUser.mockRejectedValue(new Error('connection reset'));

    await expect((await attempt(adminClaims)).result).rejects.toEqual(
      unavailable
    );
    await expect(
      (await attempt({ ...adminClaims, sid: undefined })).result
    ).rejects.toEqual(unavailable);
    await expect((await attempt()).result).resolves.toBe(true);
  });

  it('does not cache a lookup error', async () => {
    findSession.mockRejectedValueOnce(new Error('connection reset'));
    await (
      await attempt()
    ).result;
    await (
      await attempt()
    ).result;

    expect(findSession).toHaveBeenCalledTimes(2);
  });

  it('reads an active row once in 30 s, and again after it', async () => {
    const start = now;
    await (
      await attempt()
    ).result;
    now = start + 29_000;
    await (
      await attempt()
    ).result;
    expect(findSession).toHaveBeenCalledTimes(1);

    now = start + 31_000;
    findSession.mockResolvedValue(device({ isActive: false }));
    await expect((await attempt()).result).rejects.toEqual(revoked);
    expect(findSession).toHaveBeenCalledTimes(2);
  });

  it('does not answer for another user from the snapshot of a sid', async () => {
    await (
      await attempt()
    ).result;

    await expect(
      (await attempt({ ...claims, id: 'user-2', sub: 'user-2' })).result
    ).rejects.toEqual(revoked);
  });

  describe('activity (touch)', () => {
    const touched = () => ({
      where: {
        id: 'sid-1',
        userId: 'user-1',
        isActive: true,
        lastActiveAt: { lt: new Date(now - 5 * MINUTE) },
      },
      data: {
        lastActiveAt: new Date(now),
        expiresAt: new Date(now + THIRTY_DAYS),
      },
    });

    it('records a use when the row is older than 5 minutes, and extends the row', async () => {
      findSession.mockResolvedValue(
        device({ lastActiveAt: new Date(now - 6 * MINUTE) })
      );

      await (
        await attempt()
      ).result;

      expect(updateSession).toHaveBeenCalledTimes(1);
      expect(updateSession).toHaveBeenCalledWith(touched());
    });

    it('writes nothing within 5 minutes, to the millisecond', async () => {
      for (const age of [0, 4 * MINUTE, 5 * MINUTE]) {
        clearUserActiveCache();
        findSession.mockResolvedValue(
          device({ lastActiveAt: new Date(now - age) })
        );
        await (
          await attempt()
        ).result;
      }

      expect(updateSession).not.toHaveBeenCalled();
    });

    it('records a use from a cached entry once it has become old, and only once', async () => {
      const start = now;
      findSession.mockResolvedValue(
        device({ lastActiveAt: new Date(start - 5 * MINUTE + 10_000) })
      );
      await (
        await attempt()
      ).result;
      expect(updateSession).not.toHaveBeenCalled();

      now = start + 20_000; // still inside the 30 s snapshot, now past 5 minutes
      await (
        await attempt()
      ).result;
      await (
        await attempt()
      ).result;

      expect(findSession).toHaveBeenCalledTimes(1);
      expect(updateSession).toHaveBeenCalledTimes(1);
    });

    it('keeps the answer when the write fails, says so, and tries again on the next request', async () => {
      const logged = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      findSession.mockResolvedValue(
        device({ lastActiveAt: new Date(now - 6 * MINUTE) })
      );
      updateSession.mockRejectedValue(new Error('connection reset'));

      await expect((await attempt()).result).resolves.toBe(true);
      await expect((await attempt()).result).resolves.toBe(true);

      expect(updateSession).toHaveBeenCalledTimes(2);
      expect(logged).toHaveBeenCalled();
    });
  });
});
