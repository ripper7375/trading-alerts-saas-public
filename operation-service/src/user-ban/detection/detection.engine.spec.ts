/**
 * The engine (order UB-6a, section 6): what one signal becomes in shadow mode, and that nothing
 * about an account changes. The fakes have no user and no case table, so a write to either would
 * throw.
 */

import { identityValue, UB_KILL_KEY } from '@trading-alerts/types/user-ban';
import {
  newUbSignalId,
  parseKeyring,
} from '@trading-alerts/types/user-ban-server';

import {
  createDetectionDb,
  FakeDetectionRedis,
} from '../../../test/detection-fakes';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RedisService } from '../../redis/redis.service';

import { DetectionEngine } from './detection.engine';

const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: Buffer.alloc(32, 7).toString('base64') },
});
const ring = parseKeyring({ UB_KEYRING: KEYRING });

const START = Date.parse('2026-12-31T12:00:00.000Z');
const SHADOW = { 'user_ban.mode': 'shadow' };

/** An admin-route denial, `at` seconds after the start. */
function signal(
  route: string,
  at = 0,
  over: Record<string, unknown> = {}
): string {
  const ts = START + at * 1_000;
  return JSON.stringify({
    v: 1,
    id: newUbSignalId(ts),
    ts: new Date(ts).toISOString(),
    src: 'web-api',
    ruleId: 'UB-AUTHZ-001',
    userId: 'user-1',
    attributable: true,
    authKind: 'cookie',
    ctx: { method: 'GET', route, status: 403, fetchSite: 'same-origin' },
    net: { ip: '203.0.113.7', ipSource: 'x-vercel-forwarded-for' },
    device: { did: 'device-id-1234567890', os: 'Windows', browser: 'chrome' },
    ...over,
  });
}

function setup(config: Record<string, string> = SHADOW) {
  const { db, rows, settings } = createDetectionDb(config);
  const redis = new FakeDetectionRedis();
  const engine = new DetectionEngine(
    db as unknown as PrismaService,
    { getClient: () => redis } as unknown as RedisService
  );
  return { engine, rows, redis, settings };
}

beforeAll(() => {
  process.env['UB_KEYRING'] = KEYRING;
});
afterAll(() => {
  delete process.env['UB_KEYRING'];
});

describe('mode and kill switch', () => {
  it.each([
    ['no row', {}],
    ['off', { 'user_ban.mode': 'off' }],
  ])('writes nothing when the mode is %s', async (_name, config) => {
    const { engine, rows, redis } = setup(config);
    await expect(engine.process(signal('/api/admin/users'))).resolves.toBe(
      'ignored'
    );
    expect(rows).toHaveLength(0);
    expect(redis.sets.size).toBe(0);
  });

  it('writes nothing while the kill switch is set', async () => {
    const { engine, rows, redis } = setup();
    redis.keys.add(UB_KILL_KEY);
    await expect(engine.process(signal('/api/admin/users'))).resolves.toBe(
      'ignored'
    );
    expect(rows).toHaveLength(0);
  });

  it('writes nothing for a rule that is switched off', async () => {
    const { engine, rows } = setup({
      ...SHADOW,
      'user_ban.rule.UB-AUTHZ-001.enabled': 'false',
    });
    await engine.process(signal('/api/admin/users'));
    expect(rows).toHaveLength(0);
  });

  it('records shadow whatever enforcing mode is stored', async () => {
    const { engine, rows } = setup({ 'user_ban.mode': 'enforce' });
    await engine.process(signal('/api/admin/users'));
    expect(rows[0]!.mode).toBe('shadow');
  });
});

