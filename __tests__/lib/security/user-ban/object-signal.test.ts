/**
 * @jest-environment node
 */
/**
 * UB-6c2, the report of a refused object request: who is charged, what is sent (a digest, never the
 * id), which answers of another service count, and that nothing is ever thrown.
 */

import { createHash } from 'node:crypto';

import {
  UB_OBJECT_REFUSALS,
  parseUbSignalEnvelope,
} from '@trading-alerts/types/user-ban';

const mockEmit = jest.fn();
const mockAfter = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('next/server', () => ({
  after: (task: () => unknown) => mockAfter(task),
}));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
}));
const mockFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: { user: { findUnique: (...a: unknown[]) => mockFindUnique(...a) } },
}));

import { OBJECT_ROUTES } from '@/lib/security/user-ban/object-routes';
import {
  reportForwardedObjectRefusal,
  reportObjectRefusal,
  reportingForwarded,
  reportingMissing,
  type ObjectContext,
} from '@/lib/security/user-ban/object-signal';

const USER = { id: 'user-1', role: 'USER' };
const OBJECT_ID = 'clx0secretobjectid9999';
const DIGEST = createHash('sha256').update(OBJECT_ID).digest('hex');

function request(
  headers: Record<string, string> = {},
  method = 'GET'
): Request {
  return new Request(`https://davintrade.app/api/alerts/${OBJECT_ID}`, {
    method,
    headers: {
      host: 'davintrade.app',
      'sec-fetch-site': 'same-origin',
      ...(method !== 'GET' && { origin: 'https://davintrade.app' }),
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
      'x-vercel-forwarded-for': '203.0.113.7',
      'x-vercel-ip-country': 'TH',
      'x-vercel-id': 'sin1::abc-123',
      cookie: 'next-auth.session-token=a-session',
      ...headers,
    },
  });
}

const context = (over: Partial<ObjectContext> = {}): ObjectContext => ({
  route: '/api/alerts/[id]',
  user: USER,
  request: request(),
  objectId: OBJECT_ID,
  ...over,
});

/** Runs what was handed to `after()` and returns the drafts given to the emitter. */
async function emitted(): Promise<Array<Record<string, unknown>>> {
  for (const [task] of mockAfter.mock.calls) await task();
  return mockEmit.mock.calls.map(([draft]) => draft as Record<string, unknown>);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockEmit.mockReset();
  mockAfter.mockReset();
  mockFindUnique.mockReset();
  mockFindUnique.mockResolvedValue({ id: 'user-1', role: 'USER' });
});

