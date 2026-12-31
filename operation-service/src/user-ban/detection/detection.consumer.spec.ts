/**
 * The reader of the signal stream: it creates its group, acknowledges what was dealt with, tries a
 * failed entry again a few times, and stays idle without a key ring.
 */

import { Logger } from '@nestjs/common';

import { FakeDetectionRedis } from '../../../test/detection-fakes';
import type { RedisService } from '../../redis/redis.service';

import { DetectionConsumer } from './detection.consumer';
import type { DetectionEngine } from './detection.engine';

const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: Buffer.alloc(32, 7).toString('base64') },
});

function setup(process_: jest.Mock = jest.fn().mockResolvedValue('stored')) {
  const redis = new FakeDetectionRedis();
  const consumer = new DetectionConsumer(
    { getClient: () => redis } as unknown as RedisService,
    { process: process_ } as unknown as DetectionEngine
  );
  return { redis, consumer, engine: process_ };
}

beforeAll(() => {
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
beforeEach(() => {
  process.env['UB_KEYRING'] = KEYRING;
});
afterAll(() => {
  delete process.env['UB_KEYRING'];
  jest.restoreAllMocks();
});

describe('DetectionConsumer', () => {
  it('creates its group from the start of the stream, once', async () => {
    const { redis, consumer } = setup();
    await consumer.ensureGroup(redis as never);
    await expect(consumer.ensureGroup(redis as never)).resolves.toBeUndefined();
    expect(redis.calls[0]).toBe('xgroup CREATE ub:sig ub-engine 0 MKSTREAM');
  });

  it('removes an entry from the stream once it is dealt with', async () => {
    const { redis, consumer } = setup();
    await redis.xadd('1-0', ['e', 'one']);
    await consumer.drain(redis as never);
    expect(redis.removed).toEqual(['1-0']);
  });

  it('keeps a failed entry in the stream', async () => {
    const { redis, consumer } = setup(
      jest.fn().mockRejectedValue(new Error('database away'))
    );
    await redis.xadd('1-0', ['e', 'one']);
    await consumer.drain(redis as never);
    expect(redis.removed).toEqual([]);
  });

  it('listens for errors of its connection', async () => {
    const { redis, consumer } = setup();
    consumer.start();
    await consumer.onModuleDestroy();
    expect(redis.listened).toContain('error');
  });

  it('does not hold up a shutdown for a signal that hangs', async () => {
    const { redis, consumer } = setup(
      jest.fn().mockReturnValue(new Promise(() => undefined))
    );
    await redis.xadd('1-0', ['e', 'one']);
    consumer.start();
    await new Promise((resolve) => setImmediate(resolve));
    const started = Date.now();
    await consumer.onModuleDestroy();
    expect(Date.now() - started).toBeLessThan(5_000);
  }, 10_000);

  it('hands each entry to the engine and acknowledges it', async () => {
    const { redis, consumer, engine } = setup();
    await redis.xadd('1-0', ['e', '{"a":1}']);
    await redis.xadd('2-0', ['e', '{"a":2}']);
    await expect(consumer.drain(redis as never)).resolves.toBe(2);
    expect(engine.mock.calls.map((call) => call[0])).toEqual([
      '{"a":1}',
      '{"a":2}',
    ]);
    expect(redis.stream.every((entry) => entry.acked)).toBe(true);
  });

  it('gives an entry with no signal field to the engine as empty text', async () => {
    const { redis, consumer, engine } = setup();
    await redis.xadd('1-0', ['other', 'x']);
    await consumer.drain(redis as never);
    expect(engine).toHaveBeenCalledWith('');
  });

  it('leaves a failed entry in the stream and takes it up again', async () => {
    const engine = jest
      .fn()
      .mockRejectedValueOnce(new Error('database away'))
      .mockResolvedValue('stored');
    const { redis, consumer } = setup(engine);
    await redis.xadd('1-0', ['e', 'one']);

    await consumer.drain(redis as never);
    expect(redis.stream[0]).toMatchObject({ pending: true, acked: false });

    await consumer.drain(redis as never);
    expect(redis.stream[0]!.acked).toBe(true);
    expect(engine).toHaveBeenCalledTimes(2);
  });

  it('gives up on an entry that keeps failing', async () => {
    const engine = jest.fn().mockRejectedValue(new Error('always'));
    const { redis, consumer } = setup(engine);
    await redis.xadd('1-0', ['e', 'one']);
    for (let i = 0; i < 10; i += 1) await consumer.drain(redis as never);
    expect(redis.stream[0]!.acked).toBe(true);
    expect(engine).toHaveBeenCalledTimes(5);
  });

  it('starts reading on its own connection and stops with the module', async () => {
    const { redis, consumer, engine } = setup();
    await redis.xadd('1-0', ['e', 'one']);
    consumer.start();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    await consumer.onModuleDestroy();
    expect(engine).toHaveBeenCalledWith('one');
    expect(redis.status).toBe('end');
  });

  it('stays idle without a usable key ring', async () => {
    process.env['UB_KEYRING'] = '';
    const { redis, consumer, engine } = setup();
    await redis.xadd('1-0', ['e', 'one']);
    consumer.start();
    await new Promise((resolve) => setImmediate(resolve));
    await consumer.onModuleDestroy();
    expect(engine).not.toHaveBeenCalled();
    expect(redis.calls).toHaveLength(0);
  });
});
