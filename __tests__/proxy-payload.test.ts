/**
 * @jest-environment node
 */
/**
 * UB-6b: what `proxy.ts` records of a hostile request from a signed-in account, and that the
 * request itself is answered and passed on exactly as without it.
 */

import { createHash } from 'node:crypto';

import { parseUbSignalEnvelope } from '@trading-alerts/types/user-ban';

const mockConfigRows = jest.fn();
const mockXadd = jest.fn();
const mockAccountRole = jest.fn();
let mockRedisDown = false;

jest.mock('server-only', () => ({}));
jest.mock('next-auth/jwt', () => ({ getToken: jest.fn() }));
jest.mock('@/lib/security/user-ban/config-rows', () => ({
  readConfigRows: (...a: unknown[]) => mockConfigRows(...a),
  readAccountRole: (...a: unknown[]) => mockAccountRole(...a),
}));
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => {
    if (mockRedisDown) {
      throw new Error('REDIS_URL environment variable is not set');
    }
    return {
      pipeline: () => {
        const results: unknown[] = [];
        const chain = {
          exists: () => {
            results.push(0);
            return chain;
          },
          incr: () => {
            results.push(1);
            return chain;
          },
          expire: () => {
            results.push(1);
            return chain;
          },
          exec: async () => results.map((value) => [null, value]),
        };
        return chain;
      },
      xadd: (...a: unknown[]) => mockXadd(...a),
    };
  },
}));

import { NextRequest, type NextFetchEvent } from 'next/server';
import { getToken } from 'next-auth/jwt';

import { forgetDetectionSettings } from '@/lib/security/user-ban/emitter';
import { proxy } from '@/proxy';

const ORIGIN = 'https://davintrade.app';
const ATTACK = "' UNION SELECT 1,2,3 --";
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141.0 Safari/537.36';

const mockGetToken = getToken as jest.Mock;

interface Init {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit;
}

function build(path: string, init: Init = {}): NextRequest {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = {
    host: 'davintrade.app',
    'user-agent': UA,
    'sec-fetch-site': 'same-origin',
    'x-vercel-forwarded-for': '203.0.113.7',
    ...(method !== 'GET' && { origin: ORIGIN }),
    ...init.headers,
  };
  return new NextRequest(`${ORIGIN}${path}`, {
    method,
    headers,
    ...(init.body !== undefined && { body: init.body }),
  });
}

function json(body: unknown, headers: Record<string, string> = {}): Init {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(text)),
      ...headers,
    },
    body: text,
  };
}

/** Runs the proxy and everything it left to do after the response. */
async function run(request: NextRequest) {
  const later: Array<Promise<unknown>> = [];
  const event = {
    waitUntil: (work: Promise<unknown>) => later.push(work),
  } as unknown as NextFetchEvent;
  const response = await proxy(request, event);
  await Promise.all(later);
  return response;
}

const published = (): Array<Record<string, any>> =>
  mockXadd.mock.calls.map((call) => JSON.parse(call[call.length - 1]));

const settings = (rows: Record<string, string>): void => {
  mockConfigRows.mockResolvedValue(
    Object.entries(rows).map(([key, value]) => ({ key, value }))
  );
};

/** The first request of an instance only asks for the settings. */
async function warm(): Promise<void> {
  await run(build('/api/alerts'));
  mockXadd.mockClear();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRedisDown = false;
  forgetDetectionSettings();
  settings({ 'user_ban.mode': 'shadow' });
  mockXadd.mockResolvedValue('1-0');
  mockAccountRole.mockResolvedValue('USER');
  mockGetToken.mockResolvedValue({ id: 'user-1', role: 'USER' });
});

describe('mode off', () => {
  beforeEach(() => settings({}));

  it('reads no body and publishes nothing, however often it is called', async () => {
    for (let i = 0; i < 3; i += 1) {
      const request = build('/api/alerts', json({ name: ATTACK }));
      const clone = jest.spyOn(request, 'clone');
      await run(request);
      expect(clone).not.toHaveBeenCalled();
      expect(request.bodyUsed).toBe(false);
    }
    expect(mockXadd).not.toHaveBeenCalled();
    expect(mockGetToken).not.toHaveBeenCalled();
  });

  it('is off for the INJ family alone', async () => {
    settings({
      'user_ban.mode': 'shadow',
      'user_ban.mode.family.INJ': 'off',
    });
    await warm();
    await run(build(`/api/alerts?q=${encodeURIComponent(ATTACK)}`));
    expect(mockXadd).not.toHaveBeenCalled();
  });
});

