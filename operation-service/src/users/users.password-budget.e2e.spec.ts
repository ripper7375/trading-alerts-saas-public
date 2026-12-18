/**
 * The per-user failed current-password budget of `POST /user/password` (the route the monolith
 * forwards to), over HTTP.
 *
 * The route takes the current password and, when it is right, sets a new one, so without a budget a
 * stolen session could guess the password without end. Five attempts per user per 15 minutes,
 * counted before the password is looked at, in a counter of its own (`password-change:fail:<userId>`),
 * apart from the 2FA budgets. A right current password clears it. Redis down fails CLOSED (503), and
 * the old password stays. The monolith's local route does the same
 * (`__tests__/api/user-password-budget.test.ts`).
 *
 * Real controller, real service, real `AllExceptionsFilter`; the database, Redis and the JWT guard
 * are stand-ins.
 */
import type { Server } from 'node:http';

import { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request, { type Response } from 'supertest';

import {
  createAccountDbFake,
  type AccountDbFake,
} from '../../test/account-db-fake';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TwoFactorService } from '../auth/two-factor.service';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

const KEY = 'password-change:fail:user-1';
const GOOD_PASSWORD = 'Correct-password1';
const WRONG_PASSWORD = 'Wrong-password1';
const NEW_PASSWORD = 'Brand-new-password2';
const BLOCKED = 'Too many failed attempts. Please try again later.';
const UNAVAILABLE = 'Service temporarily unavailable. Please try again later.';

