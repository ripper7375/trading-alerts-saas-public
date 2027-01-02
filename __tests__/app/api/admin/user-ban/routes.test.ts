/**
 * @jest-environment node
 */
/**
 * The User Ban console's routes (order UB-3, section 5.2): every one calls `requireAdmin()` first,
 * validates with zod and answers `no-store`; the reads write nothing; `seen` is a POST forwarded to
 * operation-service with the admin's own session.
 */

import fs from 'fs';
import path from 'path';

import { NextRequest } from 'next/server';

const mockRequireAdmin = jest.fn();
const mockSummary = jest.fn();
const mockList = jest.fn();
const mockDetail = jest.fn();
const mockSignups = jest.fn();
const mockBlockList = jest.fn();
const mockWatchlist = jest.fn();
const mockCall = jest.fn();
const mockToken = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));
jest.mock('@/lib/admin/user-ban/read', () => ({
  getBanSummary: (...a: unknown[]) => mockSummary(...a),
  listBanCases: (...a: unknown[]) => mockList(...a),
  getBanCaseDetail: (...a: unknown[]) => mockDetail(...a),
  listSignupEvents: (...a: unknown[]) => mockSignups(...a),
  listBlockList: (...a: unknown[]) => mockBlockList(...a),
  listWatchlist: (...a: unknown[]) => mockWatchlist(...a),
}));
jest.mock('@/lib/operation-service/client', () => {
  class OperationServiceError extends Error {
    constructor(
      public status: number,
      public body: Record<string, unknown>
    ) {
      super('ops');
    }
  }
  return {
    OperationServiceError,
    callOperationServiceWithTokenStatus: (...a: unknown[]) => mockCall(...a),
    getOperationServiceToken: () => mockToken(),
  };
});

import { GET as getBlockList } from '@/app/api/admin/user-ban/blocklist/route';
import { GET as getCase } from '@/app/api/admin/user-ban/cases/[ref]/route';
import { POST as postSeen } from '@/app/api/admin/user-ban/cases/[ref]/seen/route';
import { GET as getCases } from '@/app/api/admin/user-ban/cases/route';
import { GET as getSignups } from '@/app/api/admin/user-ban/signups/route';
import { GET as getSummary } from '@/app/api/admin/user-ban/summary/route';
import { GET as getWatchlist } from '@/app/api/admin/user-ban/watchlist/route';
import { AuthError } from '@/lib/auth/errors';
import { OperationServiceError } from '@/lib/operation-service/client';

const BASE = 'app/api/admin/user-ban';

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(path.join(process.cwd(), dir), {
    withFileTypes: true,
  })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) walk(rel, out);
    else if (entry.name === 'route.ts') out.push(rel);
  }
  return out;
}

const ROUTES = walk(BASE).sort();

