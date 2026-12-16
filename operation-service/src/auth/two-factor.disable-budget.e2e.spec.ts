/**
 * The attempt budget of switching 2FA off, over HTTP (WS-8b Deviation 8(d)).
 *
 * Two routes reach `TwoFactorService.disable()`: `POST /auth/2fa/disable` and
 * `POST /user/2fa/disable` (the one the monolith forwards to). Both must answer the 6th attempt
 * with 429 and a `Retry-After` header. Real controllers, real service, real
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
import { encryptSecret } from '../two-factor/two-factor.util';
import { UsersController } from '../users/users.controller';
import { UsersService } from '../users/users.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { TwoFactorController } from './two-factor.controller';
import { TwoFactorService } from './two-factor.service';

describe('2FA disable attempt budget (HTTP)', () => {
  const originalEncryptionKey = process.env['TWO_FACTOR_ENCRYPTION_KEY'];
  const counters = new Map<string, number>();
  const redisClient = {
    incr: async (key: string): Promise<number> => {
      counters.set(key, (counters.get(key) ?? 0) + 1);
      return counters.get(key)!;
    },
    ttl: async (): Promise<number> => 600,
    expire: async (): Promise<number> => 1,
    del: async (key: string): Promise<number> => (counters.delete(key) ? 1 : 0),
  };
  let app: INestApplication;

  beforeAll(async () => {
    process.env['TWO_FACTOR_ENCRYPTION_KEY'] = 'test-encryption-key-not-real';
    const user = {
      id: 'user-1',
      email: 'alice@example.com',
      name: 'Alice',
      password: await bcrypt.hash('correct-password', 4),
      twoFactorEnabled: true,
      twoFactorSecret: encryptSecret('JBSWY3DPEHPK3PXP'),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [TwoFactorController, UsersController],
      providers: [
        TwoFactorService,
        {
          provide: PrismaService,
          useValue: { user: { findUnique: async () => user } },
        },
        {
          provide: RedisService,
          useValue: { getClient: () => redisClient },
        },
        {
          // What UsersService.disable2FA() does: hand over to TwoFactorService.
          provide: UsersService,
          inject: [TwoFactorService],
          useFactory: (twoFactor: TwoFactorService) => ({
            disable2FA: (
              userId: string,
              password: string,
              code: string,
              ipAddress?: string,
              email?: string
            ) =>
              twoFactor.disable(userId, password, code, { ipAddress }, email),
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
    process.env['TWO_FACTOR_ENCRYPTION_KEY'] = originalEncryptionKey;
  });

  beforeEach(() => {
    counters.clear();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it.each(['/user/2fa/disable', '/auth/2fa/disable'])(
    'POST %s: five 401s, then 429 with Retry-After',
    async (path) => {
      const attempt = () =>
        request(app.getHttpServer())
          .post(path)
          .send({ password: 'wrong-password', code: '123456' });

      for (let i = 0; i < 5; i += 1) {
        const res = await attempt();
        expect(res.status).toBe(401);
        expect(res.headers['retry-after']).toBeUndefined();
      }
      const sixth = await attempt();

      expect(sixth.status).toBe(429);
      expect(sixth.headers['retry-after']).toBe('600');
      expect(sixth.body.error).toBe(
        'Too many failed attempts. Please try again later.'
      );
    }
  );
});
