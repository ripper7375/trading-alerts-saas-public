/**
 * @jest-environment node
 */
/**
 * UB-7c1, the report of a request for an API address that does not exist: who is charged, which of
 * the two rules it is, that an address is sent keyed and never as text, and that nothing is thrown.
 */

import { parseUbSignalEnvelope } from '@trading-alerts/types/user-ban';
import { parseKeyring } from '@trading-alerts/types/user-ban-server';

const mockEmit = jest.fn();
const mockIsOn = jest.fn();
const mockAfter = jest.fn();
const mockSession = jest.fn();
const mockFindUnique = jest.fn();
const mockConfigRows = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('next/server', () => ({
  after: (task: () => unknown) => mockAfter(task),
}));
jest.mock('@/lib/security/user-ban/emitter', () => ({
  emitSignal: (...a: unknown[]) => mockEmit(...a),
  detectionIsOn: (...a: unknown[]) => mockIsOn(...a),
}));
jest.mock('@/lib/security/user-ban/config-rows', () => ({
  readConfigRows: (...a: unknown[]) => mockConfigRows(...a),
}));
jest.mock('@/lib/auth/session', () => ({
  getSession: () => mockSession(),
}));
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: { user: { findUnique: (...a: unknown[]) => mockFindUnique(...a) } },
}));

import {
  forgetDecoyPaths,
  reportUnknownPath,
} from '@/lib/security/user-ban/unknown-path';

const KEYRING = JSON.stringify({
  active: 'k1',
  keys: { k1: Buffer.alloc(32, 7).toString('base64') },
});
const ring = parseKeyring({ UB_KEYRING: KEYRING });
const keyed = (address: string): string =>
  ring.hmacIdentifier(`path:${address}`).hash;

const DECOY = '/api/made-up-for-this-test';
const UNKNOWN = '/api/no-such-thing/123';

function request(
  address: string,
  method = 'GET',
  headers: Record<string, string | null> = {}
): Request {
  const all: Record<string, string | null> = {
    host: 'davintrade.app',
    'sec-fetch-site': 'same-origin',
    ...(!['GET', 'HEAD'].includes(method) && {
      origin: 'https://davintrade.app',
    }),
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36',
    'x-vercel-forwarded-for': '203.0.113.7',
    'x-vercel-ip-country': 'TH',
    'x-vercel-id': 'sin1::abc-123',
    cookie: 'next-auth.session-token=a-session',
    ...headers,
  };
  return new Request(`https://davintrade.app${address}`, {
    method,
    headers: Object.fromEntries(
      Object.entries(all).filter(([, value]) => value !== null)
    ) as Record<string, string>,
  });
}

/** Reports one request, runs what was left for after the response, returns what was published. */
async function reported(
  address: string,
  method = 'GET',
  headers: Record<string, string | null> = {}
): Promise<Array<Record<string, unknown>>> {
  mockEmit.mockClear();
  mockAfter.mockClear();
  reportUnknownPath(request(address, method, headers), address);
  expect(mockEmit).not.toHaveBeenCalled();
  for (const [task] of mockAfter.mock.calls) await task();
  return mockEmit.mock.calls.map(([draft]) => draft as Record<string, unknown>);
}

const decoys = (paths: string[] | string): void => {
  mockConfigRows.mockResolvedValue([
    {
      key: 'user_ban.decoy_paths',
      value: typeof paths === 'string' ? paths : JSON.stringify(paths),
    },
  ]);
};

beforeAll(() => {
  process.env['UB_KEYRING'] = KEYRING;
});
afterAll(() => {
  delete process.env['UB_KEYRING'];
});

beforeEach(() => {
  jest.clearAllMocks();
  forgetDecoyPaths();
  process.env['UB_KEYRING'] = KEYRING;
  mockIsOn.mockResolvedValue(true);
  mockSession.mockResolvedValue({ user: { id: 'user-1', role: 'USER' } });
  mockFindUnique.mockResolvedValue({ id: 'user-1', role: 'USER' });
  decoys([DECOY]);
});

describe('an address that does not exist', () => {
  it('is reported for the account, with the address keyed and never as text', async () => {
    const [draft] = await reported(UNKNOWN);
    expect(draft).toEqual({
      ruleId: 'UB-REC-001',
      actorId: 'user-1',
      attributable: true,
      ctx: {
        method: 'GET',
        route: '/api/[...unknown]',
        status: 404,
        requestId: 'sin1::abc-123',
        fetchSite: 'same-origin',
      },
      net: {
        ip: '203.0.113.7',
        ipSource: 'x-vercel-forwarded-for',
        country: 'TH',
      },
      device: { os: 'windows', browser: 'chrome' },
      evidence: { field: 'path', valueSha256: keyed(UNKNOWN) },
    });
    expect(JSON.stringify(draft)).not.toContain('no-such-thing');
  });

  it('is keyed the same for one address and differently for another', async () => {
    const [first] = await reported(UNKNOWN);
    const [again] = await reported(UNKNOWN, 'POST');
    const [other] = await reported('/api/no-such-thing/124');
    expect(again!['evidence']).toEqual(first!['evidence']);
    expect(other!['evidence']).not.toEqual(first!['evidence']);
  });

  it('fits the envelope the engine reads', async () => {
    const [draft] = await reported(UNKNOWN, 'DELETE');
    const { actorId, ...rest } = draft!;
    const parsed = parseUbSignalEnvelope({
      v: 1,
      id: '01JGZ3NDEKTSV4RRFFQ69G5FAV',
      ts: '2027-01-02T00:00:00.000Z',
      src: 'web-api',
      userId: actorId,
      authKind: 'cookie',
      ...rest,
    });
    expect(parsed.success).toBe(true);
  });
});