const code = (file: string): string =>
  fs
    .readFileSync(path.join(process.cwd(), file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const request = (
  url: string,
  init?: ConstructorParameters<typeof NextRequest>[1]
) => new NextRequest(`http://localhost${url}`, init);

const context = (ref: string) => ({ params: Promise.resolve({ ref }) });

const calls = {
  summary: () => getSummary(),
  cases: () => getCases(request('/api/admin/user-ban/cases')),
  case: () => getCase(request('/x'), context('BC-ABC123')),
  seen: () => postSeen(request('/x', { method: 'POST' }), context('BC-ABC123')),
  signups: () => getSignups(request('/api/admin/user-ban/signups')),
  blockList: () => getBlockList(request('/api/admin/user-ban/blocklist')),
  watchlist: () => getWatchlist(request('/api/admin/user-ban/watchlist')),
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockSummary.mockResolvedValue({
    unseen: 1,
    active: 2,
    terminated: 0,
    appealsPending: 0,
  });
  mockList.mockResolvedValue({ cases: [], total: 0 });
  mockDetail.mockResolvedValue({ case: { ref: 'BC-ABC123' } });
  mockSignups.mockResolvedValue({ signups: [], total: 0 });
  mockBlockList.mockResolvedValue({ cases: [], total: 0 });
  mockWatchlist.mockResolvedValue({ accounts: [], total: 0 });
  mockToken.mockResolvedValue('session-token');
  mockCall.mockResolvedValue({ status: 200, body: { caseRef: 'BC-ABC123' } });
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('the route set', () => {
  /** Every route of the console and the methods it has (sections 5.2 to 5.4, UB-5c, UB-6a). */
  const METHODS: Record<string, string[]> = {
    blocklist: ['GET'],
    'blocklist/[id]/remove': ['POST'],
    signups: ['GET'],
    'signups/[ref]/allow': ['POST'],
    'cases/[ref]/billing-pause': ['POST'],
    'cases/[ref]/block-candidates': ['GET'],
    'cases/[ref]/billing-resume': ['POST'],
    'cases/[ref]/cancel-termination': ['POST'],
    'cases/[ref]/keep-suspended': ['POST'],
    'cases/[ref]/note': ['POST'],
    'cases/[ref]/resync': ['POST'],
    'cases/[ref]': ['GET'],
    'cases/[ref]/seen': ['POST'],
    'cases/[ref]/terminate': ['POST'],
    'cases/[ref]/unban': ['POST'],
    'cases/[ref]/undo-terminate': ['POST'],
    cases: ['GET'],
    'kill-switch': ['GET', 'POST'],
    'manual-ban': ['GET', 'POST'],
    settings: ['GET', 'PUT'],
    'step-up': ['POST'],
    summary: ['GET'],
    watchlist: ['GET'],
    'watchlist/[userId]/review': ['POST'],
  };
  const nameOf = (file: string) =>
    file.slice(BASE.length + 1, -'/route.ts'.length);

  it('is the routes of sections 5.2 to 5.4', () => {
    expect(ROUTES.map(nameOf).sort()).toEqual(Object.keys(METHODS).sort());
  });

  it.each(ROUTES)(
    '%s calls requireAdmin() before anything else and answers no-store',
    (file) => {
      const source = code(file);
      const handlers = source.split('export async function').slice(1);
      expect(handlers.length).toBeGreaterThan(0);
      for (const handler of handlers) {
        expect(handler).toMatch(
          /\{\s*try \{\s*(const session = )?await requireAdmin\(\);/
        );
      }
      expect(source).not.toMatch(/NextResponse\.json\(/);
      expect(source).not.toMatch(/getServerSession/);
      // a case is changed by operation-service, never from here (order UB3-2)
      expect(source).not.toMatch(
        /\.(update|updateMany|create|createMany|delete|deleteMany|upsert|\$transaction)\(/
      );
    }
  );

  it('has no other methods', () => {
    for (const file of ROUTES) {
      const found = [
        ...code(file).matchAll(/export async function (\w+)\b/g),
      ].map((match) => match[1]);
      expect([nameOf(file), found.sort()]).toEqual([
        nameOf(file),
        METHODS[nameOf(file)],
      ]);
    }
  });
});

describe('a caller who is not a confirmed admin gets nothing', () => {
  it.each([
    ['signed out', new AuthError('Sign in', 'UNAUTHORIZED', 401), 401],
    ['not an admin', new AuthError('No', 'ADMIN_REQUIRED', 403), 403],
    ['no 2FA', new AuthError('No', 'ADMIN_2FA_REQUIRED', 403), 403],
    ['no second factor', new AuthError('No', 'ADMIN_MFA_REQUIRED', 403), 403],
  ] as const)('%s', async (_name, error, status) => {
    mockRequireAdmin.mockRejectedValue(error);
    for (const call of Object.values(calls)) {
      const response = await call();
      expect(response.status).toBe(status);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({
        error: error.message,
        code: error.code,
      });
    }
    expect(mockSummary).not.toHaveBeenCalled();
    expect(mockList).not.toHaveBeenCalled();
    expect(mockDetail).not.toHaveBeenCalled();
    expect(mockSignups).not.toHaveBeenCalled();
    expect(mockBlockList).not.toHaveBeenCalled();
    expect(mockCall).not.toHaveBeenCalled();
  });
});

describe.each([
  ['signups', getSignups, mockSignups],
  ['blocklist', getBlockList, mockBlockList],
] as const)('GET %s', (name, get, read) => {
  const call = (query: string) =>
    get(request(`/api/admin/user-ban/${name}${query}`));

  it('answers the first page, and a trimmed search, no-store', async () => {
    const response = await call('');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(read).toHaveBeenLastCalledWith({ page: 1 });

    await call('?q=%20AB12%20&page=3');
    expect(read).toHaveBeenLastCalledWith({ q: 'AB12', page: 3 });
  });

  it.each(['?page=0', '?page=abc', `?q=${'x'.repeat(101)}`])(
    'refuses %s',
    async (query) => {
      expect((await call(query)).status).toBe(400);
      expect(read).not.toHaveBeenCalled();
    }
  );
});

describe('GET summary', () => {
  it('answers the counts, no-store', async () => {
    const response = await calls.summary();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      unseen: 1,
      active: 2,
      terminated: 0,
      appealsPending: 0,
    });
  });

  it('hides a database error', async () => {
    mockSummary.mockRejectedValue(new Error('relation does not exist'));
    const response = await calls.summary();
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('relation');
  });
});

describe('GET cases', () => {
  it('defaults to the first page of Needs review', async () => {
    await calls.cases();
    expect(mockList).toHaveBeenCalledWith({ tab: 'review', page: 1 });
  });

  it('passes the tab, search, type and page', async () => {
    await getCases(
      request(
        '/api/admin/user-ban/cases?tab=terminated&q=%20bob%20&type=PRO&page=2'
      )
    );
    expect(mockList).toHaveBeenCalledWith({
      tab: 'terminated',
      q: 'bob',
      type: 'PRO',
      page: 2,
    });
  });

  it.each([
    'tab=everything',
    'type=ADMIN',
    'page=0',
    'page=abc',
    `q=${'x'.repeat(101)}`,
  ])('refuses %s', async (query) => {
    const response = await getCases(
      request(`/api/admin/user-ban/cases?${query}`)
    );
    expect(response.status).toBe(400);
    expect(mockList).not.toHaveBeenCalled();
  });
});

describe('GET cases/[ref]', () => {
  it('answers the case', async () => {
    const response = await calls.case();
    expect(response.status).toBe(200);
    expect(mockDetail).toHaveBeenCalledWith('BC-ABC123');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('is 404 for an unknown and for a malformed reference', async () => {
    mockDetail.mockResolvedValue(null);
    expect((await calls.case()).status).toBe(404);

    mockDetail.mockClear();
    const response = await getCase(request('/x'), context('../../etc'));
    expect(response.status).toBe(404);
    expect(mockDetail).not.toHaveBeenCalled();
  });

  it('does not mark the case seen', async () => {
    await calls.case();
    expect(mockCall).not.toHaveBeenCalled();
  });
});

describe('POST cases/[ref]/seen', () => {
  it('forwards the reference to operation-service with the admin session', async () => {
    const response = await calls.seen();
    expect(response.status).toBe(200);
    expect(mockCall).toHaveBeenCalledWith(
      '/internal/user-ban/seen',
      'session-token',
      { method: 'POST', body: JSON.stringify({ caseRef: 'BC-ABC123' }) }
    );
    expect(await response.json()).toEqual({ caseRef: 'BC-ABC123' });
  });

  it('refuses a malformed reference without calling', async () => {
    const response = await postSeen(
      request('/x', { method: 'POST' }),
      context('nope')
    );
    expect(response.status).toBe(404);
    expect(mockCall).not.toHaveBeenCalled();
  });

  it('is 401 without a session token', async () => {
    mockToken.mockResolvedValue(null);
    expect((await calls.seen()).status).toBe(401);
    expect(mockCall).not.toHaveBeenCalled();
  });

  it.each([
    [403, { error: 'ADMIN_MFA_REQUIRED', message: 'No' }, 403],
    [404, { error: 'CASE_NOT_FOUND', message: 'No such case' }, 404],
    [504, { error: 'Gateway timeout', code: 'GATEWAY_TIMEOUT' }, 504],
    [500, { error: 'Internal', message: 'stack' }, 502],
  ])('maps a %i from the service', async (status, body, expected) => {
    mockCall.mockRejectedValue(new OperationServiceError(status, body));
    const response = await calls.seen();
    expect(response.status).toBe(expected);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const answer = await response.json();
    if (expected < 500) expect(answer.code).toBe(body.error);
    expect(JSON.stringify(answer)).not.toContain('stack');
  });
});
