/**
 * @jest-environment node
 */
/**
 * UB-6a: publishing one signal. Off publishes nothing; the kill switch, the allow-list and the caps
 * stop it; a failure drops it and throws nothing.
 */

import { parseUbSignalEnvelope } from '@trading-alerts/types/user-ban';

const mockConfigRows = jest.fn();
const mockXadd = jest.fn();
const mockCounters = new Map<string, number>();
let mockKilled = false;
let mockRedisDown = false;

jest.mock('server-only', () => ({}));

jest.mock('@/lib/security/user-ban/config-rows', () => ({
  readConfigRows: (...a: unknown[]) => mockConfigRows(...a),
}));

jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => {
    if (mockRedisDown) {
      throw new Error('REDIS_URL environment variable is not set');
    }
    return {
      pipeline: () => {
        const results: Array<() => unknown> = [];
        const chain = {
          exists: () => {
            results.push(() => (mockKilled ? 1 : 0));
            return chain;
          },
          incr: (key: string) => {
            results.push(() => {
              const next = (mockCounters.get(key) ?? 0) + 1;
              mockCounters.set(key, next);
              return next;
            });
            return chain;
          },
          expire: () => {
            results.push(() => 1);
            return chain;
          },
          exec: async () => results.map((run) => [null, run()]),
        };
        return chain;
      },
      xadd: (...a: unknown[]) => mockXadd(...a),
    };
  },
}));

import {
  detectionIsOn,
  emitSignal,
  forgetDetectionSettings,
  type SignalDraft,
} from '@/lib/security/user-ban/emitter';

const config = (rows: Record<string, string>): void => {
  mockConfigRows.mockResolvedValue(
    Object.entries(rows).map(([key, value]) => ({ key, value }))
  );
};

const draft = (over: Partial<SignalDraft> = {}): SignalDraft => ({
  ruleId: 'UB-AUTHZ-001',
  actorId: 'user-1',
  attributable: true,
  ctx: {
    method: 'GET',
    route: '/api/admin/users',
    status: 403,
    fetchSite: 'same-origin',
  },
  net: { ip: '203.0.113.7', ipSource: 'x-vercel-forwarded-for' },
  device: { did: 'device-id-1234567890', os: 'windows', browser: 'chrome' },
  ...over,
});

const published = (): Record<string, unknown>[] =>
  mockXadd.mock.calls.map(
    (call) => JSON.parse(call[call.length - 1] as string) as never
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockCounters.clear();
  mockKilled = false;
  mockRedisDown = false;
  forgetDetectionSettings();
  config({ 'user_ban.mode': 'shadow' });
  mockXadd.mockResolvedValue('1-0');
});