describe('a refused object', () => {
  it('is reported for the account, after the response, as a digest of the id', async () => {
    reportObjectRefusal(context(), 403);
    expect(mockEmit).not.toHaveBeenCalled();

    const [draft] = await emitted();
    expect(draft).toEqual({
      ruleId: 'UB-AUTHZ-002',
      actorId: 'user-1',
      attributable: true,
      ctx: {
        method: 'GET',
        route: '/api/alerts/[id]',
        status: 403,
        requestId: 'sin1::abc-123',
        fetchSite: 'same-origin',
      },
      net: {
        ip: '203.0.113.7',
        ipSource: 'x-vercel-forwarded-for',
        country: 'TH',
      },
      device: { os: 'windows', browser: 'chrome' },
      evidence: { field: 'alert', valueSha256: DIGEST },
    });
    expect(JSON.stringify(draft)).not.toContain(OBJECT_ID);
  });

  it('fits the envelope the engine reads', async () => {
    reportObjectRefusal(context(), 404);
    const [draft] = await emitted();
    const { actorId, ...rest } = draft!;
    const parsed = parseUbSignalEnvelope({
      ...rest,
      v: 1,
      id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      ts: new Date().toISOString(),
      src: 'web-api',
      userId: actorId,
      authKind: 'cookie',
    });
    expect(parsed.success).toBe(true);
  });

  it('names the kind of the route', async () => {
    reportObjectRefusal(
      context({ route: '/api/user/sessions/[id]', request: request() }),
      404
    );
    const [draft] = await emitted();
    expect(draft).toMatchObject({ evidence: { field: 'session' } });
  });

  it('reads an id that is only known after the response', async () => {
    reportObjectRefusal(context({ objectId: async () => OBJECT_ID }), 404);
    const [draft] = await emitted();
    expect(draft).toMatchObject({ evidence: { valueSha256: DIGEST } });
  });

  it.each([
    ['nothing', undefined],
    ['a number', 5],
    ['empty text', ''],
  ])('sends nothing when the id turns out to be %s', async (_, value) => {
    reportObjectRefusal(context({ objectId: async () => value }), 404);
    await expect(emitted()).resolves.toEqual([]);
  });

  it('sends nothing when the id cannot be read', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    reportObjectRefusal(
      context({
        objectId: async () => {
          throw new Error(`cannot read ${OBJECT_ID}`);
        },
      }),
      404
    );
    await expect(emitted()).resolves.toEqual([]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(OBJECT_ID);
    warn.mockRestore();
  });

  it.each([
    ['a request from another site', { 'sec-fetch-site': 'cross-site' }, 'GET'],
    ['a same-site request', { 'sec-fetch-site': 'same-site' }, 'GET'],
    ['a top-level navigation', { 'sec-fetch-site': 'none' }, 'GET'],
    ['a prefetch', { 'sec-purpose': 'prefetch' }, 'GET'],
    ['a write from another origin', { origin: 'https://evil.test' }, 'DELETE'],
  ])('is not charged for %s', async (_, headers, method) => {
    reportObjectRefusal(
      context({ request: request(headers as Record<string, string>, method) }),
      403
    );
    await expect(emitted()).resolves.toEqual([]);
  });

  it.each(['GET', 'DELETE', 'POST', 'PATCH', 'PUT'])(
    'is charged for a same-origin %s',
    async (method) => {
      reportObjectRefusal(context({ request: request({}, method) }), 403);
      await expect(emitted()).resolves.toHaveLength(1);
    }
  );

  it('is not reported for an administrator session', async () => {
    reportObjectRefusal(
      context({ user: { id: 'admin-1', role: 'ADMIN' } }),
      403
    );
    expect(mockAfter).not.toHaveBeenCalled();
    await expect(emitted()).resolves.toEqual([]);
  });

  it('is not reported for an account the database says is an administrator', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user-1', role: 'ADMIN' });
    reportObjectRefusal(context(), 403);
    await expect(emitted()).resolves.toEqual([]);
  });

  it('throws nothing when it cannot be handed over', () => {
    mockAfter.mockImplementation(() => {
      throw new Error('outside a request');
    });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => reportObjectRefusal(context(), 403)).not.toThrow();
    warn.mockRestore();
  });
});

