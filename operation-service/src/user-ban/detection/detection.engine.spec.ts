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

import { countingKeysOf } from './detection-keys';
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

describe('one address sent in several fields (order UB-7c2)', () => {
  const digest = (n: number): string => String(n).padStart(64, '0');

  /** An internal address in `field`; `value` tells the values apart. */
  function aimed(
    field: string,
    value = 1,
    at = 0,
    over: Record<string, unknown> = {}
  ): string {
    return signal('/api/affiliate/profile', at, {
      src: 'proxy',
      ruleId: 'UB-INJ-006',
      ctx: { method: 'PATCH', route: '/api/affiliate/profile' },
      evidence: {
        field,
        matchClass: 'ssrf.internal',
        excerpt: `sample ${value}`,
        valueSha256: digest(value),
      },
      ...over,
    });
  }

  async function severities(raws: string[]) {
    const { engine, rows } = setup();
    for (const raw of raws) await engine.process(raw);
    return rows.map((row) => row.severity);
  }

  it('is CRITICAL, which would ban, in the second field', async () => {
    const { engine, rows } = setup();
    await engine.process(aimed('body.youtubeUrl', 1, 0));
    await engine.process(aimed('body.tiktokUrl', 1, 1));

    expect(rows.map((row) => row.severity)).toEqual(['HIGH', 'CRITICAL']);
    expect(rows[0]!.evidence).toMatchObject({ distinctFields: 1 });
    expect(rows[1]!.evidence).toMatchObject({
      verdict: 'would_ban',
      distinctFields: 2,
    });
  });

  it.each<[string, string[]]>([
    ['one field twice', [aimed('body.url', 1, 0), aimed('body.url', 1, 1)]],
    [
      'two places of one list',
      [aimed('body.urls[0]', 1, 0), aimed('body.urls[1]', 1, 1)],
    ],
    [
      'two values in two fields',
      [aimed('body.aUrl', 1, 0), aimed('body.bUrl', 2, 1)],
    ],
    [
      'a second field more than ten minutes later',
      [aimed('body.aUrl', 1, 0), aimed('body.bUrl', 1, 601)],
    ],
    [
      'the fields of two accounts',
      [
        aimed('body.aUrl', 1, 0),
        aimed('body.bUrl', 1, 1, { userId: 'user-2' }),
      ],
    ],
  ])('stays HIGH for %s', async (_name, raws) => {
    await expect(severities(raws)).resolves.toEqual(['HIGH', 'HIGH']);
  });

  it('counts the query and the body as different fields', async () => {
    await expect(
      severities([aimed('query.url', 1, 0), aimed('body.url', 1, 1)])
    ).resolves.toEqual(['HIGH', 'CRITICAL']);
  });

  it('counts nothing for a signal charged to nobody', async () => {
    const { engine, rows, redis } = setup();
    const nobody = { userId: null, attributable: false };
    await engine.process(aimed('body.aUrl', 1, 0, nobody));
    await engine.process(aimed('body.bUrl', 1, 1, nobody));

    expect(rows.map((row) => row.severity)).toEqual(['HIGH', 'HIGH']);
    expect(redis.sets.size).toBe(0);
  });
});