describe('the settings', () => {
  it('are never waited for', async () => {
    let release: (rows: unknown[]) => void = () => undefined;
    mockConfigRows.mockReturnValue(
      new Promise((resolve) => {
        release = resolve as (rows: unknown[]) => void;
      })
    );
    const later: Array<Promise<unknown>> = [];
    const response = await proxy(
      build(`/api/alerts?q=${encodeURIComponent(ATTACK)}`),
      { waitUntil: (w: Promise<unknown>) => later.push(w) } as never
    );
    expect(response.status).toBe(200);
    expect(mockXadd).not.toHaveBeenCalled();
    release([{ key: 'user_ban.mode', value: 'shadow' }]);
    await Promise.all(later);
  });

  it('are read again when they are old', async () => {
    await warm();
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    await run(build(`/api/alerts?q=${encodeURIComponent(ATTACK)}`));
    expect(mockXadd).not.toHaveBeenCalled();
    // That request asked for them again, so the next one is inspected.
    await run(build(`/api/alerts?q=${encodeURIComponent(ATTACK)}`));
    expect(mockXadd).toHaveBeenCalled();
    clock.mockRestore();
  });
});

describe('a hostile request from a signed-in account', () => {
  beforeEach(warm);

  it('publishes a JSON field with its rule, field and extract', async () => {
    await run(build('/api/alerts', json({ alert: { name: ATTACK } })));

    expect(mockXadd).toHaveBeenCalledTimes(1);
    const [envelope] = published();
    expect(parseUbSignalEnvelope(envelope).success).toBe(true);
    expect(envelope).toMatchObject({
      src: 'proxy',
      ruleId: 'UB-INJ-001',
      userId: 'user-1',
      attributable: true,
      authKind: 'cookie',
      ctx: { method: 'POST', route: '/api/alerts' },
      net: { ip: '203.0.113.7' },
      device: { os: 'windows', browser: 'chrome' },
      evidence: {
        field: 'body.alert.name',
        matchClass: 'sqli.union',
        excerpt: ATTACK,
        valueSha256: createHash('sha256').update(ATTACK).digest('hex'),
      },
    });
  });

  it('publishes a query parameter', async () => {
    await run(build(`/api/alerts?q=${encodeURIComponent(ATTACK)}`));
    expect(published()).toMatchObject([
      { evidence: { field: 'query.q', excerpt: ATTACK } },
    ]);
  });

  it('publishes a path that carries a traversal', async () => {
    await run(build('/api/files/..%2f..%2f..%2fetc%2fpasswd'));
    expect(published()).toMatchObject([
      {
        ruleId: 'UB-INJ-005',
        ctx: { route: '/api/files/[param]' },
        evidence: { field: 'path' },
      },
    ]);
  });

  it('names no id in the route', async () => {
    await run(
      build(
        '/api/alerts/cm5abc123def456ghi789jkl0/notes/42',
        json({ note: ATTACK })
      )
    );
    expect(published()[0]!.ctx.route).toBe('/api/alerts/[param]/notes/[param]');
  });

  it('publishes one signal per rule, however many fields match', async () => {
    await run(
      build(
        '/api/alerts',
        json({ a: ATTACK, b: ATTACK, c: '<script>alert(1)</script>' })
      )
    );
    expect(published().map((e) => e.ruleId)).toEqual([
      'UB-INJ-001',
      'UB-INJ-003',
    ]);
  });

  it('keeps control and direction characters out of the extract', async () => {
    await run(
      build('/api/alerts', json({ n: `<script>\u0000\u202e\nalert(1)` }))
    );
    expect(published()[0]!.evidence.excerpt).toBe('<script> alert(1)');
  });

  it('cuts a long extract to 200 characters', async () => {
    await run(
      build(
        '/api/alerts',
        json({ n: `${'x '.repeat(900)}<script>alert(1)</script>` })
      )
    );
    expect(published()[0]!.evidence.excerpt.length).toBeLessThanOrEqual(200);
  });

  it('answers and passes on the request exactly as without an attack', async () => {
    const send = async (name: string) => {
      const request = build('/api/alerts', json({ name }));
      const response = await run(request);
      return {
        status: response.status,
        headers: [...response.headers.entries()].filter(
          ([key]) => !/content-length/.test(key)
        ),
        body: await request.text(),
      };
    };
    const hostile = await send(ATTACK);
    const plain = await send('My gold alert');

    expect(hostile.status).toBe(plain.status);
    expect(hostile.headers.map(([k]) => k)).toEqual(
      plain.headers.map(([k]) => k)
    );
    expect(hostile.body).toBe(JSON.stringify({ name: ATTACK }));
  });
});

