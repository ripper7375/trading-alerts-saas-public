/** The emitter of this service (order UB-6d1): the checks it makes before one signal is published. */

import {
  parseUbSignalEnvelope,
  UB_KILL_KEY,
} from '@trading-alerts/types/user-ban';

import { createSignalDb, FakeSignalRedis } from '../../../test/signal-fakes';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RedisService } from '../../redis/redis.service';

import { SecuritySignalEmitter, type ServiceSignal } from './signal-emitter';

const SHADOW = { 'user_ban.mode': 'shadow' };

const SIGNAL: ServiceSignal = {
  ruleId: 'UB-AUTHZ-001',
  userId: 'user-1',
  ctx: { method: 'GET', route: '/internal/admin/:id', status: 403 },
  peer: '203.0.113.7',
};

function setup(config: Record<string, string> = SHADOW) {
  const { db, settings, accounts, state } = createSignalDb(config);
  accounts.set('user-1', { role: 'USER' });
  accounts.set('admin-1', { role: 'ADMIN' });
  const redis = new FakeSignalRedis();
  const emitter = new SecuritySignalEmitter(
    db as unknown as PrismaService,
    { getClient: () => redis } as unknown as RedisService
  );
  return { emitter, redis, settings, accounts, state };
}

const allow = (expiresAt: string) =>
  JSON.stringify([
    { kind: 'user', value: 'user-1', reason: 'testing', expiresAt },
  ]);

afterEach(() => {
  jest.useRealTimers();
});

describe('what is published', () => {
  it('is one envelope of this service, on the capped stream', async () => {
    const { emitter, redis } = setup();

    await emitter.emit(SIGNAL);

    expect(redis.added).toHaveLength(1);
    expect(redis.added[0]!.slice(0, 6)).toEqual([
      'ub:sig',
      'MAXLEN',
      '~',
      200_000,
      '*',
      'e',
    ]);
    const [signal] = redis.signals();
    expect(parseUbSignalEnvelope(signal).success).toBe(true);
    expect(signal).toMatchObject({
      src: 'operation-service',
      ruleId: 'UB-AUTHZ-001',
      userId: 'user-1',
      attributable: true,
      authKind: 'bearer',
      ctx: SIGNAL.ctx,
      // No address of this surface is trusted: the peer only bounds the flood.
      net: { ip: null, ipSource: null },
    });
    expect(JSON.stringify(signal)).not.toContain('203.0.113.7');
  });
});

describe('the switches', () => {
  it.each([
    ['no row', {}],
    ['the mode off', { 'user_ban.mode': 'off' }],
    ['the family off', { ...SHADOW, 'user_ban.mode.family.AUTHZ': 'off' }],
    [
      'the rule disabled',
      { ...SHADOW, 'user_ban.rule.UB-AUTHZ-001.enabled': 'false' },
    ],
  ])('publish and count nothing with %s', async (_name, config) => {
    const { emitter, redis } = setup(config);
    await emitter.emit(SIGNAL);
    expect(redis.added).toHaveLength(0);
    expect(redis.counters.size).toBe(0);
    await expect(emitter.isOn(SIGNAL.ruleId)).resolves.toBe(false);
  });

  it('says a rule is on in shadow', async () => {
    const { emitter } = setup();
    await expect(emitter.isOn('UB-API-001')).resolves.toBe(true);
  });

  it('publishes nothing while the kill switch is set', async () => {
    const { emitter, redis } = setup();
    redis.keys.add(UB_KILL_KEY);
    await emitter.emit(SIGNAL);
    expect(redis.added).toHaveLength(0);
  });

  it('reads the settings at most once in ten seconds', async () => {
    jest.useFakeTimers({ now: Date.parse('2027-01-01T00:00:00.000Z') });
    const { emitter, state } = setup();
    await Promise.all([emitter.emit(SIGNAL), emitter.emit(SIGNAL)]);
    await emitter.emit(SIGNAL);
    expect(state.settingsReads).toBe(1);
    jest.setSystemTime(Date.now() + 10_001);
    await emitter.emit(SIGNAL);
    expect(state.settingsReads).toBe(2);
  });
});

describe('who is never reported', () => {
  it('is an allow-listed account, until the entry runs out', async () => {
    const listed = setup({
      ...SHADOW,
      'user_ban.allowlist': allow(new Date(Date.now() + 60_000).toISOString()),
    });
    await listed.emitter.emit(SIGNAL);
    expect(listed.redis.added).toHaveLength(0);

    const expired = setup({
      ...SHADOW,
      'user_ban.allowlist': allow('2020-01-01T00:00:00.000Z'),
    });
    await expired.emitter.emit(SIGNAL);
    expect(expired.redis.added).toHaveLength(1);
  });

  it.each([
    ['an administrator', 'admin-1'],
    ['an account that is gone', 'nobody'],
  ])('is %s', async (_name, userId) => {
    const { emitter, redis } = setup();
    await emitter.emit({ ...SIGNAL, userId });
    expect(redis.added).toHaveLength(0);
  });
});

describe('the caps of one minute', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: Date.parse('2027-01-01T00:00:00.000Z') });
  });

  it('is 20 signals of a rule for one account', async () => {
    const { emitter, redis } = setup();
    for (let i = 0; i < 25; i += 1) {
      await emitter.emit({ ...SIGNAL, peer: `198.51.100.${i}` });
    }
    expect(redis.added).toHaveLength(20);
  });

  it('is 60 for refusals for rate, which are counted to 60', async () => {
    const { emitter, redis } = setup();
    for (let i = 0; i < 65; i += 1) {
      await emitter.emit({
        ...SIGNAL,
        ruleId: 'UB-API-001',
        peer: `198.51.100.${i}`,
      });
    }
    expect(redis.added).toHaveLength(60);
  });

  it('is 60 for refused objects, which are counted to 40', async () => {
    const { emitter, redis } = setup();
    for (let i = 0; i < 65; i += 1) {
      await emitter.emit({
        ...SIGNAL,
        ruleId: 'UB-AUTHZ-002',
        peer: `198.51.100.${i}`,
      });
    }
    expect(redis.added).toHaveLength(60);
  });

  it('is 60 signals from one address', async () => {
    const { emitter, redis, accounts } = setup();
    for (let i = 0; i < 70; i += 1) {
      accounts.set(`u${i}`, { role: 'USER' });
      await emitter.emit({ ...SIGNAL, userId: `u${i}` });
    }
    expect(redis.added).toHaveLength(60);
  });
});

describe('a failure changes nothing for the caller', () => {
  it('drops the signal when Redis is down', async () => {
    const { emitter, redis } = setup();
    redis.down = true;
    await expect(emitter.emit(SIGNAL)).resolves.toBeUndefined();
    expect(redis.added).toHaveLength(0);
  });

  it('gives up when Redis does not answer', async () => {
    jest.useFakeTimers();
    const { emitter, redis } = setup();
    redis.hanging = true;
    const done = emitter.emit(SIGNAL);
    await jest.advanceTimersByTimeAsync(2_000);
    await expect(done).resolves.toBeUndefined();
    expect(redis.added).toHaveLength(0);
  });

  it('drops the signal, and stays off a while, when the database is down', async () => {
    const { emitter, redis, state } = setup();
    state.down = true;
    await expect(emitter.emit(SIGNAL)).resolves.toBeUndefined();
    await expect(emitter.isOn(SIGNAL.ruleId)).resolves.toBe(false);
    expect(redis.added).toHaveLength(0);
  });
});