describe('rules that wait for a number of tries (order UB-6c1)', () => {
  /** One refused secret or code, `at` seconds after the start. No value of it is carried. */
  function tried(
    ruleId: 'UB-AUTH-001' | 'UB-CODE-001',
    at = 0,
    over: Record<string, unknown> = {}
  ): string {
    return signal('/api/user/password', at, {
      ruleId,
      ctx: {
        method: 'POST',
        route: '/api/user/password',
        status: 401,
        fetchSite: 'same-origin',
      },
      ...over,
    });
  }

  /** `count` tries, one a second from `from`; what each became. */
  async function attempt(
    engine: DetectionEngine,
    ruleId: 'UB-AUTH-001' | 'UB-CODE-001',
    count: number,
    from = 0,
    over: Record<string, unknown> = {}
  ): Promise<string[]> {
    const results: string[] = [];
    for (let i = 0; i < count; i += 1) {
      results.push(await engine.process(tried(ruleId, from + i, over)));
    }
    return results;
  }

  it.each([
    ['UB-AUTH-001', 7],
    ['UB-CODE-001', 24],
  ] as const)(
    'stores nothing of %s one try below the threshold',
    async (ruleId, count) => {
      const { engine, rows } = setup();
      const results = await attempt(engine, ruleId, count);
      expect(new Set(results)).toEqual(new Set(['counted']));
      expect(rows).toHaveLength(0);
    }
  );

  it('keeps nothing and counts nothing while the mode is off', async () => {
    const { engine, rows, redis } = setup({});
    await attempt(engine, 'UB-AUTH-001', 10);
    expect(rows).toHaveLength(0);
    expect(redis.sets.size).toBe(0);
  });

  it('records the eighth refused secret within ten minutes, as HIGH', async () => {
    const { engine, rows } = setup();
    const results = await attempt(engine, 'UB-AUTH-001', 8);
    expect(results[7]).toBe('stored');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: 'user-1',
      ruleId: 'UB-AUTH-001',
      severity: 'HIGH',
      points: 40,
      mode: 'shadow',
      route: '/api/user/password',
      status: 401,
    });
    expect(rows[0]!.evidence).toEqual({
      verdict: 'none',
      score: 40,
      attempts: 8,
    });
  });

  it('records an account once in ten minutes, however long it keeps trying', async () => {
    const { engine, rows } = setup();
    const results = await attempt(engine, 'UB-AUTH-001', 40);
    expect(rows).toHaveLength(1);
    expect(results.slice(8)).toEqual(Array(32).fill('counted'));
  });

  it('records it again when it is still trying ten minutes later, and raises the score', async () => {
    const { engine, rows } = setup();
    await attempt(engine, 'UB-AUTH-001', 8);
    await attempt(engine, 'UB-AUTH-001', 8, 700);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.evidence).toMatchObject({ verdict: 'watch', attempts: 8 });
  });

  it('does not count tries older than ten minutes', async () => {
    const { engine, rows } = setup();
    await attempt(engine, 'UB-AUTH-001', 7);
    await attempt(engine, 'UB-AUTH-001', 1, 700);
    expect(rows).toHaveLength(0);
  });

  it('records 25 codes as MEDIUM and 60 as HIGH, which reaches the watch score', async () => {
    const { engine, rows } = setup();
    await attempt(engine, 'UB-CODE-001', 59);
    expect(rows.map((r) => [r.severity, r.points])).toEqual([['MEDIUM', 15]]);
    expect(rows[0]!.evidence).toMatchObject({ verdict: 'none', attempts: 25 });

    await attempt(engine, 'UB-CODE-001', 30, 59);
    expect(rows.map((r) => [r.severity, r.points])).toEqual([
      ['MEDIUM', 15],
      ['HIGH', 40],
    ]);
    expect(rows[1]!.evidence).toMatchObject({ verdict: 'watch', attempts: 60 });
  });

  it('never reaches "would ban" by itself, however long it goes on', async () => {
    const { engine, rows } = setup();
    for (let window = 0; window < 12; window += 1) {
      await attempt(engine, 'UB-AUTH-001', 8, window * 700);
    }
    expect(rows.reduce((sum, r) => sum + r.points, 0)).toBe(120);
    expect(rows.map((r) => r.evidence.verdict)).not.toContain('would_ban');
  });

  it('counts each rule and each account apart', async () => {
    const { engine, rows } = setup();
    await attempt(engine, 'UB-AUTH-001', 5);
    await attempt(engine, 'UB-CODE-001', 5, 5);
    await attempt(engine, 'UB-AUTH-001', 5, 10, { userId: 'user-2' });
    expect(rows).toHaveLength(0);
  });

  it('counts a redelivered try once', async () => {
    const { engine, rows } = setup();
    await attempt(engine, 'UB-AUTH-001', 6);
    const raw = tried('UB-AUTH-001', 6);
    await engine.process(raw);
    await expect(engine.process(raw)).resolves.toBe('counted');
    expect(rows).toHaveLength(0);

    const eighth = tried('UB-AUTH-001', 7);
    await expect(engine.process(eighth)).resolves.toBe('stored');
    await expect(engine.process(eighth)).resolves.toBe('duplicate');
    expect(rows).toHaveLength(1);
  });

  it('stores nothing for tries that are charged to nobody', async () => {
    const { engine, rows, redis } = setup();
    await attempt(engine, 'UB-AUTH-001', 20, 0, {
      userId: null,
      attributable: false,
    });
    expect(rows).toHaveLength(0);
    expect(redis.sets.size).toBe(0);
  });

  it('can be switched off by its family or by the rule', async () => {
    for (const config of [
      { ...SHADOW, 'user_ban.mode.family.AUTH': 'off' },
      { ...SHADOW, 'user_ban.rule.UB-AUTH-001.enabled': 'false' },
    ]) {
      const { engine, rows } = setup(config);
      await attempt(engine, 'UB-AUTH-001', 10);
      expect(rows).toHaveLength(0);
    }
  });
});