describe('what is never inspected', () => {
  beforeEach(warm);

  const nothing = async (request: NextRequest): Promise<void> => {
    await run(request);
    expect(mockXadd).not.toHaveBeenCalled();
  };

  it('a visitor with no account', async () => {
    mockGetToken.mockResolvedValue(null);
    await nothing(build('/api/alerts', json({ name: ATTACK })));
  });

  it('an administrator, viewing as a user or not', async () => {
    mockGetToken.mockResolvedValue({ id: 'admin-1', role: 'ADMIN' });
    await nothing(
      build(
        '/api/alerts',
        json({ name: ATTACK }, { cookie: 'user-view-as=uview1:a:b:1:mac' })
      )
    );
  });

  it.each([
    '/api/webhooks/stripe',
    '/api/webhooks/riseworks',
    '/api/cron/world-gold',
  ])('%s', async (path) => {
    await nothing(build(path, json({ name: ATTACK })));
  });

  it('a prefetch', async () => {
    await nothing(
      build(`/api/alerts?q=${encodeURIComponent(ATTACK)}`, {
        headers: { 'sec-purpose': 'prefetch' },
      })
    );
  });

  it('a page request', async () => {
    await nothing(build(`/dashboard?q=${encodeURIComponent(ATTACK)}`));
  });

  it('a request the origin check refused', async () => {
    const response = await run(
      build(
        '/api/alerts',
        json({ name: ATTACK }, { origin: 'https://evil.example' })
      )
    );
    expect(response.status).toBe(403);
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it.each([
    'password',
    'newPassword',
    'token',
    'refreshToken',
    'secret',
    'otp',
    'code',
    'backupCodes',
    'cardNumber',
    'iban',
    'bankAccountNumber',
    'accountHolderName',
    'swiftCode',
    'payoutAccount',
    'paymentDetails',
    'walletAddress',
    'taxId',
    'idNumber',
    'fullLegalName',
    'residentialAddress',
    'authorization',
  ])('the field %s, nor anything inside it', async (key) => {
    await nothing(build('/api/alerts', json({ [key]: ATTACK })));
    await nothing(
      build('/api/alerts', json({ [key]: { note: ATTACK, list: [ATTACK] } }))
    );
    await nothing(build(`/api/alerts?${key}=${encodeURIComponent(ATTACK)}`));
  });

  it('a skipped value beside a matched one is not stored', async () => {
    await run(
      build(
        '/api/alerts',
        json({ password: `hunter2 ${ATTACK}`, name: ATTACK })
      )
    );
    expect(mockXadd).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(published())).not.toContain('hunter2');
  });

  it('a body over 64 KB, declared or not', async () => {
    const big = JSON.stringify({ a: ATTACK, b: 'y'.repeat(70_000) });
    await nothing(build('/api/alerts', json(big)));

    const undeclared = build('/api/alerts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: big,
    });
    await nothing(undeclared);
    expect(await undeclared.text()).toBe(big);
  });

  it('a body that is not JSON', async () => {
    await nothing(
      build('/api/alerts', {
        method: 'POST',
        headers: { 'content-type': 'multipart/form-data; boundary=x' },
        body: `--x\r\ncontent-disposition: form-data; name="n"\r\n\r\n${ATTACK}\r\n--x--\r\n`,
      })
    );
    // Nothing of it is matched; that it does not parse is its own report (UB-7c3a).
    await run(build('/api/alerts', json(`{"a": "${ATTACK}`)));
    expect(published().map((signal) => signal['ruleId'])).toEqual([
      'UB-API-002',
    ]);
    expect(JSON.stringify(published())).not.toContain('UNION');
  });

  it('but a JSON body sent as plain text is read', async () => {
    await run(
      build(
        '/api/alerts',
        json({ name: ATTACK }, { 'content-type': 'text/plain;charset=UTF-8' })
      )
    );
    expect(mockXadd).toHaveBeenCalledTimes(1);
  });
});

