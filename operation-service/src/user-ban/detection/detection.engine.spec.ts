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

describe('rules that rise with the number of different values (order UB-6b)', () => {
  const digest = (n: number): string => String(n).padStart(64, '0');

  /** A signal about something sent: `value` tells the values apart. */
  function sent(
    ruleId: string,
    value: number | null,
    at = value ?? 0,
    over: Record<string, unknown> = {}
  ): string {
    return signal('/api/alerts', at, {
      src: 'proxy',
      ruleId,
      ctx: { method: 'POST', route: '/api/alerts', fetchSite: 'same-origin' },
      evidence: {
        field: 'body.name',
        matchClass: 'sqli.union',
        excerpt: `sample ${value}`,
        ...(value !== null && { valueSha256: digest(value) }),
      },
      ...over,
    });
  }

  async function severities(raws: string[]) {
    const { engine, rows } = setup();
    for (const raw of raws) await engine.process(raw);
    return rows.map((row) => row.severity);
  }

  it('keeps the field, the extract and the digest with the verdict', async () => {
    const { engine, rows } = setup();
    await engine.process(sent('UB-INJ-001', 1));
    expect(rows[0]).toMatchObject({
      ruleId: 'UB-INJ-001',
      severity: 'HIGH',
      points: 40,
      src: 'proxy',
      status: null,
    });
    expect(rows[0]!.evidence).toEqual({
      field: 'body.name',
      matchClass: 'sqli.union',
      excerpt: 'sample 1',
      valueSha256: digest(1),
      verdict: 'none',
      score: 40,
      distinctValues: 1,
    });
  });

  it('raises UB-INJ-001 to CRITICAL on the third different value', async () => {
    const { engine, rows } = setup();
    for (const n of [1, 2, 3]) await engine.process(sent('UB-INJ-001', n));
    expect(rows.map((r) => r.severity)).toEqual(['HIGH', 'HIGH', 'CRITICAL']);
    expect(rows[2]!.evidence).toMatchObject({
      verdict: 'would_ban',
      distinctValues: 3,
    });
  });

  it('raises UB-UPL-001 to CRITICAL on the third different file', async () => {
    await expect(
      severities([1, 2, 3].map((n) => sent('UB-UPL-001', n)))
    ).resolves.toEqual(['HIGH', 'HIGH', 'CRITICAL']);
  });

  it('raises UB-INJ-003 to HIGH on the fifth different value', async () => {
    await expect(
      severities([1, 2, 3, 4, 5].map((n) => sent('UB-INJ-003', n)))
    ).resolves.toEqual(['MEDIUM', 'MEDIUM', 'MEDIUM', 'MEDIUM', 'HIGH']);
  });

  it('counts one value once, however often it is sent', async () => {
    await expect(
      severities([1, 2, 3, 4].map((at) => sent('UB-INJ-001', 7, at)))
    ).resolves.toEqual(['HIGH', 'HIGH', 'HIGH', 'HIGH']);
  });

  it('forgets values older than ten minutes', async () => {
    await expect(
      severities([
        sent('UB-INJ-001', 1, 0),
        sent('UB-INJ-001', 2, 60),
        sent('UB-INJ-001', 3, 700),
      ])
    ).resolves.toEqual(['HIGH', 'HIGH', 'HIGH']);
  });

  it('counts each rule and each account apart', async () => {
    await expect(
      severities([
        sent('UB-INJ-001', 1),
        sent('UB-UPL-001', 2),
        sent('UB-INJ-001', 3, 3, { userId: 'user-2' }),
        sent('UB-INJ-001', 4),
      ])
    ).resolves.toEqual(['HIGH', 'HIGH', 'HIGH', 'HIGH']);
  });

  it('never raises a rule that has no such step', async () => {
    await expect(
      severities([1, 2, 3, 4, 5, 6].map((n) => sent('UB-INJ-004', n)))
    ).resolves.toEqual(Array(6).fill('HIGH'));
  });

  it('charges nobody and counts nothing for a signal that is not attributable', async () => {
    const { engine, rows, redis } = setup();
    for (const n of [1, 2, 3]) {
      await engine.process(
        sent('UB-INJ-001', n, n, { userId: null, attributable: false })
      );
    }
    expect(rows.map((r) => r.severity)).toEqual(['HIGH', 'HIGH', 'HIGH']);
    expect(redis.sets.size).toBe(0);
  });
});