describe('refused objects (order UB-6c2)', () => {
  /** The digest an emitter sends for the object with this number. */
  const digest = (n: number): string => n.toString(16).padStart(64, '0');

  /** One refused request for object `n` of a kind, `at` seconds after the start. */
  function refused(
    n: number,
    at = 0,
    kind = 'alert',
    over: Record<string, unknown> = {}
  ): string {
    return signal('/api/alerts/[id]', at, {
      ruleId: 'UB-AUTHZ-002',
      evidence: { field: kind, valueSha256: digest(n) },
      ...over,
    });
  }

  /** Different objects `first`..`first + count - 1`, one a second from `from`. */
  async function ask(
    engine: DetectionEngine,
    count: number,
    {
      first = 0,
      from = 0,
      kind = 'alert',
      over = {},
    }: {
      first?: number;
      from?: number;
      kind?: string;
      over?: Record<string, unknown>;
    } = {}
  ): Promise<string[]> {
    const results: string[] = [];
    for (let i = 0; i < count; i += 1) {
      results.push(
        await engine.process(refused(first + i, from + i, kind, over))
      );
    }
    return results;
  }

  it('stores nothing for fourteen different objects', async () => {
    const { engine, rows } = setup();
    const results = await ask(engine, 14);
    expect(new Set(results)).toEqual(new Set(['counted']));
    expect(rows).toHaveLength(0);
  });

  it('records the fifteenth different object within five minutes, as HIGH', async () => {
    const { engine, rows } = setup();
    const results = await ask(engine, 15);
    expect(results[14]).toBe('stored');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: 'user-1',
      ruleId: 'UB-AUTHZ-002',
      severity: 'HIGH',
      points: 40,
      mode: 'shadow',
      route: '/api/alerts/[id]',
    });
    expect(rows[0]!.evidence).toEqual({
      field: 'alert',
      valueSha256: digest(14),
      verdict: 'none',
      score: 40,
      attempts: 15,
    });
  });

  it('counts one object once, however often it is asked for', async () => {
    const { engine, rows } = setup();
    for (let i = 0; i < 15; i += 1) await engine.process(refused(1, i));
    expect(rows).toHaveLength(0);
  });

  it('reaches CRITICAL, which would ban, at the fortieth', async () => {
    const { engine, rows } = setup();
    await ask(engine, 39);
    expect(rows.map((row) => row.severity)).toEqual(['HIGH']);
    await ask(engine, 1, { first: 39, from: 39 });
    expect(rows.map((row) => row.severity)).toEqual(['HIGH', 'CRITICAL']);
    expect(rows[1]!.evidence).toMatchObject({
      verdict: 'would_ban',
      attempts: 40,
    });
  });

  it('records a step once in five minutes, however long it goes on', async () => {
    const { engine, rows } = setup();
    await ask(engine, 200);
    expect(rows.map((row) => row.severity)).toEqual(['HIGH', 'CRITICAL']);
  });

  it('does not count objects asked for more than five minutes ago', async () => {
    const { engine, rows } = setup();
    await ask(engine, 14);
    await ask(engine, 1, { first: 14, from: 320 });
    expect(rows).toHaveLength(0);
  });

  it('records it again when it is still going on five minutes later', async () => {
    const { engine, rows } = setup();
    await ask(engine, 15);
    await ask(engine, 15, { first: 100, from: 400 });
    expect(rows.map((row) => row.severity)).toEqual(['HIGH', 'HIGH']);
  });

  it('counts each kind of object apart, and records each', async () => {
    const { engine, rows } = setup();
    await ask(engine, 10, { kind: 'alert' });
    await ask(engine, 10, { kind: 'drawing', from: 20 });
    expect(rows).toHaveLength(0);
    await ask(engine, 5, { first: 10, from: 40, kind: 'alert' });
    await ask(engine, 5, { first: 10, from: 50, kind: 'drawing' });
    expect(
      rows.map((row) => (row.evidence as { field?: string }).field)
    ).toEqual(['alert', 'drawing']);
  });

  it('counts each account apart', async () => {
    const { engine, rows } = setup();
    await ask(engine, 10);
    await ask(engine, 10, { first: 50, over: { userId: 'user-2' } });
    expect(rows).toHaveLength(0);
  });

  it('stores nothing for requests that are charged to nobody', async () => {
    const { engine, rows, redis } = setup();
    await ask(engine, 40, { over: { userId: null, attributable: false } });
    expect(rows).toHaveLength(0);
    expect(redis.sets.size).toBe(0);
  });

  it('counts nothing for a signal that names no object', async () => {
    const { engine, rows, redis } = setup();
    await ask(engine, 20, { over: { evidence: undefined } });
    expect(rows).toHaveLength(0);
    expect(redis.sets.size).toBe(0);
  });

  it('keeps nothing and counts nothing while the mode is off', async () => {
    const { engine, rows, redis } = setup({});
    await ask(engine, 50);
    expect(rows).toHaveLength(0);
    expect(redis.sets.size).toBe(0);
  });

  it('can be switched off by its family or by the rule', async () => {
    for (const config of [
      { ...SHADOW, 'user_ban.mode.family.AUTHZ': 'off' },
      { ...SHADOW, 'user_ban.rule.UB-AUTHZ-002.enabled': 'false' },
    ]) {
      const { engine, rows } = setup(config);
      await ask(engine, 40);
      expect(rows).toHaveLength(0);
    }
  });
});