describe('mode and kill switch', () => {
  it.each([
    ['no row', {}],
    ['off', { 'user_ban.mode': 'off' }],
    ['an unknown value', { 'user_ban.mode': 'everything' }],
    [
      'off for the family',
      { 'user_ban.mode': 'shadow', 'user_ban.mode.family.AUTHZ': 'off' },
    ],
  ])('publishes nothing with %s', async (_name, rows) => {
    config(rows as Record<string, string>);
    await emitSignal(draft());
    expect(mockXadd).not.toHaveBeenCalled();
    expect(mockCounters.size).toBe(0);
  });

  it('publishes nothing while the kill switch is set', async () => {
    mockKilled = true;
    await emitSignal(draft());
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('publishes nothing for a rule that is switched off', async () => {
    config({
      'user_ban.mode': 'shadow',
      'user_ban.rule.UB-AUTHZ-001.enabled': 'false',
    });
    await emitSignal(draft());
    expect(mockXadd).not.toHaveBeenCalled();
  });
});

describe('the published signal', () => {
  it('is one valid envelope on the trimmed stream', async () => {
    await emitSignal(draft());
    expect(mockXadd).toHaveBeenCalledTimes(1);
    expect(mockXadd.mock.calls[0]!.slice(0, 6)).toEqual([
      'ub:sig',
      'MAXLEN',
      '~',
      200_000,
      '*',
      'e',
    ]);
    const [envelope] = published();
    expect(parseUbSignalEnvelope(envelope).success).toBe(true);
    expect(envelope).toMatchObject({
      v: 1,
      src: 'web-api',
      ruleId: 'UB-AUTHZ-001',
      userId: 'user-1',
      attributable: true,
      authKind: 'cookie',
      ctx: { route: '/api/admin/users', status: 403 },
      net: { ip: '203.0.113.7' },
      device: { did: 'device-id-1234567890' },
    });
  });

  it('names nobody when it is not attributable', async () => {
    await emitSignal(draft({ attributable: false }));
    const [envelope] = published();
    expect(envelope).toMatchObject({ userId: null, attributable: false });
    expect(JSON.stringify(envelope)).not.toContain('user-1');
  });
});

describe('the allow-list (design §8.6)', () => {
  const soon = new Date(Date.now() + 86_400_000).toISOString();
  const gone = new Date(Date.now() - 1_000).toISOString();
  const allow = (kind: string, value: string, expiresAt = soon): void =>
    config({
      'user_ban.mode': 'shadow',
      'user_ban.allowlist': JSON.stringify([
        { kind, value, reason: 'testing', expiresAt },
      ]),
    });

  it.each([
    ['user', 'user-1'],
    ['device', 'device-id-1234567890'],
    ['cidr', '203.0.113.0/24'],
  ])('publishes nothing for a listed %s', async (kind, value) => {
    allow(kind, value);
    await emitSignal(draft());
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('publishes once the entry has ended', async () => {
    allow('user', 'user-1', gone);
    await emitSignal(draft());
    expect(mockXadd).toHaveBeenCalledTimes(1);
  });
});

describe('the caps', () => {
  it('publishes at most 20 signals a minute for one account and rule', async () => {
    for (let i = 0; i < 25; i += 1) await emitSignal(draft());
    expect(mockXadd).toHaveBeenCalledTimes(20);
  });

  // Some rules need more in one window than the usual cap lets through (orders UB-6c1, UB-6c2,
  // UB-7c1), so theirs is higher.
  it.each([
    ['UB-AUTH-001', 20],
    ['UB-CODE-001', 60],
    ['UB-AUTHZ-002', 60],
    ['UB-REC-001', 60],
    // The same cap as the services' emitters (UB-7c3a).
    ['UB-API-001', 60],
  ] as const)(
    'publishes at most %s signals: %i a minute for one account',
    async (ruleId, cap) => {
      for (let i = 0; i < 80; i += 1) await emitSignal(draft({ ruleId }));
      expect(mockXadd).toHaveBeenCalledTimes(cap);
    }
  );

  it('publishes at most 60 signals a minute for one address', async () => {
    for (let i = 0; i < 70; i += 1) {
      await emitSignal(draft({ actorId: `user-${i}` }));
    }
    expect(mockXadd).toHaveBeenCalledTimes(60);
  });

  it('keeps no address in clear in a counter key', async () => {
    await emitSignal(draft());
    expect([...mockCounters.keys()].join()).not.toContain('203.0.113.7');
  });
});

describe('asking whether a rule is recorded', () => {
  it.each([
    ['on, when the mode runs detection', {}, true],
    ['off, when there is no mode row', { 'user_ban.mode': 'off' }, false],
    [
      'off, when the family is off',
      { 'user_ban.mode.family.REC': 'off' },
      false,
    ],
    [
      'off, when the rule is switched off',
      { 'user_ban.rule.UB-REC-001.enabled': 'false' },
      false,
    ],
  ])('says %s', async (_name, rows, on) => {
    config({ 'user_ban.mode': 'shadow', ...rows } as Record<string, string>);
    await expect(detectionIsOn('UB-REC-001')).resolves.toBe(on);
    expect(mockCounters.size).toBe(0);
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('reads the settings once, also for the signal that follows', async () => {
    await detectionIsOn('UB-AUTHZ-001');
    await emitSignal(draft());
    expect(mockConfigRows).toHaveBeenCalledTimes(1);
  });
});

describe('failures drop the signal', () => {
  it('when the settings cannot be read', async () => {
    mockConfigRows.mockRejectedValue(new Error('database away'));
    await expect(emitSignal(draft())).resolves.toBeUndefined();
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('when there is no Redis', async () => {
    mockRedisDown = true;
    await expect(emitSignal(draft())).resolves.toBeUndefined();
  });

  it('when the publish fails', async () => {
    mockXadd.mockRejectedValue(new Error('READONLY'));
    await expect(emitSignal(draft())).resolves.toBeUndefined();
  });

  it('and does not wait for a publish that hangs', async () => {
    mockXadd.mockReturnValue(new Promise(() => undefined));
    const started = Date.now();
    await emitSignal(draft());
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});