describe('what is stored', () => {
  it('stores keyed hashes of the identifiers, and the address for 90 days', async () => {
    const { engine, rows } = setup();
    await expect(engine.process(signal('/api/admin/users'))).resolves.toBe(
      'stored'
    );
    const [row] = rows;
    expect(row).toMatchObject({
      userId: 'user-1',
      ruleId: 'UB-AUTHZ-001',
      severity: 'LOW',
      points: 5,
      mode: 'shadow',
      attributable: true,
      src: 'web-api',
      method: 'GET',
      route: '/api/admin/users',
      status: 403,
      ip: '203.0.113.7',
      ipHash: ring.hmacIdentifier(identityValue('ip', '203.0.113.7')).hash,
      didHash: ring.hmacIdentifier(identityValue('did', 'device-id-1234567890'))
        .hash,
      fpHash: null,
      kid: 'k1',
      os: 'Windows',
      browser: 'chrome',
      createdAt: new Date(START),
    });
    expect(row!.retainUntil.getTime()).toBe(START + 90 * 86_400_000);
    expect(row!.evidence).toEqual({
      verdict: 'none',
      score: 5,
      distinctRoutes: 1,
    });
    expect(JSON.stringify(row)).not.toContain('device-id-1234567890');
  });

  it('stores a signal that carries no address', async () => {
    const { engine, rows } = setup();
    await engine.process(
      signal('/api/admin/users', 0, { net: { ip: null, ipSource: null } })
    );
    expect(rows[0]).toMatchObject({ ip: null, ipHash: '' });
  });

  it('charges nobody for a signal that is not attributable', async () => {
    const { engine, rows, redis } = setup();
    await engine.process(
      signal('/api/admin/users', 0, { userId: null, attributable: false })
    );
    expect(rows[0]).toMatchObject({
      userId: null,
      attributable: false,
      points: 0,
      evidence: { verdict: 'none', score: 0 },
    });
    expect(redis.sets.size).toBe(0);
  });

  it('stores a redelivered signal once', async () => {
    const { engine, rows } = setup();
    const raw = signal('/api/admin/users');
    await engine.process(raw);
    await expect(engine.process(raw)).resolves.toBe('duplicate');
    expect(rows).toHaveLength(1);
  });

  it.each(['not json', '{"v":1}', 'null'])(
    'ignores an invalid entry (%s)',
    async (raw) => {
      const { engine, rows } = setup();
      await expect(engine.process(raw)).resolves.toBe('ignored');
      expect(rows).toHaveLength(0);
    }
  );

  it('keeps the signals of one account for a configured number of days', async () => {
    const { engine, rows } = setup({
      ...SHADOW,
      'user_ban.retention.signals_no_case_days': '30',
    });
    await engine.process(signal('/api/admin/users'));
    expect(rows[0]!.retainUntil.getTime()).toBe(START + 30 * 86_400_000);
  });

  it('fails, so the entry stays in the stream, when the key ring is unusable', async () => {
    const { engine, rows } = setup();
    process.env['UB_KEYRING'] = '';
    try {
      await expect(
        engine.process(signal('/api/admin/users'))
      ).rejects.toThrow();
      expect(rows).toHaveLength(0);
    } finally {
      process.env['UB_KEYRING'] = KEYRING;
    }
  });
});

describe('admin-route probing (UB-AUTHZ-001)', () => {
  const routes = Array.from({ length: 8 }, (_, i) => `/api/admin/r${i}`);

  it('would ban after eight different routes in ten minutes', async () => {
    const { engine, rows } = setup();
    for (const [i, route] of routes.entries()) {
      await engine.process(signal(route, i * 60));
    }
    expect(rows).toHaveLength(8);
    expect(rows.map((r) => r.severity)).toEqual([
      'LOW',
      'LOW',
      'HIGH',
      'HIGH',
      'HIGH',
      'HIGH',
      'HIGH',
      'CRITICAL',
    ]);
    expect(rows[7]!.evidence).toMatchObject({
      verdict: 'would_ban',
      distinctRoutes: 8,
    });
    expect(rows.map((r) => r.evidence.verdict)).toContain('watch');
  });

  it('counts the same route once, however often it is called', async () => {
    const { engine, rows } = setup();
    for (let i = 0; i < 20; i += 1) {
      await engine.process(signal('/api/admin/users', i));
    }
    expect(rows[19]!.evidence.distinctRoutes).toBe(1);
    expect(rows[19]!.evidence.verdict).toBe('none');
    expect(rows.reduce((sum, r) => sum + r.points, 0)).toBe(15);
  });

  it('forgets routes older than ten minutes', async () => {
    const { engine, rows } = setup();
    await engine.process(signal(routes[0]!, 0));
    await engine.process(signal(routes[1]!, 60));
    await engine.process(signal(routes[2]!, 700));
    expect(rows[2]!.evidence.distinctRoutes).toBe(1);
  });

  it('keeps the routes of different accounts apart', async () => {
    const { engine, rows } = setup();
    for (const [i, route] of routes.entries()) {
      await engine.process(signal(route, i, { userId: `user-${i}` }));
    }
    expect(new Set(rows.map((r) => r.severity))).toEqual(new Set(['LOW']));
  });

  it('uses the configured watch threshold', async () => {
    const { engine, rows } = setup({
      ...SHADOW,
      'user_ban.thresholds.watch': '5',
    });
    await engine.process(signal(routes[0]!));
    expect(rows[0]!.evidence.verdict).toBe('watch');
  });
});