describe('a field only the server sets (order UB-6c3)', () => {
  /** One writing request that carried such a field, `at` seconds after the start. */
  function sent(at = 0, over: Record<string, unknown> = {}): string {
    return signal('/api/user/profile', at, {
      src: 'proxy',
      ruleId: 'UB-AUTHZ-003',
      ctx: {
        method: 'PATCH',
        route: '/api/user/profile',
        fetchSite: 'same-origin',
      },
      evidence: { field: 'body.role' },
      ...over,
    });
  }

  async function send(
    engine: DetectionEngine,
    count: number,
    from = 0,
    over: Record<string, unknown> = {}
  ): Promise<void> {
    for (let i = 0; i < count; i += 1) {
      await engine.process(sent(from + i, over));
    }
  }

  it('records one and two as MEDIUM, below the watch score', async () => {
    const { engine, rows } = setup();
    await send(engine, 2);
    expect(rows.map((r) => [r.severity, r.points])).toEqual([
      ['MEDIUM', 15],
      ['MEDIUM', 15],
    ]);
    expect(rows.map((r) => r.evidence)).toEqual([
      { field: 'body.role', verdict: 'none', score: 15 },
      { field: 'body.role', verdict: 'none', score: 30 },
    ]);
  });

  it('records the third within ten minutes as HIGH, which reaches the watch score', async () => {
    const { engine, rows } = setup();
    await send(engine, 3);
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({
      ruleId: 'UB-AUTHZ-003',
      severity: 'HIGH',
      points: 40,
    });
    expect(rows[2]!.evidence).toMatchObject({ verdict: 'watch', attempts: 3 });
  });

  it('does not count ones older than ten minutes', async () => {
    const { engine, rows } = setup();
    await send(engine, 2);
    await send(engine, 1, 700);
    expect(rows.map((r) => r.severity)).toEqual(['MEDIUM', 'MEDIUM', 'MEDIUM']);
  });

  it('counts each account apart, and nothing charged to nobody', async () => {
    const { engine, rows } = setup();
    await send(engine, 2);
    await send(engine, 2, 10, { userId: 'user-2' });
    await send(engine, 5, 20, { userId: null, attributable: false });
    expect(rows.map((r) => r.severity)).not.toContain('HIGH');
  });

  it('never reaches "would ban" by itself, however many there are', async () => {
    const { engine, rows } = setup();
    await send(engine, 30);
    expect(rows.map((r) => r.evidence.verdict)).not.toContain('would_ban');
  });

  it('keeps nothing and counts nothing while the mode is off', async () => {
    const { engine, rows, redis } = setup({});
    await send(engine, 5);
    expect(rows).toHaveLength(0);
    expect(redis.sets.size).toBe(0);
  });
});

