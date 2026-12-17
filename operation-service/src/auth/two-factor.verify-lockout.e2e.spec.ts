/**
 * What a refused 2FA code says, over HTTP.
 *
 * Two routes reach `TwoFactorService.verify()`: `POST /auth/2fa/verify` and `POST /user/2fa/verify`
 * (the one the monolith forwards to, body and status only, no headers). Both must answer 429 with
 * a JSON `reason`, so the sign-in page can tell a worn-out challenge from the user's cooldown.
 * `AllExceptionsFilter` builds the body, so only a request through it shows what arrives. Real
 * controllers, real service, real filter; the database and Redis are stand-ins.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import jwt from 'jsonwebtoken';
import request from 'supertest';

import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { TwoFactorController } from './two-factor.controller';
import { TwoFactorService } from './two-factor.service';

const SECRET = 'verify-lockout-test-secret';
const TOO_MANY = 'Too many attempts. Please log in again.';

function challenge(jti: string): string {
  return jwt.sign(
    { purpose: '2fa_challenge', email: 'alice@example.com', jti },
    SECRET,
    {
      algorithm: 'HS256',
      issuer: 'davintrade-2fa',
      subject: 'user-1',
      expiresIn: 300,
    }
  );
}

describe('2FA sign-in lockout answers (HTTP)', () => {
  const originalSecret = process.env['NEXTAUTH_SECRET'];
  const counters = new Map<string, number>();
  const spent = new Set<string>();
  const redisClient = {
    incr: async (key: string): Promise<number> => {
      counters.set(key, (counters.get(key) ?? 0) + 1);
      return counters.get(key)!;
    },
    ttl: async (): Promise<number> => 600,
    expire: async (): Promise<number> => 1,
    del: async (key: string): Promise<number> => (counters.delete(key) ? 1 : 0),
    exists: async (key: string): Promise<number> => (spent.has(key) ? 1 : 0),
    set: async (key: string): Promise<'OK'> => {
      spent.add(key);
      return 'OK';
    },
  };
  let app: INestApplication;

  beforeAll(async () => {
    process.env['NEXTAUTH_SECRET'] = SECRET;
    const user = {
      id: 'user-1',
      email: 'alice@example.com',
      twoFactorEnabled: true,
      twoFactorSecret: 'encrypted-secret',
      twoFactorBackupCodes: null,
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [TwoFactorController, UsersController],
      providers: [
        TwoFactorService,
        {
          provide: PrismaService,
          useValue: { user: { findUnique: async () => user } },
        },
        { provide: RedisService, useValue: { getClient: () => redisClient } },
        {
          // What UsersService.verify2FA() does: hand over to TwoFactorService.
          provide: UsersService,
          inject: [TwoFactorService],
          useFactory: (twoFactor: TwoFactorService) => ({
            verify2FA: (code: string, token: string) =>
              twoFactor.verify(code, token),
          }),
        },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      })
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    process.env['NEXTAUTH_SECRET'] = originalSecret;
  });

  beforeEach(() => {
    counters.clear();
    spent.clear();
  });

  describe.each(['/user/2fa/verify', '/auth/2fa/verify'])('POST %s', (path) => {
    const verify = (token: string) =>
      request(app.getHttpServer()).post(path).send({ code: '123456', token });

    it('says CHALLENGE_EXPIRED for a worn-out challenge, with no Retry-After', async () => {
      counters.set('2fa:attempts:worn', 5);

      const res = await verify(challenge('worn'));

      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({
        statusCode: 429,
        error: TOO_MANY,
        message: TOO_MANY,
        reason: 'CHALLENGE_EXPIRED',
      });
      expect(res.body).not.toHaveProperty('retryAfterSeconds');
      expect(res.headers['retry-after']).toBeUndefined();
      expect(spent.has('2fa:used:worn')).toBe(true);
    });

    it('says USER_COOLDOWN with the seconds left, in the body and in Retry-After', async () => {
      counters.set('2fa:fail:user-1', 10);

      const res = await verify(challenge('fresh'));

      expect(res.status).toBe(429);
      expect(res.body).toMatchObject({
        statusCode: 429,
        error: TOO_MANY,
        message: TOO_MANY,
        reason: 'USER_COOLDOWN',
        retryAfterSeconds: 600,
      });
      expect(res.headers['retry-after']).toBe('600');
      expect(spent.has('2fa:used:fresh')).toBe(true);
    });

    it('adds neither field to any other refusal', async () => {
      const res = await verify('not-a-challenge');

      expect(res.status).toBe(401);
      expect(res.body).not.toHaveProperty('reason');
      expect(res.body).not.toHaveProperty('retryAfterSeconds');
    });
  });
});
