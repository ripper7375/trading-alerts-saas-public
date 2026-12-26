/**
 * UB-3a: the fresh identity check in front of terminate and its undo (order UB3-7). The monolith
 * mints the token in UB-3c; both sides assert the same literals.
 */

import { ExecutionContext, HttpException } from '@nestjs/common';
import { SignJWT } from 'jose';

import type { RedisService } from '../redis/redis.service';

import {
  USER_BAN_STEP_UP_AUDIENCE,
  USER_BAN_STEP_UP_HEADER,
  USER_BAN_STEP_UP_ISSUER,
  USER_BAN_STEP_UP_MAX_LIFETIME_SECONDS,
  USER_BAN_STEP_UP_PURPOSE,
  UserBanStepUpGuard,
  userBanStepUpKeys,
} from './step-up.guard';

const SECRET = 'test-nextauth-secret-value-not-real';

interface Claims {
  purpose?: unknown;
  iss?: string;
  aud?: string;
  sub?: string;
  jti?: string;
  lifetime?: number;
  issuedAgo?: number;
  secret?: string;
}

function mint(claims: Claims = {}): Promise<string> {
  const issuedAt = Math.floor(Date.now() / 1000) - (claims.issuedAgo ?? 0);
  const token = new SignJWT({
    purpose: 'purpose' in claims ? claims.purpose : 'user_ban_stepup',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(claims.iss ?? 'davintrade-2fa')
    .setAudience(claims.aud ?? 'operation-service:user-ban')
    .setSubject(claims.sub ?? 'admin-1')
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + (claims.lifetime ?? 120));
  const jti = 'jti' in claims ? claims.jti : `jti-${Math.random()}`;
  if (jti !== undefined) token.setJti(jti);
  return token.sign(new TextEncoder().encode(claims.secret ?? SECRET));
}

describe('UserBanStepUpGuard', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const set = jest.fn();
  const client = { status: 'ready', set };
  const guard = new UserBanStepUpGuard({
    getClient: () => client,
  } as unknown as RedisService);

  const contextFor = (
    token: string | undefined,
    userId: string | null = 'admin-1'
  ): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({
          user: userId === null ? undefined : { id: userId },
          headers:
            token === undefined ? {} : { [USER_BAN_STEP_UP_HEADER]: token },
        }),
      }),
    }) as unknown as ExecutionContext;

  const refusal = async (
    token: string | undefined,
    userId?: string | null
  ): Promise<{ status: number; error: unknown }> => {
    try {
      await guard.canActivate(contextFor(token, userId));
    } catch (error) {
      if (error instanceof HttpException) {
        const body = error.getResponse() as { error: string };
        return { status: error.getStatus(), error: body.error };
      }
      throw error;
    }
    throw new Error('expected a refusal');
  };

  const REFUSED = { status: 401, error: 'STEP_UP_REQUIRED' };
  const UNAVAILABLE = { status: 503, error: 'STEP_UP_UNAVAILABLE' };

  beforeEach(() => {
    process.env['NEXTAUTH_SECRET'] = SECRET;
    client.status = 'ready';
    const spent = new Set<string>();
    set.mockReset();
    set.mockImplementation(async (key: string) => {
      if (spent.has(key)) return null;
      spent.add(key);
      return 'OK';
    });
  });

  afterAll(() => {
    if (originalSecret === undefined) delete process.env['NEXTAUTH_SECRET'];
    else process.env['NEXTAUTH_SECRET'] = originalSecret;
  });

  it('uses the literals the monolith mints with', () => {
    expect(USER_BAN_STEP_UP_PURPOSE).toBe('user_ban_stepup');
    expect(USER_BAN_STEP_UP_ISSUER).toBe('davintrade-2fa');
    expect(USER_BAN_STEP_UP_AUDIENCE).toBe('operation-service:user-ban');
    expect(USER_BAN_STEP_UP_HEADER).toBe('x-userban-step-up');
    expect(USER_BAN_STEP_UP_MAX_LIFETIME_SECONDS).toBe(120);
  });

  it('lets a fresh token of this admin through and spends it', async () => {
    const token = await mint({ jti: 'one' });

    await expect(guard.canActivate(contextFor(token))).resolves.toBe(true);

    expect(set).toHaveBeenCalledWith(
      userBanStepUpKeys.used('one'),
      '1',
      'EX',
      300,
      'NX'
    );
    await expect(refusal(token)).resolves.toEqual(REFUSED);
  });

  it.each<[string, Claims]>([
    ['another audience', { aud: 'money-service:payout-approval' }],
    ['another issuer', { iss: 'someone' }],
    ['another purpose', { purpose: 'payout_stepup' }],
    ['no purpose', { purpose: undefined }],
    ['another subject', { sub: 'admin-2' }],
    ['no jti', { jti: undefined }],
    ['a longer life', { lifetime: 121 }],
    ['an expired token', { issuedAgo: 600 }],
    ['another secret', { secret: 'some-other-secret-that-is-long-enough' }],
  ])('refuses %s', async (_name, claims) => {
    await expect(refusal(await mint(claims))).resolves.toEqual(REFUSED);
    expect(set).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'not-a-token'])(
    'refuses the header %p',
    async (token) => {
      await expect(refusal(token)).resolves.toEqual(REFUSED);
    }
  );

  it('refuses a request with no signed-in caller', async () => {
    await expect(refusal(await mint(), null)).resolves.toEqual(REFUSED);
    expect(set).not.toHaveBeenCalled();
  });

  it.each(['close', 'reconnecting', 'end'])(
    'answers 503 at once while Redis is %s',
    async (status) => {
      client.status = status;

      await expect(refusal(await mint())).resolves.toEqual(UNAVAILABLE);
      expect(set).not.toHaveBeenCalled();
    }
  );

  it('answers 503 when Redis cannot be written', async () => {
    set.mockRejectedValue(new Error('down'));

    await expect(refusal(await mint())).resolves.toEqual(UNAVAILABLE);
  });

  it('answers 503 when the service has no secret', async () => {
    delete process.env['NEXTAUTH_SECRET'];

    await expect(refusal(await mint())).resolves.toEqual(UNAVAILABLE);
  });
});