describe('uploads in a flood (order UB-6c3)', () => {
  const ROUTE = '/api/payments/transfer/orders/[param]/slip';

  /** One upload by a signed-in account, `at` seconds after the start. */
  function upload(at = 0, over: Record<string, unknown> = {}): string {
    return signal(ROUTE, at, {
      ruleId: 'UB-UPL-002',
      ctx: { method: 'POST', route: ROUTE, fetchSite: 'same-origin' },
      ...over,
    });
  }

  async function send(
    engine: DetectionEngine,
    count: number,
    from = 0,
    over: Record<string, unknown> = {}
  ): Promise<string[]> {
    const results: string[] = [];
    for (let i = 0; i < count; i += 1) {
      results.push(await engine.process(upload(from + i, over)));
    }
    return results;
  }

  it('stores nothing of nineteen uploads within ten minutes', async () => {
    const { engine, rows } = setup();
    const results = await send(engine, 19);
    expect(new Set(results)).toEqual(new Set(['counted']));
    expect(rows).toHaveLength(0);
  });

  it('records the twentieth, as MEDIUM, once in ten minutes', async () => {
    const { engine, rows } = setup();
    const results = await send(engine, 45);
    expect(results[19]).toBe('stored');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: 'user-1',
      ruleId: 'UB-UPL-002',
      severity: 'MEDIUM',
      points: 15,
      route: ROUTE,
    });
    expect(rows[0]!.evidence).toEqual({
      verdict: 'none',
      score: 15,
      attempts: 20,
    });
  });

  it('does not count uploads older than ten minutes', async () => {
    const { engine, rows } = setup();
    await send(engine, 19);
    await send(engine, 1, 700);
    expect(rows).toHaveLength(0);
  });

  it('keeps nothing and counts nothing while the mode is off', async () => {
    const { engine, rows, redis } = setup({});
    await send(engine, 25);
    expect(rows).toHaveLength(0);
    expect(redis.sets.size).toBe(0);
  });
});

describe('signals from the services (order UB-6d1)', () => {
  /** What a service publishes: a bearer call with no address a service can trust. */
  function fromService(
    ruleId: 'UB-API-001' | 'UB-API-004' | 'UB-AUTH-002',
    at: number,
    over: Record<string, unknown> = {}
  ): string {
    return signal('/alerts', at, {
      src: 'operation-service',
      ruleId,
      authKind: 'bearer',
      ctx: { method: 'GET', route: '/alerts', status: 429 },
      net: { ip: null, ipSource: null },
      device: {},
      ...over,
    });
  }

  /** `count` refusals, `every` seconds apart from `from`. */
  async function refused(
    engine: DetectionEngine,
    count: number,
    every = 1,
    from = 0,
    over: Record<string, unknown> = {}
  ): Promise<string[]> {
    const results: string[] = [];
    for (let i = 0; i < count; i += 1) {
      results.push(
        await engine.process(fromService('UB-API-001', from + i * every, over))
      );
    }
    return results;
  }

  it('stores nothing of 59 refusals for rate', async () => {
    const { engine, rows } = setup();
    const results = await refused(engine, 59);
    expect(new Set(results)).toEqual(new Set(['counted']));
    expect(rows).toHaveLength(0);
  });

  it('records the 60th within five minutes, once, as MEDIUM', async () => {
    const { engine, rows } = setup();
    const results = await refused(engine, 90);
    expect(results[59]).toBe('stored');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: 'user-1',
      ruleId: 'UB-API-001',
      severity: 'MEDIUM',
      points: 15,
      ipHash: '',
    });
    expect(rows[0]!.evidence).toMatchObject({ attempts: 60 });
  });

  it('does not add up refusals further apart than five minutes', async () => {
    const { engine, rows } = setup();
    await refused(engine, 120, 6);
    expect(rows).toHaveLength(0);
  });

  it('counts the refusals of both services together', async () => {
    const { engine, rows } = setup();
    await refused(engine, 30);
    await refused(engine, 30, 1, 30, { src: 'money-service' });
    expect(rows).toHaveLength(1);
  });

  it.each([
    ['UB-AUTH-002', 'replay.payout-approval'],
    ['UB-API-004', 'realtime.client-event'],
  ] as const)(
    'keeps a single %s, with the class the Watchlist lists',
    async (ruleId, matchClass) => {
      const { engine, rows } = setup();
      await expect(
        engine.process(fromService(ruleId, 0, { evidence: { matchClass } }))
      ).resolves.toBe('stored');
      expect(rows[0]).toMatchObject({
        userId: 'user-1',
        severity: 'HIGH',
        points: 40,
      });
      expect(rows[0]!.evidence).toMatchObject({ matchClass });
    }
  );
});