describe('a decoy address', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'written to with %s is reported as a decoy hit, once',
    async (method) => {
      const drafts = await reported(DECOY, method);
      expect(drafts).toHaveLength(1);
      expect(drafts[0]).toMatchObject({
        ruleId: 'UB-HP-001',
        actorId: 'user-1',
        attributable: true,
        ctx: { method, route: DECOY, status: 404 },
      });
      expect(drafts[0]).not.toHaveProperty('evidence');
    }
  );

  it.each(['GET', 'HEAD', 'OPTIONS'])(
    'asked for with %s is only an unknown address',
    async (method) => {
      const drafts = await reported(DECOY, method);
      expect(drafts.map((draft) => draft['ruleId'])).toEqual(['UB-REC-001']);
      expect(mockConfigRows).not.toHaveBeenCalled();
    }
  );

  it('matches an entry written with a trailing slash', async () => {
    decoys([`${DECOY}/`]);
    const [draft] = await reported(DECOY, 'POST');
    expect(draft!['ruleId']).toBe('UB-HP-001');
  });

  it.each([
    ['an address below it', `${DECOY}/more`],
    ['another case', DECOY.toUpperCase().replace('/API', '/api')],
  ])('is not matched by %s', async (_name, address) => {
    const [draft] = await reported(address, 'POST');
    expect(draft!['ruleId']).toBe('UB-REC-001');
  });

  it.each([
    ['no row', []],
    ['a value that is not a list of API paths', '["/admin/x"]'],
    ['text that is not JSON', 'not json'],
  ])('is none when the setting is %s', async (_name, stored) => {
    if (typeof stored === 'string') decoys(stored);
    else mockConfigRows.mockResolvedValue(stored);
    const [draft] = await reported(DECOY, 'POST');
    expect(draft!['ruleId']).toBe('UB-REC-001');
  });

  it('is read from the database at most once in ten seconds', async () => {
    await reported(DECOY, 'POST');
    await reported(UNKNOWN, 'POST');
    expect(mockConfigRows).toHaveBeenCalledTimes(1);
  });
});

describe('who is charged', () => {
  /** Nothing is published for the request, whether the address is a decoy or not. */
  async function nothing(
    method: string,
    headers: Record<string, string | null> = {}
  ): Promise<void> {
    expect(await reported(UNKNOWN, method, headers)).toEqual([]);
    expect(await reported(DECOY, method, headers)).toEqual([]);
  }

  it('nobody when no one is signed in', async () => {
    mockSession.mockResolvedValue(null);
    await nothing('POST');
    await nothing('GET');
  });

  it.each(['cross-site', 'same-site', 'none'])(
    'nobody for a %s request',
    async (site) => {
      await nothing('GET', { 'sec-fetch-site': site });
      await nothing('POST', { 'sec-fetch-site': site });
      expect(mockSession).not.toHaveBeenCalled();
    }
  );

  it('nobody for a write from another origin', async () => {
    await nothing('POST', {
      origin: 'https://evil.example',
      'sec-fetch-site': null,
    });
  });

  it.each([
    ['sec-purpose', 'prefetch;prerender'],
    ['purpose', 'prefetch'],
  ])('nobody for a prefetch (%s)', async (name, value) => {
    await nothing('GET', { [name]: value });
    expect(mockSession).not.toHaveBeenCalled();
  });

  it('nobody for an administrator, and so for a "view as" session', async () => {
    mockSession.mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } });
    await nothing('POST');
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it('nobody for an account the database has as an administrator', async () => {
    mockFindUnique.mockResolvedValue({ id: 'user-1', role: 'ADMIN' });
    await nothing('POST');
  });

  it('the account of a client that sends no Sec-Fetch-Site', async () => {
    const [draft] = await reported(DECOY, 'POST', {
      'sec-fetch-site': null,
      origin: null,
    });
    expect(draft).toMatchObject({ ruleId: 'UB-HP-001', actorId: 'user-1' });
  });
});

describe('while detection is off', () => {
  it('reads no session, no account and no list', async () => {
    mockIsOn.mockResolvedValue(false);
    expect(await reported(DECOY, 'POST')).toEqual([]);
    expect(await reported(UNKNOWN)).toEqual([]);
    expect(mockSession).not.toHaveBeenCalled();
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(mockConfigRows).not.toHaveBeenCalled();
  });

  it.each(['UB-REC-001', 'UB-HP-001'])(
    'goes on when only %s is on',
    async (on) => {
      mockIsOn.mockImplementation(async (ruleId: string) => ruleId === on);
      await reported(DECOY, 'POST');
      expect(mockSession).toHaveBeenCalled();
    }
  );
});

describe('nothing is thrown and nothing is guessed', () => {
  it('drops the report when the session cannot be read', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockSession.mockRejectedValue(new Error(`lost ${UNKNOWN}`));
    await expect(reported(UNKNOWN)).resolves.toEqual([]);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('no-such-thing');
    warn.mockRestore();
  });

  it('drops the report when the settings cannot be read', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockIsOn.mockRejectedValue(new Error('database is gone'));
    await expect(reported(UNKNOWN)).resolves.toEqual([]);
    warn.mockRestore();
  });

  it('does not throw where work cannot be left for after the response', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockAfter.mockImplementationOnce(() => {
      throw new Error('after() was called outside a request');
    });
    expect(() => reportUnknownPath(request(UNKNOWN), UNKNOWN)).not.toThrow();
    warn.mockRestore();
  });

  it('sends no address without a key ring, and still reports a decoy hit', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    delete process.env['UB_KEYRING'];
    expect(await reported(UNKNOWN)).toEqual([]);
    const [draft] = await reported(DECOY, 'POST');
    expect(draft!['ruleId']).toBe('UB-HP-001');
    warn.mockRestore();
  });
});
