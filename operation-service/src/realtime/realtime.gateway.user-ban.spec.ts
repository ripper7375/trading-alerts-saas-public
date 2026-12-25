/**
 * UB-2b: on a `ub:events` message the gateway drops the user's open sockets at once, instead of
 * waiting for the 60 s sweep (design §9.3).
 */

import type { Redis } from 'ioredis';
import type { Server } from 'socket.io';

import { USER_BAN_EVENTS_CHANNEL } from '../user-ban/ban-events';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { RealtimeGateway } from './realtime.gateway';

jest.mock('@socket.io/redis-adapter', () => ({ createAdapter: jest.fn() }));

async function harness() {
  let onMessage: (channel: string, raw: string) => void = () => {};
  const subscribe = jest.fn().mockResolvedValue(1);
  const redis = {
    duplicate: jest.fn(),
    on: jest.fn((event: string, handler: typeof onMessage) => {
      if (event === 'message') onMessage = handler;
    }),
    subscribe,
    quit: jest.fn().mockResolvedValue('OK'),
  };
  redis.duplicate.mockReturnValue(redis);
  const disconnectSockets = jest.fn();
  const server = {
    adapter: jest.fn(),
    to: jest.fn().mockReturnValue({ emit: jest.fn() }),
    in: jest.fn().mockReturnValue({ disconnectSockets }),
  };
  const gateway = new RealtimeGateway(
    { getClient: () => redis as unknown as Redis } as unknown as RedisService,
    {} as PrismaService
  );
  gateway.server = server as unknown as Server;
  await gateway.afterInit(server as unknown as Server);
  const publish = (message: unknown) =>
    onMessage(
      USER_BAN_EVENTS_CHANNEL,
      typeof message === 'string' ? message : JSON.stringify(message)
    );
  return { gateway, server, subscribe, disconnectSockets, publish };
}

describe('RealtimeGateway and user-ban events', () => {
  let h: Awaited<ReturnType<typeof harness>>;

  beforeEach(async () => {
    h = await harness();
  });

  afterEach(async () => {
    await h.gateway.onModuleDestroy();
  });

  it('listens on the user-ban channel', () => {
    expect(h.subscribe).toHaveBeenCalledWith(USER_BAN_EVENTS_CHANNEL);
  });

  it.each(['BANNED', 'TERMINATED'])(
    'closes every socket of a %s user',
    (accountStatus) => {
      h.publish({ userId: 'u1', accountStatus });

      expect(h.server.in).toHaveBeenCalledWith('user:u1');
      expect(h.disconnectSockets).toHaveBeenCalledWith(true);
    }
  );

  it('closes nothing on an unban', () => {
    h.publish({ userId: 'u1', accountStatus: 'ACTIVE' });

    expect(h.disconnectSockets).not.toHaveBeenCalled();
  });

  it.each(['not json', '{}', '{"userId":""}', '{"userId":"u1"}'])(
    'discards %s',
    (raw) => {
      h.publish(raw);

      expect(h.disconnectSockets).not.toHaveBeenCalled();
    }
  );
});