describe('requests whose body does not parse (order UB-7c3a)', () => {
  /** What the web proxy publishes: the method and the route, and no evidence. */
  function unparsed(at: number): string {
    return signal('/api/alerts', at, {
      src: 'proxy',
      ruleId: 'UB-API-002',
      ctx: {
        method: 'POST',
        route: '/api/alerts',
        fetchSite: 'same-origin',
      },
    });
  }

  /** `count` of them, `every` seconds apart. */
  async function sent(
    engine: DetectionEngine,
    count: number,
    every = 1
  ): Promise<string[]> {
    const results: string[] = [];
    for (let i = 0; i < count; i += 1) {
      results.push(await engine.process(unparsed(i * every)));
    }
    return results;
  }

  it('stores nothing of 19', async () => {
    const { engine, rows } = setup();
    const results = await sent(engine, 19);
    expect(new Set(results)).toEqual(new Set(['counted']));
    expect(rows).toHaveLength(0);
  });

  it('records the 20th within ten minutes, once, as MEDIUM', async () => {
    const { engine, rows } = setup();
    const results = await sent(engine, 30);
    expect(results[19]).toBe('stored');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: 'user-1',
      ruleId: 'UB-API-002',
      severity: 'MEDIUM',
      points: 15,
    });
    expect(rows[0]!.evidence).toMatchObject({ attempts: 20 });
  });

  it('does not add up requests further apart than ten minutes', async () => {
    const { engine, rows } = setup();
    await sent(engine, 40, 35);
    expect(rows).toHaveLength(0);
  });
});

