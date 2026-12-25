/**
 * Two instances of operation-service on one Redis (every Railway deploy overlaps them; replicas
 * would keep it that way): one message on a Redis channel must reach each browser ONCE.
 *
 * Every instance subscribes to these channels itself, so each must deliver to its own sockets only.
 * Sending through the socket.io Redis adapter instead gives each browser one copy per instance.
 *
 * Real: two Nest apps, socket.io, ioredis, @socket.io/redis-adapter. Redis itself is the in-process
 * server of test/redis-pubsub-fake.ts.
 */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import hkdf from '@panva/hkdf';
import Redis from 'ioredis';
import { EncryptJWT } from 'jose';
import type { AddressInfo } from 'net';
import { io, type Socket as ClientSocket } from 'socket.io-client';

import {
  startRedisPubSubFake,
  type RedisPubSubFake,
} from '../../test/redis-pubsub-fake';
import type { AlertFiredMessage } from '../alert-engine/notify-bridge.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { USER_BAN_EVENTS_CHANNEL } from '../user-ban/ban-events';

import { RealtimeGateway } from './realtime.gateway';

const TEST_SECRET = 'test-nextauth-secret-value-not-real';
const USER_ID = 'user-fanout-1';
/** Long enough for a second copy to travel instance -> Redis -> instance -> browser. */
const SETTLE_MS = 250;

// Mirrors next-auth/jwt's own encode() — same helper as jwt-auth.guard.spec.ts.
async function mintTestToken(claims: Record<string, unknown>): Promise<string> {
  const key = await hkdf(
    'sha256',
    TEST_SECRET,
    '',
    'NextAuth.js Generated Encryption Key',
    32
  );
  return new EncryptJWT(claims)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + 60 * 60)
    .encrypt(key);
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

async function until(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`never true: ${condition}`);
    await sleep(10);
  }
}

interface Instance {
  app: INestApplication;
  gateway: RealtimeGateway;
  url: string;
  redis: Redis;
}

/** One browser, and every event it has received by name. */
interface Browser {
  socket: ClientSocket;
  received: string[];
}

const count = (browser: Browser, event: string): number =>
  browser.received.filter((name) => name === event).length;

describe('RealtimeGateway with two instances on one Redis', () => {
  let redisServer: RedisPubSubFake;
  let publisher: Redis;
  const instances: Instance[] = [];
  const browsers: Browser[] = [];
  const originalSecret = process.env['NEXTAUTH_SECRET'];

  async function startInstance(): Promise<Instance> {
    const redis = new Redis(redisServer.url);
    const moduleRef = await Test.createTestingModule({
      providers: [
        RealtimeGateway,
        { provide: RedisService, useValue: { getClient: () => redis } },
        {
          provide: PrismaService,
          useValue: {
            user: {
              findUnique: async () => ({
                isActive: true,
                deletedAt: null,
                sessionVersion: 0,
                role: 'USER',
                tier: 'PRO',
              }),
            },
          },
        },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    await app.init();
    await app.listen(0);
    const { port } = app.getHttpServer().address() as AddressInfo;
    return {
      app,
      gateway: moduleRef.get(RealtimeGateway),
      url: `http://localhost:${port}`,
      redis,
    };
  }

  /** A signed-in tab of the same user, connected to this instance. */
  async function openBrowser(instance: Instance): Promise<Browser> {
    const token = await mintTestToken({ sub: USER_ID, id: USER_ID });
    const socket = io(instance.url, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    const browser: Browser = { socket, received: [] };
    browsers.push(browser);
    await new Promise((resolve) => socket.once('authenticated', resolve));
    socket.onAny((event: string) => browser.received.push(event));
    return browser;
  }

  beforeAll(async () => {
    process.env['NEXTAUTH_SECRET'] = TEST_SECRET;
    redisServer = await startRedisPubSubFake();
    publisher = new Redis(redisServer.url);
    instances.push(await startInstance(), await startInstance());
    // afterInit is not awaited by Nest: wait for the last of its three subscriptions.
    await until(
      () => redisServer.subscriberCount(USER_BAN_EVENTS_CHANNEL) === 2
    );
  }, 30_000);

  afterEach(() => {
    browsers.forEach(({ socket }) => socket.disconnect());
    browsers.length = 0;
  });

  afterAll(async () => {
    process.env['NEXTAUTH_SECRET'] = originalSecret;
    for (const { app, gateway, redis } of instances) {
      // The gateway quits its connections before Nest closes the websocket server; the adapter's
      // unsubscribe would then reject. Nothing to unsubscribe from in this test.
      gateway.server.of('/').adapter.close = () => undefined;
      await app.close();
      await redis.quit();
    }
    await publisher.quit();
    await redisServer.stop();
  });

  it('has the Redis adapter carrying a plain room emit between the instances (the arrangement under test)', async () => {
    const onSecond = await openBrowser(instances[1]!);

    instances[0]!.gateway.server.to(`user:${USER_ID}`).emit('cross_instance');

    await until(() => count(onSecond, 'cross_instance') === 1);
  });

  it('delivers one alerts:fired message once to each browser, whichever instance it is on', async () => {
    const onFirst = await openBrowser(instances[0]!);
    const onSecond = await openBrowser(instances[1]!);
    const msg: AlertFiredMessage = {
      userId: USER_ID,
      notification: {
        id: 'alert_a1_1717000000',
        type: 'ALERT',
        title: 't',
        body: 'b',
        priority: 'HIGH',
        link: '/l',
        createdAt: '2026-08-02T00:00:00.000Z',
      },
      marker: {
        symbol: 'XAUUSD',
        timeframe: 'M5',
        levelId: 'l',
        levelPrice: 1,
        touchPrice: 1,
        time: 1,
      },
    };

    // Both instances receive the one publish.
    await expect(
      publisher.publish('alerts:fired', JSON.stringify(msg))
    ).resolves.toBe(2);
    await until(() =>
      [onFirst, onSecond].every(
        (browser) =>
          count(browser, 'notification') > 0 &&
          count(browser, 'alert_fired') > 0
      )
    );
    await sleep(SETTLE_MS);

    expect(onFirst.received.sort()).toEqual(['alert_fired', 'notification']);
    expect(onSecond.received.sort()).toEqual(['alert_fired', 'notification']);
  });

  it('delivers one pro-time:changed message once to each browser', async () => {
    const onFirst = await openBrowser(instances[0]!);
    const onSecond = await openBrowser(instances[1]!);

    await publisher.publish(
      'pro-time:changed',
      JSON.stringify({ userId: USER_ID })
    );
    await until(() =>
      [onFirst, onSecond].every(
        (browser) => count(browser, 'pro_time_changed') > 0
      )
    );
    await sleep(SETTLE_MS);

    expect(onFirst.received).toEqual(['pro_time_changed']);
    expect(onSecond.received).toEqual(['pro_time_changed']);
  });
});
