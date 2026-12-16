/**
 * The failed-password budget of replacing the backup codes, over HTTP.
 *
 * Two routes reach `TwoFactorService.regenerateBackupCodes()`: `POST /auth/2fa/backup-codes` and
 * `POST /user/2fa/backup-codes` (the one the monolith forwards to). Both must answer the 6th wrong
 * password with 429 and a `Retry-After` header. Real controllers, real service, real
 * `AllExceptionsFilter`; the database, Redis and the JWT guard are stand-ins.
 */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';

import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { TwoFactorController } from './two-factor.controller';
import { TwoFactorService } from './two-factor.service';

describe('2FA backup-code regeneration budget (HTTP)', () => {
  const counters = new Map<string, number>();
  let redisDown = false;
  const guard = (): void => {
    if (redisDown) throw new Error('redis down');
  };
  const redisClient = {
    incr: async (key: string): Promise<number> => {
      guard();
      counters.set(key, (counters.get(key) ?? 0) + 1);
      return counters.get(key)!;
    },
    ttl: async (): Promise<number> => 600,
    expire: async (): Promise<number> => 1,
    del: async (key: string): Promise<number> => (counters.delete(key) ? 1 : 0),
  };
  const update = jest.fn(async () => ({ id: 'user-1' }));
  let app: INestApplication;

  beforeAll(async () => {
    const user = {
      id: 'user-1',
      email: 'alice@example.com',
      password: await bcrypt.hash('correct-password', 4),
      twoFactorEnabled: true,
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [TwoFactorController, UsersController],
      providers: [
        TwoFactorService,
        {
          provide: PrismaService,
          useValue: { user: { findUnique: async () => user, update } },
        },
        {
          provide: RedisService,
          useValue: { getClient: () => redisClient },
        },
        {
          // What UsersService.regenerateBackupCodes() does: hand over to TwoFactorService.
          provide: UsersService,
          inject: [TwoFactorService],
          useFactory: (twoFactor: TwoFactorService) => ({
            regenerateBackupCodes: (
              userId: string,
              password: string,
              email?: string
            ) => twoFactor.regenerateBackupCodes(userId, password, email),
          }),
        },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: {
          switchToHttp: () => { getRequest: () => Record<string, unknown> };
        }) => {
          context.switchToHttp().getRequest()['user'] = {
            id: 'user-1',
            email: 'alice@example.com',
          };
          return true;
        },
      })
      .compile();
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
  });

  beforeEach(() => {
    counters.clear();
    redisDown = false;
    update.mockClear();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  describe.each(['/user/2fa/backup-codes', '/auth/2fa/backup-codes'])(
    'POST %s',
    (path) => {
      const attempt = (password: string) =>
        request(app.getHttpServer()).post(path).send({ password });

      it('answers five 401s, then 429 with Retry-After', async () => {
        for (let i = 0; i < 5; i += 1) {
          const res = await attempt('wrong-password');
          expect(res.status).toBe(401);
          expect(res.headers['retry-after']).toBeUndefined();
        }
        const sixth = await attempt('wrong-password');

        expect(sixth.status).toBe(429);
        expect(sixth.headers['retry-after']).toBe('600');
        expect(sixth.body.error).toBe(
          'Too many failed attempts. Please try again later.'
        );
        expect(update).not.toHaveBeenCalled();
      });

      it('answers 503 and keeps the codes when Redis is down', async () => {
        redisDown = true;

        const res = await attempt('correct-password');

        expect(res.status).toBe(503);
        expect(res.body.error).toBe(
          'Service temporarily unavailable. Please try again later.'
        );
        expect(update).not.toHaveBeenCalled();
      });
    }
  );
});