describe('addresses that do not exist (order UB-7c1)', () => {
  /** The keyed value an emitter sends for the address with this number. */
  const digest = (n: number): string => n.toString(16).padStart(64, '0');

  function unknown(
    n: number,
    at = 0,
    over: Record<string, unknown> = {}
  ): string {
    return signal('/api/[...unknown]', at, {
      ruleId: 'UB-REC-001',
      ctx: {
        method: 'GET',
        route: '/api/[...unknown]',
        status: 404,
        fetchSite: 'same-origin',
      },
      evidence: { field: 'path', valueSha256: digest(n) },
      ...over,
    });
  }

  /** Different addresses `first`..`first + count - 1`, one a second from `from`. */
  async function visit(
    engine: DetectionEngine,
    count: number,
    first = 0,
    from = 0,
    over: Record<string, unknown> = {}
  ): Promise<string[]> {
    const results: string[] = [];
    for (let i = 0; i < count; i += 1) {
      results.push(await engine.process(unknown(first + i, from + i, over)));
    }
    return results;
  }

  it('stores nothing and adds no points for eleven different addresses', async () => {
    const { engine, rows, redis } = setup();
    const results = await visit(engine, 11);
    expect(new Set(results)).toEqual(new Set(['counted']));
    expect(rows).toHaveLength(0);
    expect(redis.sets.has('ub:score:user-1')).toBe(false);
  });

  it('records the twelfth within five minutes, as MEDIUM', async () => {
    const { engine, rows } = setup();
    const results = await visit(engine, 12);
    expect(results[11]).toBe('stored');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: 'user-1',
      ruleId: 'UB-REC-001',
      severity: 'MEDIUM',
      points: 15,
      route: '/api/[...unknown]',
    });
    expect(rows[0]!.evidence).toMatchObject({
      field: 'path',
      attempts: 12,
      score: 15,
      verdict: 'none',
    });
  });

  it('records the thirtieth as HIGH, and no step twice', async () => {
    const { engine, rows } = setup();
    await visit(engine, 29);
    expect(rows.map((row) => row.severity)).toEqual(['MEDIUM']);
    await visit(engine, 1, 29, 29);
    expect(rows.map((row) => row.severity)).toEqual(['MEDIUM', 'HIGH']);
    expect(rows[1]!.points).toBe(40);
    await visit(engine, 60, 100, 30);
    expect(rows).toHaveLength(2);
  });

  it('counts one address once, however often it is asked for', async () => {
    const { engine, rows } = setup();
    await visit(engine, 11);
    for (let i = 0; i < 40; i += 1) {
      await engine.process(unknown(0, 20 + i));
    }
    expect(rows).toHaveLength(0);
  });

  it('does not count addresses asked for more than five minutes ago', async () => {
    const { engine, rows } = setup();
    await visit(engine, 11);
    await visit(engine, 1, 11, 320);
    expect(rows).toHaveLength(0);
  });

  it('counts them apart from the objects an account was refused', async () => {
    const { engine, rows } = setup();
    await visit(engine, 8);
    for (let i = 0; i < 8; i += 1) {
      await engine.process(
        signal('/api/alerts/[id]', 20 + i, {
          ruleId: 'UB-AUTHZ-002',
          evidence: { field: 'alert', valueSha256: digest(100 + i) },
        })
      );
    }
    expect(rows).toHaveLength(0);
  });

  it('stores nothing for requests that are charged to nobody', async () => {
    const { engine, rows, redis } = setup();
    await visit(engine, 40, 0, 0, { userId: null, attributable: false });
    expect(rows).toHaveLength(0);
    expect(redis.sets.size).toBe(0);
  });

  it('can be switched off by its family or by the rule', async () => {
    for (const config of [
      { ...SHADOW, 'user_ban.mode.family.REC': 'off' },
      { ...SHADOW, 'user_ban.rule.UB-REC-001.enabled': 'false' },
    ]) {
      const { engine, rows } = setup(config);
      await visit(engine, 40);
      expect(rows).toHaveLength(0);
    }
  });

  it('keeps a single write to a decoy address as CRITICAL, which would ban', async () => {
    const { engine, rows } = setup();
    await expect(
      engine.process(
        signal('/api/some-decoy', 0, {
          ruleId: 'UB-HP-001',
          ctx: {
            method: 'POST',
            route: '/api/some-decoy',
            status: 404,
            fetchSite: 'same-origin',
          },
        })
      )
    ).resolves.toBe('stored');
    expect(rows[0]).toMatchObject({
      userId: 'user-1',
      ruleId: 'UB-HP-001',
      severity: 'CRITICAL',
      points: 100,
      mode: 'shadow',
    });
    expect(rows[0]!.evidence).toMatchObject({ verdict: 'would_ban' });
  });
});

describe('what a false positive forgets (order UB-7d1)', () => {
  const digest = (n: number): string => n.toString(16).padStart(64, '0');

  it('names every key the account was counted under', async () => {
    const { engine, rows, redis } = setup();
    let at = 0;
    const send = async (
      times: number,
      ruleId: string,
      evidence: (n: number) => Record<string, string> | undefined = () =>
        undefined
    ): Promise<void> => {
      for (let n = 0; n < times; n += 1) {
        at += 1;
        await engine.process(
          signal('/api/user/password', at, { ruleId, evidence: evidence(n) })
        );
      }
    };

    await send(1, 'UB-AUTHZ-001'); // routes
    await send(8, 'UB-AUTH-001'); // tries
    await send(15, 'UB-AUTHZ-002', (n) => ({
      field: 'alert',
      valueSha256: digest(n),
    })); // different objects
    await send(1, 'UB-AUTHZ-003'); // repeats
    await send(1, 'UB-INJ-001', () => ({
      field: 'body.name',
      valueSha256: digest(1),
    })); // different values
    await send(1, 'UB-INJ-006', () => ({
      field: 'body.name',
      valueSha256: digest(2),
    })); // fields of one value

    const counted = [...redis.sets.keys()].filter((key) =>
      key.includes('user-1')
    );
    expect(counted).toHaveLength(7);
    expect(countingKeysOf('user-1', rows).sort()).toEqual(counted.sort());
  });
});