describe('an answer of another service', () => {
  const rows = Object.entries(UB_OBJECT_REFUSALS).flatMap(([route, refusals]) =>
    refusals.map((refusal) => ({
      route: route as ObjectContext['route'],
      ...refusal,
    }))
  );

  const answer = (status: number, body: Record<string, unknown>) => ({
    status,
    body: { statusCode: status, ...body },
  });

  const report = async (
    route: ObjectContext['route'],
    error: unknown
  ): Promise<number> => {
    mockAfter.mockClear();
    mockEmit.mockClear();
    reportForwardedObjectRefusal(context({ route }), error);
    return (await emitted()).length;
  };

  it('is listed for routes that exist', () => {
    for (const route of Object.keys(UB_OBJECT_REFUSALS)) {
      expect(Object.keys(OBJECT_ROUTES)).toContain(route);
    }
  });

  // operation-service has a spec of its own for its words.
  it('uses the words money-service really answers', () => {
    const source = jest
      .requireActual<typeof import('node:fs')>('node:fs')
      .readFileSync(
        'money-service/src/wise/wise-recipients.controller.ts',
        'utf8'
      );
    expect(source).toContain("{ error: 'Recipient not found' }");
  });

  it.each(rows)(
    '$route: $status $error $message is about the object',
    async ({ route, status, error, message }) => {
      await expect(
        report(
          route,
          answer(status, {
            error: error ?? 'Not Found',
            message: message ?? 'Not Found Exception',
          })
        )
      ).resolves.toBe(1);
      expect(mockEmit.mock.calls[0]![0]).toMatchObject({
        ctx: { status, route },
      });
    }
  );

  it.each([
    ['/api/alerts/[id]', 403, 'Alerts are a PRO feature', 'Your plan cannot'],
    ['/api/alerts/line', 403, 'Alert limit reached', 'PRO tier allows 5'],
    ['/api/alerts/line', 403, 'Line alerts are a PRO feature', 'Upgrade'],
    ['/api/alerts/line/[id]', 403, 'Line alerts are a PRO feature', 'Upgrade'],
    ['/api/drawings/[id]', 403, 'Forbidden', 'Forbidden resource'],
    ['/api/alerts/[id]', 401, 'Unauthorized', 'Unauthorized Exception'],
    ['/api/alerts/[id]', 400, 'Bad Request', 'Invalid input'],
    ['/api/alerts/[id]', 500, 'Internal Server Error', 'Internal server error'],
    ['/api/notifications/[id]', 404, 'Not Found', 'Cannot GET /v1/x'],
    ['/api/drawings/[id]', 404, 'Not Found', 'Cannot GET /v1/drawings/1'],
    ['/api/wise/recipients/[id]/revalidate', 404, 'Profile not found', 'no'],
  ] as const)('%s: %i "%s" is not', async (route, status, error, message) => {
    await expect(
      report(route, answer(status, { error, message }))
    ).resolves.toBe(0);
  });

  it.each([new Error('network'), null, undefined, 'x', { status: 404 }])(
    'anything else (%p) is not',
    async (error) => {
      await expect(report('/api/alerts/[id]', error)).resolves.toBe(0);
    }
  );

  it('is passed on unchanged after it is looked at', async () => {
    const refusal = answer(404, { error: 'Alert not found' });
    const handle = reportingForwarded(context());
    let thrown: unknown;
    try {
      handle(refusal);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBe(refusal);
    await expect(emitted()).resolves.toHaveLength(1);
  });
});

describe('a refusal a library throws', () => {
  it.each([undefined, { ok: true }])(
    'lets what it returns through (%p), reporting nothing',
    async (value) => {
      for (const work of [value, Promise.resolve(value)]) {
        await expect(
          reportingMissing(work, context(), 'Code not found')
        ).resolves.toBe(value);
      }
      await expect(emitted()).resolves.toEqual([]);
    }
  );

  const missing = (status: number, message: string) =>
    Object.assign(new Error(message), { status });

  const thrownBy = (error: unknown): Promise<unknown> =>
    reportingMissing(
      Promise.reject(error),
      context({ route: '/api/reseller/samples/[id]' }),
      'Code not found'
    ).then(
      () => undefined,
      (caught: unknown) => caught
    );

  it("is reported when it is the object's own, and passed on", async () => {
    const error = missing(404, 'Code not found');
    await expect(thrownBy(error)).resolves.toBe(error);
    const [draft] = await emitted();
    expect(draft).toMatchObject({
      ctx: { status: 404 },
      evidence: { field: 'sample-code' },
    });
  });

  it.each([
    missing(404, 'Not found'),
    missing(409, 'Code not found'),
    new Error('Code not found'),
    null,
  ])('is only passed on otherwise (%p)', async (error) => {
    await expect(thrownBy(error)).resolves.toBe(error);
    await expect(emitted()).resolves.toEqual([]);
  });
});