describe('password change: the failed current-password budget (HTTP)', () => {
  const store = new Map<string, { value: number; ttl: number | null }>();
  let redisFail: 'all' | 'del' | null = null;
  const guard = (command: 'del' | 'other'): void => {
    if (redisFail === 'all' || redisFail === command) {
      throw new Error('redis down');
    }
  };
  const redisClient = {
    incr: jest.fn(async (key: string): Promise<number> => {
      guard('other');
      const next = (store.get(key)?.value ?? 0) + 1;
      store.set(key, { value: next, ttl: store.get(key)?.ttl ?? null });
      return next;
    }),
    ttl: jest.fn(async (key: string): Promise<number> => {
      guard('other');
      const entry = store.get(key);
      if (!entry) return -2;
      return entry.ttl ?? -1;
    }),
    expire: jest.fn(async (key: string, ttl: number): Promise<number> => {
      guard('other');
      const entry = store.get(key);
      if (entry) entry.ttl = ttl;
      return entry ? 1 : 0;
    }),
    del: jest.fn(async (key: string): Promise<number> => {
      guard('del');
      return store.delete(key) ? 1 : 0;
    }),
  };

  // The route's cost-12 hash takes seconds under Jest, so `newHash` stands in for it. `compare`
  // stays real: it calls `bcrypt.hash` itself, with the stored salt, so only a numeric cost is stubbed.
  const newHash = jest.fn<Promise<string>, []>();
  const realHash = bcrypt.hash.bind(bcrypt) as (...args: unknown[]) => unknown;
  let app: INestApplication;
  let fake: AccountDbFake;
  let oldHash: string;
  let callerId = 'user-1';

  const seed = (overrides: Record<string, unknown> = {}): AccountDbFake =>
    createAccountDbFake({
      users: [
        {
          id: 'user-1',
          email: 'alice@example.com',
          name: 'Alice',
          password: oldHash,
          sessionVersion: 2,
          ...overrides,
        },
      ],
      refreshTokens: [{ id: 'rt-1', userId: 'user-1', hashedToken: 'a' }],
    });

  beforeAll(async () => {
    oldHash = await bcrypt.hash(GOOD_PASSWORD, 4);
    const prisma = {
      user: {
        findUnique: (args: never) => fake.client.user.findUnique(args),
      },
      userPreferences: {
        findUnique: async () => ({
          preferences: { passwordChangeAlerts: false },
        }),
      },
      $transaction: (callback: never) => fake.$transaction(callback),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prisma },
        { provide: TwoFactorService, useValue: {} },
        { provide: RedisService, useValue: { getClient: () => redisClient } },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: {
          switchToHttp: () => { getRequest: () => Record<string, unknown> };
        }) => {
          context.switchToHttp().getRequest()['user'] = { id: callerId };
          return true;
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    // Bind the HTTP server once, for the whole file. `supertest` listens on port 0 by itself when
    // the server is not listening, and then closes that listener as soon as the FIRST request
    // finishes, which resets the other requests of a parallel burst (ECONNRESET). A server that
    // is already listening is left alone. `listen` runs `init` first.
    await app.listen(0);
  });

  afterAll(async () => {
    const server = app.getHttpServer() as Server;
    server.closeAllConnections?.();
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    store.clear();
    redisFail = null;
    callerId = 'user-1';
    fake = seed();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    newHash.mockReset().mockResolvedValue('new-password-hash');
    jest
      .spyOn(bcrypt, 'hash')
      .mockImplementation(((
        value: string,
        salt: unknown,
        ...rest: unknown[]
      ) =>
        typeof salt === 'number'
          ? newHash()
          : realHash(value, salt, ...rest)) as never);
  });

  // No request may outlive its test: a straggler would reach the shared Redis stand-in after the
  // next `beforeEach` has cleared it, and be counted there.
  afterEach(async () => {
    await Promise.allSettled([...inFlight]);
    jest.restoreAllMocks();
  });

  const inFlight = new Set<Promise<unknown>>();

  /** Sends the request now and remembers it until it settles, so `afterEach` can wait for it. */
  const post = (body: Record<string, unknown>): Promise<Response> => {
    const pending = Promise.resolve(
      request(app.getHttpServer()).post('/user/password').send(body)
    ) as Promise<Response>;
    const forget = (): void => {
      inFlight.delete(pending);
    };
    inFlight.add(pending);
    pending.then(forget, forget);
    return pending;
  };

  const change = (
    currentPassword = GOOD_PASSWORD,
    newPassword = NEW_PASSWORD
  ) => post({ currentPassword, newPassword });

  const wrongPassword = () => change(WRONG_PASSWORD);

  async function times(count: number): Promise<number[]> {
    const statuses: number[] = [];
    for (let i = 0; i < count; i += 1) {
      statuses.push((await wrongPassword()).status);
    }
    return statuses;
  }

  const storedPassword = (): unknown => fake.user('user-1')['password'];

  it('answers five 401s, then 429 with Retry-After', async () => {
    expect(await times(5)).toEqual(Array(5).fill(401));

    const sixth = await wrongPassword();

    expect(sixth.status).toBe(429);
    expect(sixth.headers['retry-after']).toBe('900');
    expect(sixth.body.error).toBe(BLOCKED);
    expect(sixth.body.message).toBe(BLOCKED);
    expect(storedPassword()).toBe(oldHash);
  });

  it('refuses the right password once blocked, without looking at it', async () => {
    await times(5);
    const compare = jest.spyOn(bcrypt, 'compare');

    const res = await change();

    expect(res.status).toBe(429);
    expect(compare).not.toHaveBeenCalled();
    expect(storedPassword()).toBe(oldHash);
  });

  it('counts before it checks, so a parallel burst gets 5 looks at the password', async () => {
    const compare = jest.spyOn(bcrypt, 'compare');

    const settled = await Promise.allSettled(
      Array.from({ length: 8 }, () => wrongPassword())
    );

    expect(settled.filter((r) => r.status === 'rejected')).toHaveLength(0);
    const statuses = settled.map((r) =>
      r.status === 'fulfilled' ? r.value.status : 0
    );
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(3);
    expect(compare).toHaveBeenCalledTimes(5);
  });

  it('starts a 15 minute window on the first attempt and does not extend it', async () => {
    await times(3);

    expect(store.get(KEY)).toEqual({ value: 3, ttl: 900 });
    expect(redisClient.expire).toHaveBeenCalledTimes(1);
  });

  it('says how long is left of the window', async () => {
    store.set(KEY, { value: 5, ttl: 37 });

    const res = await change();

    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBe('37');
  });

  it('clears the budget BEFORE it changes the password', async () => {
    await times(4);
    expect(store.get(KEY)?.value).toBe(4);
    let failuresWhenHashed: boolean | undefined;
    newHash.mockImplementation(async () => {
      failuresWhenHashed = store.has(KEY);
      return 'new-password-hash';
    });

    const res = await change();

    expect(res.status).toBe(200);
    expect(failuresWhenHashed).toBe(false);
    expect(store.has(KEY)).toBe(false);
    expect(storedPassword()).not.toBe(oldHash);
  });

  it('clears the budget on a right current password even when the new one is refused', async () => {
    await times(4);

    const res = await change(GOOD_PASSWORD, GOOD_PASSWORD);

    expect(res.status).toBe(400);
    expect(store.has(KEY)).toBe(false);
  });

  it('is separate from the 2FA budgets, both ways', async () => {
    const others = [
      '2fa:fail:user-1',
      '2fa:disable:fail:user-1',
      '2fa:backup-codes:fail:user-1',
    ];
    for (const key of others) store.set(key, { value: 99, ttl: 900 });

    expect((await wrongPassword()).status).toBe(401);
    expect((await change()).status).toBe(200);

    for (const key of others) expect(store.get(key)?.value).toBe(99);
  });

  it('is one budget per user', async () => {
    await times(6);
    callerId = 'user-2';
    fake = seed({ id: 'user-2' });

    expect((await wrongPassword()).status).toBe(401);
  });

  describe('spends nothing on a request that cannot change the password', () => {
    it('an invalid body', async () => {
      const res = await post({});

      expect(res.status).toBe(400);
      expect(redisClient.incr).not.toHaveBeenCalled();
    });

    it.each([
      ['an OAuth-only account', { password: null }, 400],
      ['no such user', { id: 'someone-else' }, 404],
    ])('%s', async (_label, overrides, status) => {
      fake = seed(overrides);

      expect((await change()).status).toBe(status);
      expect(redisClient.incr).not.toHaveBeenCalled();
    });
  });

  describe('when Redis is down (fails closed)', () => {
    it('answers 503 without looking at the password', async () => {
      redisFail = 'all';
      const compare = jest.spyOn(bcrypt, 'compare');

      const res = await change();

      expect(res.status).toBe(503);
      expect(res.body.error).toBe(UNAVAILABLE);
      expect(res.body.message).toBe(UNAVAILABLE);
      expect(compare).not.toHaveBeenCalled();
      expect(storedPassword()).toBe(oldHash);
    });

    it('keeps the old password when the budget cannot be cleared', async () => {
      redisFail = 'del';

      const res = await change();

      expect(res.status).toBe(503);
      expect(res.body.message).toBe(UNAVAILABLE);
      expect(newHash).not.toHaveBeenCalled();
      expect(storedPassword()).toBe(oldHash);
      expect(fake.user('user-1')['sessionVersion']).toBe(2);
      expect(fake.refreshTokensOf('user-1')).toHaveLength(1);
    });
  });
});
