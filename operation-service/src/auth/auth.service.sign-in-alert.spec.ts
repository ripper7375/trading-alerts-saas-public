import type { Request, Response } from 'express';

import { EmailLocaleContextMiddleware } from '../email/email-locale.context';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';
import type { SignInAlertService } from '../security/sign-in-alert.service';

jest.mock('../email/email.util', () => ({
  sendPasswordResetEmail: jest.fn().mockResolvedValue({ success: true }),
  sendVerificationEmail: jest.fn().mockResolvedValue({ success: true }),
  sendWelcomeEmail: jest.fn().mockResolvedValue({ success: true }),
}));

import { AuthService } from './auth.service';
import type { RefreshTokenService } from './refresh-token.service';

/**
 * WS-21: a sign-in through operation-service (the auth bridge and mobile) raises the same
 * new-device alert the monolith raises, without waiting for it. `/auth/login` runs BEFORE the
 * auth guard, so the language of the browser is read from the request's own hint while the
 * request is live, not from the guard's verified owner.
 */
const TEST_SECRET = 'test-nextauth-secret-value-not-real';

const USER = {
  id: 'user-1',
  email: 'alice@example.com',
  name: 'Alice',
  image: null,
  tier: 'PRO',
  role: 'USER',
  isAffiliate: false,
  sessionVersion: 0,
};
const CONTEXT = {
  userAgent: 'Mozilla/5.0 Chrome/126.0',
  ipAddress: '203.0.113.7',
};

type Private = {
  verifyPassword: jest.Mock;
  completeTwoFactorLogin: jest.Mock;
};

describe('AuthService sign-in alert', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  let prisma: {
    userSession: {
      create: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      updateMany: jest.Mock;
    };
    $queryRaw: jest.Mock;
    $transaction: jest.Mock;
  };
  let refreshTokens: { issue: jest.Mock; revokeByRawToken: jest.Mock };
  let alerts: { alert: jest.Mock };
  let service: AuthService;

  beforeEach(() => {
    process.env['NEXTAUTH_SECRET'] = TEST_SECRET;
    prisma = {
      userSession: {
        create: jest.fn().mockResolvedValue({ id: 'sess-1' }),
        // WS-22: the signing-in row is active and nothing is over the two-device limit.
        findFirst: jest.fn().mockResolvedValue({ id: 'sess-1' }),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      $transaction: jest.fn(async (run: (tx: unknown) => unknown) =>
        run(prisma)
      ),
    };
    refreshTokens = {
      issue: jest.fn().mockResolvedValue({ rawToken: 'raw-refresh-token' }),
      revokeByRawToken: jest.fn().mockResolvedValue(undefined),
    };
    alerts = { alert: jest.fn().mockResolvedValue(undefined) };
    service = new AuthService(
      prisma as unknown as PrismaService,
      refreshTokens as unknown as RefreshTokenService,
      {} as unknown as RedisService,
      alerts as unknown as SignInAlertService
    );
    const inner = service as unknown as Private;
    inner.verifyPassword = jest.fn().mockResolvedValue(USER);
    inner.completeTwoFactorLogin = jest.fn().mockResolvedValue(USER);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    process.env['NEXTAUTH_SECRET'] = originalSecret;
  });

  /** Runs `work` the way a request does: inside the e-mail hint middleware. */
  function inRequest<T>(
    headers: Record<string, string>,
    work: () => Promise<T>
  ): Promise<T> {
    let result: Promise<T> | undefined;
    new EmailLocaleContextMiddleware().use(
      {
        header: (name: string) => headers[name.toLowerCase()],
      } as unknown as Request,
      {} as Response,
      () => {
        result = work();
      }
    );
    return result as Promise<T>;
  }

  it('raises one alert for the account, the device and the request language', async () => {
    const result = await inRequest({ 'x-email-language': 'th' }, () =>
      service.login('alice@example.com', 'pw', CONTEXT)
    );

    expect(result.accessToken).toEqual(expect.any(String));
    expect(alerts.alert).toHaveBeenCalledTimes(1);
    const [user, context, hint, options] = alerts.alert.mock.calls[0];
    expect(user).toEqual({
      id: 'user-1',
      email: 'alice@example.com',
      name: 'Alice',
    });
    expect(context).toEqual(CONTEXT);
    expect(hint.language).toBe('th');
    expect(options).toEqual({
      provider: 'credentials',
      signedOutDevices: [],
    });
  });

  it('does the same when a 2FA code completes the sign-in', async () => {
    await service.login('__2fa_verified__', 'completion-token', CONTEXT);

    expect(alerts.alert).toHaveBeenCalledTimes(1);
    expect(alerts.alert.mock.calls[0][0].id).toBe('user-1');
  });

  it('does not wait for the alert', async () => {
    alerts.alert.mockReturnValue(new Promise(() => undefined)); // never settles

    const result = await service.login('alice@example.com', 'pw', CONTEXT);

    expect(result.refreshToken).toBe('raw-refresh-token');
  });

  it('a rejected alert does not fail the sign-in, and is not left unhandled', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    alerts.alert.mockRejectedValue(new Error('mail down'));

    try {
      await expect(
        service.login('alice@example.com', 'pw', CONTEXT)
      ).resolves.toMatchObject({ refreshToken: 'raw-refresh-token' });
      // Let a stray rejection surface.
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.off('unhandledRejection', unhandled);
    }

    expect(unhandled).not.toHaveBeenCalled();
  });

  it('an alert that throws at once does not fail the sign-in', async () => {
    alerts.alert.mockImplementation(() => {
      throw new Error('boom');
    });

    await expect(
      service.login('alice@example.com', 'pw', CONTEXT)
    ).resolves.toMatchObject({ refreshToken: 'raw-refresh-token' });
  });

  it('raises nothing for a sign-in that failed', async () => {
    refreshTokens.issue.mockRejectedValue(new Error('db down'));

    await expect(
      service.login('alice@example.com', 'pw', CONTEXT)
    ).rejects.toThrow('db down');
    expect(alerts.alert).not.toHaveBeenCalled();
  });

  it('raises nothing for a wrong password', async () => {
    (service as unknown as Private).verifyPassword.mockRejectedValue(
      new Error('InvalidCredentials')
    );

    await expect(
      service.login('alice@example.com', 'bad', CONTEXT)
    ).rejects.toThrow();
    expect(alerts.alert).not.toHaveBeenCalled();
  });

  it('works without the alert service (it is optional)', async () => {
    const bare = new AuthService(
      prisma as unknown as PrismaService,
      refreshTokens as unknown as RefreshTokenService,
      {} as unknown as RedisService
    );
    (bare as unknown as Private).verifyPassword = jest
      .fn()
      .mockResolvedValue(USER);

    await expect(
      bare.login('alice@example.com', 'pw', CONTEXT)
    ).resolves.toMatchObject({ refreshToken: 'raw-refresh-token' });
    // ... and quietly: nothing is logged as an error.
    expect(console.error).not.toHaveBeenCalled();
  });
});