describe('who is charged', () => {
  beforeEach(warm);
  const query = `/api/alerts?q=${encodeURIComponent(ATTACK)}`;

  it.each(['cross-site', 'same-site', 'none'])(
    'nobody for a %s request',
    async (site) => {
      await run(build(query, { headers: { 'sec-fetch-site': site } }));
      expect(published()).toMatchObject([
        { userId: null, attributable: false },
      ]);
      expect(JSON.stringify(published())).not.toContain('user-1');
    }
  );

  it('the account when a client sends no Sec-Fetch-Site', async () => {
    const request = build(query);
    request.headers.delete('sec-fetch-site');
    await run(request);
    expect(published()).toMatchObject([{ userId: 'user-1' }]);
  });

  it('the account for a scanner user agent, wherever it came from', async () => {
    await run(
      build('/api/alerts', {
        headers: {
          'sec-fetch-site': 'cross-site',
          'user-agent': 'sqlmap/1.8.2#stable (https://sqlmap.org)',
        },
      })
    );
    expect(published()).toMatchObject([
      {
        ruleId: 'UB-INJ-007',
        userId: 'user-1',
        attributable: true,
        evidence: { field: 'header.user-agent' },
      },
    ]);
  });

  it('nobody for a callback address a cross-site link carries', async () => {
    await run(
      build('/api/alerts?u=http://a1.oastify.com', {
        headers: { 'sec-fetch-site': 'cross-site' },
      })
    );
    expect(published()).toMatchObject([
      { ruleId: 'UB-INJ-007', userId: null, attributable: false },
    ]);
  });

  it('the account of a bearer token, which a browser never adds', async () => {
    await run(
      build(query, {
        headers: {
          authorization: 'Bearer signed-token',
          'sec-fetch-site': 'cross-site',
        },
      })
    );
    expect(published()).toMatchObject([
      { userId: 'user-1', authKind: 'bearer' },
    ]);
  });
});

