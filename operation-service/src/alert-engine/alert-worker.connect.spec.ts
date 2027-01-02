/**
 * The worker's Redis connections while they are still opening, with a real ioredis against an
 * in-process Redis. alert-worker.service.spec.ts mocks ioredis, so it cannot show this.
 */
import { startRedisServerFake } from '../../test/redis-server-fake';
import { AlertWorkerService } from './alert-worker.service';

type Deps = ConstructorParameters<typeof AlertWorkerService>;

describe('AlertWorkerService start, against a Redis server', () => {
  const originalUrl = process.env['REDIS_URL'];

  afterAll(() => {
    process.env['REDIS_URL'] = originalUrl;
  });

  // Seen in CI on 2027-01-02: a subscribe that reached Redis before ioredis had sent the INFO of
  // its ready check left the connection in subscriber mode, INFO was refused, and start() failed.
  it('starts when the watches load before the connection handshake is over', async () => {
    const server = await startRedisServerFake({ clientReplyDelayMs: 200 });
    process.env['REDIS_URL'] = server.url;

    // Both connections are open and waiting for the reply to their CLIENT SETINFO.
    const handshaking = (): boolean =>
      new Set(
        server.log
          .filter((entry) => entry.command === 'client')
          .map((entry) => entry.connection)
      ).size === 2;
    const findMany = jest.fn(async () => {
      while (!handshaking()) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      return [];
    });

    const service = new AlertWorkerService(
      { drawingAlert: { findMany } } as unknown as Deps[0],
      { startWorker: jest.fn() } as unknown as Deps[1],
      {} as Deps[2]
    );

    try {
      await service.start();

      expect(service.isRunning()).toBe(true);
      expect(
        server.log
          .filter((entry) => /subscribe$/.test(entry.command))
          .map((entry) => [entry.command, ...entry.args])
      ).toEqual([
        ['psubscribe', 'prices:*'],
        ['subscribe', 'alerts:changed'],
      ]);
    } finally {
      await service.stop();
      await server.stop();
    }
  });
});
