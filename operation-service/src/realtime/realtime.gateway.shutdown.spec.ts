/**
 * Shutdown order of the realtime gateway and the Redis connections. Production, 2026-12: every
 * instance Railway replaced died with an unhandled `Error: Connection is closed.`, because the
 * connections were quit before socket.io closed and its Redis adapter then unsubscribed on them.
 *
 * Real Nest shutdown sequence, real socket.io with the real Redis adapter and real ioredis; only the
 * Redis server is a stand-in (test/redis-server-fake.ts). An unhandled rejection fails the test.
 */
import { Controller, Get, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { get } from 'http';
import type { AddressInfo } from 'net';

import {
  startRedisServerFake,
  type RedisServerFake,
} from '../../test/redis-server-fake';
import { PrismaService } from '../prisma/prisma.service';
import { RedisModule } from '../redis/redis.module';
import { RedisService } from '../redis/redis.service';
import { USER_BAN_EVENTS_CHANNEL } from '../user-ban/ban-events';

import { RealtimeGateway } from './realtime.gateway';

// Compiling a Nest module is slow when the whole suite runs in parallel (LESSONS-LEARNED L24).
jest.setTimeout(30_000);

/** Polls for an observable outcome instead of guessing how long an async chain takes. */
async function waitUntil(
  done: () => boolean,
  timeoutMs = 10_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** A request that is still running when the shutdown starts, and needs Redis to finish. */
@Controller()
class SlowController {
  static started = false;
  static finish: () => void = () => undefined;

  constructor(private readonly redis: RedisService) {}

  @Get('slow')
  async slow(): Promise<string> {
    await new Promise<void>((resolve) => {
      SlowController.finish = resolve;
      SlowController.started = true;
    });
    return this.redis.getClient().ping();
  }
}

describe('RealtimeGateway shutdown order', () => {
  const originalRedisUrl = process.env['REDIS_URL'];
  let redis: RedisServerFake;
  let app: INestApplication;

  beforeEach(async () => {
    redis = await startRedisServerFake();
    process.env['REDIS_URL'] = redis.url;
    SlowController.started = false;

    const moduleRef = await Test.createTestingModule({
      imports: [RedisModule],
      controllers: [SlowController],
      providers: [RealtimeGateway, { provide: PrismaService, useValue: {} }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.listen(0);
    // Nest does not await afterInit: the ban channel is the last one it subscribes to.
    await waitUntil(() =>
      redis.log.some((entry) => entry.args.includes(USER_BAN_EVENTS_CHANNEL))
    );
  });

  afterEach(async () => {
    await redis.stop();
    if (originalRedisUrl === undefined) delete process.env['REDIS_URL'];
    else process.env['REDIS_URL'] = originalRedisUrl;
  });

  /** Lets replies and rejections that are still on their way arrive. */
  const settle = (): Promise<void> =>
    new Promise((resolve) => setTimeout(resolve, 100));

  it('quits its Redis connections only after the websocket server has closed', async () => {
    await app.get(RedisService).getClient().ping();
    app.getHttpServer().once('close', () => {
      redis.log.push({ connection: 0, command: 'server closed', args: [] });
    });

    await app.close();
    await settle();

    const commands = redis.log.map((entry) => entry.command);
    const serverClosed = commands.indexOf('server closed');
    expect(serverClosed).toBeGreaterThan(-1);
    // socket.io's Redis adapter could still unsubscribe.
    expect(commands).toContain('punsubscribe');
    expect(commands).toContain('unsubscribe');
    // Every connection that was opened is quit, and none before the server closed.
    const opened = new Set(
      redis.log.map((entry) => entry.connection).filter(Boolean)
    );
    const quit = redis.log.filter((entry) => entry.command === 'quit');
    expect(new Set(quit.map((entry) => entry.connection))).toEqual(opened);
    expect(commands.indexOf('quit')).toBeGreaterThan(serverClosed);
  });

  it('keeps the shared Redis connection for a request that is still running', async () => {
    const server = app.getHttpServer();
    const { port } = server.address() as AddressInfo;
    const response = new Promise<{ status?: number; body: string }>(
      (resolve, reject) => {
        get({ port, path: '/slow', agent: false }, (res) => {
          let body = '';
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => resolve({ status: res.statusCode, body }));
        }).on('error', reject);
      }
    );
    await waitUntil(() => SlowController.started);

    const closing = app.close();
    // The server has stopped listening: onModuleDestroy is over and the request is draining.
    await waitUntil(() => !server.listening);
    SlowController.finish();

    await expect(response).resolves.toEqual({ status: 200, body: 'PONG' });
    await closing;
    await settle();
  });

  // Takes seconds when it fails: a queued command rejects only after ioredis has retried.
  it('still shuts down cleanly when Redis cannot be reached', async () => {
    const shared = app.get(RedisService).getClient();
    await shared.ping();
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});

    await redis.stop();
    await waitUntil(() => shared.status === 'reconnecting');

    await expect(app.close()).resolves.toBeUndefined();
    await settle();
    errors.mockRestore();
  });
});