describe('a failure changes nothing for the request', () => {
  const request = () => build('/api/alerts', json({ name: ATTACK }));
  const passes = async (): Promise<void> => {
    const sent = request();
    const response = await run(sent);
    expect(response.status).toBe(200);
    expect(await sent.text()).toBe(JSON.stringify({ name: ATTACK }));
  };

  it('when the database is away', async () => {
    mockConfigRows.mockRejectedValue(new Error('database away'));
    await passes();
    await passes();
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('when there is no Redis', async () => {
    await warm();
    mockRedisDown = true;
    await passes();
  });

  it('when the token cannot be read', async () => {
    await warm();
    mockGetToken.mockRejectedValue(new Error('bad token'));
    await passes();
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('when there is nowhere to leave work for later', async () => {
    const response = await proxy(request());
    expect(response.status).toBe(200);
    expect(mockConfigRows).not.toHaveBeenCalled();
  });
});

describe('a field only the server sets (order UB-6c3)', () => {
  beforeEach(warm);

  const VALUE = 'given-value-7f3a';
  const KEYS = [
    'isAdmin',
    'role',
    'sessionVersion',
    'emailVerified',
    'accountStatus',
    'isAffiliate',
    'isReseller',
  ];

  const write = (
    body: unknown,
    {
      method = 'PATCH',
      headers = {},
    }: { method?: string; headers?: Record<string, string> } = {}
  ): NextRequest =>
    build('/api/user/profile', { ...json(body, headers), method });

  const assigned = { name: 'A Person', role: VALUE };

  it.each(KEYS)('%s is reported by its name, never its value', async (key) => {
    await run(write({ name: 'A Person', [key]: VALUE }));

    expect(published()).toMatchObject([
      {
        ruleId: 'UB-AUTHZ-003',
        src: 'proxy',
        userId: 'user-1',
        attributable: true,
        authKind: 'cookie',
        ctx: { method: 'PATCH', route: '/api/user/profile' },
        evidence: { field: `body.${key}` },
      },
    ]);
    expect(published()[0]!['evidence']).toEqual({ field: `body.${key}` });
    expect(parseUbSignalEnvelope(published()[0]).success).toBe(true);
    expect(JSON.stringify(mockXadd.mock.calls)).not.toContain(VALUE);
  });

  it('is one report for a request, however many of them it carries', async () => {
    await run(write({ isAdmin: true, role: 'ADMIN', isReseller: true }));
    expect(published()).toHaveLength(1);
  });

  it.each(['POST', 'PUT', 'DELETE'])(
    'is looked for in a %s',
    async (method) => {
      await run(write(assigned, { method }));
      expect(published()).toMatchObject([{ ruleId: 'UB-AUTHZ-003' }]);
    }
  );

  it.each<[string, unknown]>([
    ['an alert switched off', { isActive: false }],
    ['an alert switched on', { isActive: true }],
    ['an ordinary profile', { name: 'A Person', tier: 'PRO' }],
    ['an ordinary chat history', { messages: [{ role: 'user' }] }],
    ['ordinary nested data', { profile: { isAdmin: true } }],
    ['a list', ['role']],
    ['a text', '"role"'],
    ['nothing', null],
    ['other names', { roles: ['x'], isAdministrator: 1 }],
  ])('is not seen in %s', async (_, body) => {
    await run(write(body));
    expect(mockXadd).not.toHaveBeenCalled();
    expect(mockAccountRole).not.toHaveBeenCalled();
  });

  it('is not looked for in a read', async () => {
    await run(build('/api/user/profile?role=ADMIN&isAdmin=true'));
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it.each<[string, () => void]>([
    [
      'an administrator by the session',
      () => mockGetToken.mockResolvedValue({ id: 'a', role: 'ADMIN' }),
    ],
    [
      'an administrator whose session reads as a user',
      () => mockAccountRole.mockResolvedValue('ADMIN'),
    ],
    [
      'an account that is gone',
      () => mockAccountRole.mockResolvedValue(undefined),
    ],
    [
      'an account that cannot be read',
      () => mockAccountRole.mockRejectedValue(new Error('database away')),
    ],
    ['nobody signed in', () => mockGetToken.mockResolvedValue(null)],
  ])('is not reported for %s', async (_, arrange) => {
    arrange();
    const sent = write(assigned);
    const response = await run(sent);
    expect(response.status).toBe(200);
    expect(await sent.text()).toBe(JSON.stringify(assigned));
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, string>]>([
    ['from another site', { 'sec-fetch-site': 'cross-site' }],
    ['from a sibling site', { 'sec-fetch-site': 'same-site' }],
    ['with a foreign origin', { origin: 'https://elsewhere.example' }],
    ['by a prefetch', { 'sec-purpose': 'prefetch' }],
  ])('is not charged for a request %s', async (_, headers) => {
    await run(write(assigned, { headers }));
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('is charged to the account of a bearer token', async () => {
    await run(
      write(assigned, { headers: { authorization: 'Bearer signed-token' } })
    );
    expect(published()).toMatchObject([
      { ruleId: 'UB-AUTHZ-003', userId: 'user-1', authKind: 'bearer' },
    ]);
  });

  it('is reported beside a hostile value of the same request', async () => {
    await run(write({ name: ATTACK, role: 'ADMIN' }));
    expect(published().map((signal) => signal['ruleId'])).toEqual([
      'UB-INJ-001',
      'UB-AUTHZ-003',
    ]);
  });

  it('does not hold the request while the account is read', async () => {
    mockAccountRole.mockReturnValue(new Promise(() => undefined));
    const response = await proxy(write(assigned), {
      waitUntil: () => undefined,
    } as never);
    expect(response.status).toBe(200);
  });

  it('leaves the request as it was', async () => {
    const sent = write(assigned);
    const response = await run(sent);
    expect(response.status).toBe(200);
    expect(await sent.text()).toBe(JSON.stringify(assigned));
  });

  it.each<[string, Record<string, string>]>([
    ['its family is off', { 'user_ban.mode.family.AUTHZ': 'off' }],
    ['the rule is off', { 'user_ban.rule.UB-AUTHZ-003.enabled': 'false' }],
  ])('publishes nothing when %s', async (_, rows) => {
    forgetDetectionSettings();
    settings({ 'user_ban.mode': 'shadow', ...rows });
    await warm();
    await run(write(assigned));
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('is reported when only the payload family is off, and no payload is', async () => {
    forgetDetectionSettings();
    settings({
      'user_ban.mode': 'shadow',
      'user_ban.mode.family.INJ': 'off',
    });
    await warm();
    await run(write({ name: ATTACK, role: 'ADMIN' }));
    expect(published().map((signal) => signal['ruleId'])).toEqual([
      'UB-AUTHZ-003',
    ]);
  });
});

describe('an object shaped like a database filter (order UB-7c2)', () => {
  beforeEach(warm);

  const VALUE = 'given-value-9c1d';

  it('is reported by its field and operator names, never its value', async () => {
    await run(
      build(
        '/api/alerts',
        json({ symbol: { contains: VALUE, mode: 'insensitive' } })
      )
    );

    expect(published()).toMatchObject([
      {
        ruleId: 'UB-INJ-002',
        src: 'proxy',
        userId: 'user-1',
        attributable: true,
        ctx: { method: 'POST', route: '/api/alerts' },
      },
    ]);
    expect(published()[0]!['evidence']).toEqual({
      field: 'body.symbol',
      matchClass: 'orm.operator',
      excerpt: 'contains, mode',
    });
    expect(parseUbSignalEnvelope(published()[0]).success).toBe(true);
    expect(JSON.stringify(mockXadd.mock.calls)).not.toContain(VALUE);
  });

  it('is not looked for in a sensitive field', async () => {
    await run(
      build(
        '/api/user/password',
        json({ password: { not: VALUE }, paymentDetails: { in: [VALUE] } })
      )
    );
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('is seen as a logical key at the top of the body', async () => {
    await run(build('/api/alerts', json({ name: 'x', OR: [{ id: VALUE }] })));
    expect(published()).toMatchObject([
      { ruleId: 'UB-INJ-002', evidence: { field: 'body', excerpt: 'OR' } },
    ]);
  });

  it.each<[string, unknown]>([
    [
      'a chart drawing with a path array',
      {
        type: 'TRENDLINE',
        anchors: [{ time: 1_760_000_000, price: 2400 }],
        style: { color: '#ff0000', path: [[1, 2]] },
      },
    ],
    ['an ordinary alert', { symbol: 'XAUUSD', price: 2400, isActive: true }],
    ['a password', { password: 'contains', newPassword: 'not' }],
    ['operator names in a list', { fields: ['in', 'not', 'gt'] }],
  ])('is not seen in %s', async (_, body) => {
    await run(build('/api/drawings', json(body)));
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('is one report for a request', async () => {
    await run(build('/api/alerts', json({ a: { in: [] }, b: { gt: 1 } })));
    expect(published()).toHaveLength(1);
  });

  it('is charged to the account of a bearer token', async () => {
    await run(
      build(
        '/api/alerts',
        json(
          { a: { in: [] } },
          {
            authorization: 'Bearer signed-token',
            'sec-fetch-site': 'cross-site',
          }
        )
      )
    );
    expect(published()).toMatchObject([
      { userId: 'user-1', authKind: 'bearer' },
    ]);
  });
});

describe('an internal address in a URL field (order UB-7c2)', () => {
  beforeEach(warm);

  const INTERNAL = 'http://169.254.169.254/latest/meta-data/';

  it('publishes the field, the extract and the digest of a body value', async () => {
    await run(build('/api/user/profile', json({ avatarUrl: INTERNAL })));

    expect(published()).toMatchObject([
      {
        ruleId: 'UB-INJ-006',
        src: 'proxy',
        userId: 'user-1',
        attributable: true,
        evidence: {
          field: 'body.avatarUrl',
          matchClass: 'ssrf.internal',
          excerpt: INTERNAL,
          valueSha256: createHash('sha256').update(INTERNAL).digest('hex'),
        },
      },
    ]);
    expect(parseUbSignalEnvelope(published()[0]).success).toBe(true);
  });

  it('publishes a query parameter', async () => {
    await run(build(`/api/alerts?callbackUrl=${encodeURIComponent(INTERNAL)}`));
    expect(published()).toMatchObject([
      { ruleId: 'UB-INJ-006', evidence: { field: 'query.callbackUrl' } },
    ]);
  });

  it('records two different fields and no third', async () => {
    await run(
      build(
        '/api/affiliate/profile',
        json({
          youtubeUrl: INTERNAL,
          tiktokUrl: INTERNAL,
          twitterUrl: INTERNAL,
        })
      )
    );
    expect(published().map((e) => e['evidence'].field)).toEqual([
      'body.youtubeUrl',
      'body.tiktokUrl',
    ]);
  });

  it('prefers a second field that carries the same value', async () => {
    await run(
      build(
        '/api/affiliate/profile',
        json({
          youtubeUrl: INTERNAL,
          tiktokUrl: 'http://10.0.0.1/',
          twitterUrl: INTERNAL,
        })
      )
    );
    expect(published().map((e) => e['evidence'].field)).toEqual([
      'body.youtubeUrl',
      'body.twitterUrl',
    ]);
  });

  it('counts the items of a list as one field', async () => {
    await run(
      build(
        '/api/reseller/apply',
        json({ socialChannelUrls: [INTERNAL, INTERNAL] })
      )
    );
    expect(published()).toHaveLength(1);
  });

  it.each<[string, unknown]>([
    ['a relative callbackUrl', { callbackUrl: '/dashboard' }],
    [
      'a data: image',
      { avatarUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' },
    ],
    ['an ordinary social URL', { youtubeUrl: 'https://youtube.com/@gold' }],
    ['a field not named for an address', { note: INTERNAL }],
  ])('is not seen in %s', async (_, body) => {
    await run(build('/api/user/profile', json(body)));
    expect(mockXadd).not.toHaveBeenCalled();
  });
});

describe('the two UB-7c2 rules record nothing', () => {
  const BODY = {
    filter: { not: null },
    avatarUrl: 'http://127.0.0.1/',
  };
  const request = (headers: Record<string, string> = {}) =>
    build('/api/user/profile', json(BODY, headers));

  it.each(['cross-site', 'same-site', 'none'])(
    'for a %s request',
    async (site) => {
      await warm();
      await run(request({ 'sec-fetch-site': site }));
      expect(mockXadd).not.toHaveBeenCalled();
    }
  );

  it('for an administrator', async () => {
    mockGetToken.mockResolvedValue({ id: 'admin-1', role: 'ADMIN' });
    await warm();
    await run(request());
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('while detection is off', async () => {
    settings({});
    await warm();
    await run(request());
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('while their family is off', async () => {
    settings({ 'user_ban.mode': 'shadow', 'user_ban.mode.family.INJ': 'off' });
    await warm();
    await run(request());
    expect(mockXadd).not.toHaveBeenCalled();
  });

  it('but both are recorded for the account own request', async () => {
    await warm();
    await run(request());
    expect(published().map((e) => e['ruleId'])).toEqual([
      'UB-INJ-002',
      'UB-INJ-006',
    ]);
  });
});

describe('a body declared as JSON that cannot be used (order UB-7c3a)', () => {
  beforeEach(warm);

  const BROKEN = '{"name": "left-open-value';
  /** `levels` arrays, one inside the other. */
  const nested = (levels: number): string =>
    '['.repeat(levels) + ']'.repeat(levels);
  const recorded = () =>
    published().filter((signal) => signal['ruleId'] === 'UB-API-002');

  it('records the method and the route, and nothing of the body', async () => {
    await run(build('/api/alerts/cm5abc123def456ghi789jkl0', json(BROKEN)));

    expect(recorded()).toHaveLength(1);
    const [signal] = recorded();
    expect(signal).toMatchObject({
      src: 'proxy',
      userId: 'user-1',
      attributable: true,
      ctx: { method: 'POST', route: '/api/alerts/[param]' },
    });
    expect(signal!['evidence']).toBeUndefined();
    expect(JSON.stringify(signal)).not.toContain('left-open-value');
    expect(parseUbSignalEnvelope(signal).success).toBe(true);
  });

  it.each([
    ['application/json; charset=utf-8'],
    ['APPLICATION/JSON'],
    ['application/merge-patch+json'],
  ])('takes %s as JSON', async (type) => {
    await run(build('/api/alerts', json(BROKEN, { 'content-type': type })));
    expect(recorded()).toHaveLength(1);
  });

  it('records one that nests deeper than 32 levels', async () => {
    await run(build('/api/alerts', json(nested(33))));
    expect(recorded()).toHaveLength(1);
  });

  it('counts objects as levels too', async () => {
    await run(
      build('/api/alerts', json('{"a":'.repeat(33) + '1' + '}'.repeat(33)))
    );
    expect(recorded()).toHaveLength(1);
  });

  it('walks a very deep one without failing', async () => {
    await run(build('/api/alerts', json(nested(30_000))));
    expect(recorded()).toHaveLength(1);
  });

  it('leaves the request as it was', async () => {
    const request = build('/api/alerts', json(BROKEN));
    const response = await run(request);
    expect(response.status).toBe(200);
    await expect(request.text()).resolves.toBe(BROKEN);
  });

  it.each([
    ['32 levels', json(nested(32))],
    ['a number', json('7')],
    ['an empty body', json('')],
    ['a plain text body', json(BROKEN, { 'content-type': 'text/plain' })],
    ['no declared type', json(BROKEN, { 'content-type': '' })],
    [
      'a form',
      json('a=%', { 'content-type': 'application/x-www-form-urlencoded' }),
    ],
    ['JSON after a byte order mark', json('\uFEFF{"name":"a"}')],
    ['a body over 64 KB', json(`{"a":"${'x'.repeat(70_000)}`)],
    [
      'a body over 64 KB that declares no length',
      json(`{"a":"${'x'.repeat(70_000)}`, { 'content-length': '' }),
    ],
    [
      'a read',
      { method: 'GET', headers: { 'content-type': 'application/json' } },
    ],
  ] as Array<[string, Init]>)('records nothing for %s', async (_what, init) => {
    await run(build('/api/alerts', init));
    expect(recorded()).toEqual([]);
  });

  it('records nothing for a webhook route', async () => {
    const request = build('/api/webhooks/stripe', json(BROKEN));
    const clone = jest.spyOn(request, 'clone');
    await run(request);
    expect(clone).not.toHaveBeenCalled();
    expect(recorded()).toEqual([]);
  });

  it('records nothing for an administrator', async () => {
    mockGetToken.mockResolvedValue({ id: 'user-1', role: 'ADMIN' });
    await run(build('/api/alerts', json(BROKEN)));
    expect(recorded()).toEqual([]);
  });

  it('records nothing for an account the database calls administrator', async () => {
    mockAccountRole.mockResolvedValue('ADMIN');
    await run(build('/api/alerts', json(BROKEN)));
    expect(recorded()).toEqual([]);
  });

  it('records nothing for a visitor with no account', async () => {
    mockGetToken.mockResolvedValue(null);
    await run(build('/api/alerts', json(BROKEN)));
    expect(recorded()).toEqual([]);
  });

  it.each([['cross-site'], ['same-site']])(
    'records nothing for a %s request',
    async (site) => {
      await run(build('/api/alerts', json(BROKEN, { 'sec-fetch-site': site })));
      expect(recorded()).toEqual([]);
    }
  );

  it('records nothing when the database is away', async () => {
    mockAccountRole.mockRejectedValue(new Error('no database'));
    const response = await run(build('/api/alerts', json(BROKEN)));
    expect(response.status).toBe(200);
    expect(recorded()).toEqual([]);
  });

  it('reads nothing while detection is off', async () => {
    settings({});
    forgetDetectionSettings();
    await warm();
    const request = build('/api/alerts', json(BROKEN));
    const clone = jest.spyOn(request, 'clone');
    await run(request);
    expect(clone).not.toHaveBeenCalled();
    expect(mockGetToken).not.toHaveBeenCalled();
    expect(recorded()).toEqual([]);
  });

  it('records nothing while its family is off', async () => {
    settings({ 'user_ban.mode': 'shadow', 'user_ban.mode.family.API': 'off' });
    forgetDetectionSettings();
    await warm();
    await run(build('/api/alerts', json(BROKEN)));
    expect(recorded()).toEqual([]);
  });

  it('is recorded when only its family is on, and nothing else is', async () => {
    settings({
      'user_ban.mode': 'shadow',
      'user_ban.mode.family.INJ': 'off',
      'user_ban.mode.family.AUTHZ': 'off',
    });
    forgetDetectionSettings();
    await warm();
    await run(
      build(`/api/alerts?q=${encodeURIComponent(ATTACK)}`, json(BROKEN))
    );
    expect(published().map((signal) => signal['ruleId'])).toEqual([
      'UB-API-002',
    ]);
  });
});
