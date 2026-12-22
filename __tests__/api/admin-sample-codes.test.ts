/**
 * @jest-environment node
 */

/**
 * The `/api/admin/sample-codes/**` routes (M1): admin only, checked before any database access,
 * never cached, strict input, errors that never echo a code. A source scan holds every current
 * and future route file of the feature to the same guard.
 */

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));

/** Any access to the database at all is recorded. */
const mockTouched: string[] = [];
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: new Proxy(
    {},
    {
      get: (_target, property) => {
        mockTouched.push(String(property));
        throw new Error('database touched');
      },
    }
  ),
}));

const mockIssue = jest.fn();
jest.mock('@/lib/sample-code/issue', () => ({
  __esModule: true,
  issueSampleBatch: (...a: unknown[]) => mockIssue(...a),
}));

const mockOps = {
  listBatches: jest.fn(),
  searchCodes: jest.fn(),
  listHolders: jest.fn(),
  exportBatchCsv: jest.fn(),
  revokeSampleCode: jest.fn(),
  revokeUnusedInBatch: jest.fn(),
  markHandedOut: jest.fn(),
};
jest.mock('@/lib/sample-code/admin-ops', () => ({
  __esModule: true,
  listBatches: (...a: unknown[]) => mockOps.listBatches(...a),
  searchCodes: (...a: unknown[]) => mockOps.searchCodes(...a),
  listHolders: (...a: unknown[]) => mockOps.listHolders(...a),
  exportBatchCsv: (...a: unknown[]) => mockOps.exportBatchCsv(...a),
  revokeSampleCode: (...a: unknown[]) => mockOps.revokeSampleCode(...a),
  revokeUnusedInBatch: (...a: unknown[]) => mockOps.revokeUnusedInBatch(...a),
  markHandedOut: (...a: unknown[]) => mockOps.markHandedOut(...a),
}));

import { NextRequest, type NextResponse } from 'next/server';

import { GET as searchRoute } from '@/app/api/admin/sample-codes/route';
import { PATCH as handOutRoute } from '@/app/api/admin/sample-codes/[id]/route';
import { POST as revokeRoute } from '@/app/api/admin/sample-codes/[id]/revoke/route';
import {
  GET as batchesRoute,
  POST as issueRoute,
} from '@/app/api/admin/sample-codes/batches/route';
import { GET as exportRoute } from '@/app/api/admin/sample-codes/batches/[id]/export/route';
import { POST as revokeUnusedRoute } from '@/app/api/admin/sample-codes/batches/[id]/revoke-unused/route';
import { GET as holdersRoute } from '@/app/api/admin/sample-codes/holders/route';
import { AuthError } from '@/lib/auth/errors';

const CODE = 'FREE-TON-ABCDEFGHJK';
const params = (id = 'x-1') => ({ params: Promise.resolve({ id }) });

function request(url: string, method = 'GET', body?: unknown): NextRequest {
  return new NextRequest(`https://app.example.com${url}`, {
    method,
    ...(body !== undefined && {
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.9',
      },
    }),
  });
}

const REASON = 'leaked in a group chat';

/** Every handler with a request it would accept. */
const CALLS: Array<[string, () => Promise<NextResponse>]> = [
  ['GET codes', () => searchRoute(request('/api/admin/sample-codes'))],
  ['GET holders', () => holdersRoute()],
  [
    'GET batches',
    () => batchesRoute(request('/api/admin/sample-codes/batches')),
  ],
  [
    'POST batches',
    () =>
      issueRoute(
        request('/api/admin/sample-codes/batches', 'POST', {
          holderType: 'ADMIN',
          count: 5,
        })
      ),
  ],
  [
    'GET export',
    () => exportRoute(request('/api/admin/sample-codes/x/export'), params()),
  ],
  [
    'POST revoke',
    () =>
      revokeRoute(
        request('/api/admin/sample-codes/x/revoke', 'POST', { reason: REASON }),
        params()
      ),
  ],
  [
    'POST revoke-unused',
    () =>
      revokeUnusedRoute(
        request('/api/admin/sample-codes/x/revoke-unused', 'POST', {
          reason: REASON,
        }),
        params()
      ),
  ],
  [
    'PATCH handed out',
    () =>
      handOutRoute(
        request('/api/admin/sample-codes/x', 'PATCH', { note: 'meetup' }),
        params()
      ),
  ],
];

beforeEach(() => {
  jest.clearAllMocks();
  mockTouched.length = 0;
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockIssue.mockResolvedValue({ id: 'batch-1' });
  mockOps.listBatches.mockResolvedValue({ batches: [] });
  mockOps.searchCodes.mockResolvedValue({ codes: [] });
  mockOps.listHolders.mockResolvedValue({ holders: [] });
  mockOps.exportBatchCsv.mockResolvedValue({
    filename: 'FS-1.csv',
    csv: 'a\r\n',
  });
  mockOps.revokeSampleCode.mockResolvedValue({ id: 'x-1' });
  mockOps.revokeUnusedInBatch.mockResolvedValue({ revoked: 0 });
  mockOps.markHandedOut.mockResolvedValue({ id: 'x-1' });
});

describe.each(CALLS)('%s', (_name, call) => {
  it.each([
    [new AuthError('Authentication required', 'UNAUTHORIZED', 401), 401],
    [new AuthError('Admin access required', 'FORBIDDEN', 403), 403],
  ])(
    'refuses without an admin (%s), touching nothing',
    async (error, status) => {
      mockRequireAdmin.mockRejectedValue(error);
      const response = await call();
      expect(response.status).toBe(status);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(mockTouched).toEqual([]);
      expect(mockIssue).not.toHaveBeenCalled();
      for (const op of Object.values(mockOps)) {
        expect(op).not.toHaveBeenCalled();
      }
    }
  );

  it('answers an admin with no-store', async () => {
    const response = await call();
    expect(response.status).toBeLessThan(300);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});

describe('issue', () => {
  it('answers 201 and passes the admin id and client address', async () => {
    const response = await issueRoute(
      request('/api/admin/sample-codes/batches', 'POST', {
        holderType: 'RESELLER',
        resellerId: 'res-1',
        count: 5,
        ttlDays: 30,
        campaign: ' TikTok-Dec ',
        note: '',
      })
    );
    expect(response.status).toBe(201);
    expect(mockIssue).toHaveBeenCalledWith(
      {
        holderType: 'RESELLER',
        resellerId: 'res-1',
        count: 5,
        ttlDays: 30,
        campaign: 'TikTok-Dec',
        note: undefined,
      },
      'admin-1',
      '203.0.113.9'
    );
  });

  it.each([
    ['a reseller holder without an id', { holderType: 'RESELLER', count: 1 }],
    [
      'an admin holder with a reseller id',
      { holderType: 'ADMIN', resellerId: 'res-1', count: 1 },
    ],
    ['no codes', { holderType: 'ADMIN', count: 0 }],
    ['more than any batch may hold', { holderType: 'ADMIN', count: 501 }],
    ['a short expiry', { holderType: 'ADMIN', count: 1, ttlDays: 6 }],
    ['a long expiry', { holderType: 'ADMIN', count: 1, ttlDays: 366 }],
    ['an unknown field', { holderType: 'ADMIN', count: 1, trialDays: 30 }],
  ])('refuses %s', async (_label, body) => {
    const response = await issueRoute(
      request('/api/admin/sample-codes/batches', 'POST', body)
    );
    expect(response.status).toBe(400);
    expect(mockIssue).not.toHaveBeenCalled();
  });

  it('refuses a body that is not JSON', async () => {
    const response = await issueRoute(
      request('/api/admin/sample-codes/batches', 'POST', '{')
    );
    expect(response.status).toBe(400);
  });
});

describe('revoke and hand out', () => {
  it('asks for a reason of at least 10 characters', async () => {
    for (const route of [revokeRoute, revokeUnusedRoute]) {
      const response = await route(
        request('/api/admin/sample-codes/x/revoke', 'POST', {
          reason: 'short',
        }),
        params()
      );
      expect(response.status).toBe(400);
    }
    expect(mockOps.revokeSampleCode).not.toHaveBeenCalled();
    expect(mockOps.revokeUnusedInBatch).not.toHaveBeenCalled();
  });

  it('keeps the hand-out note short and takes no other field', async () => {
    for (const body of [{ note: 'x'.repeat(81) }, { status: 'ACTIVE' }]) {
      const response = await handOutRoute(
        request('/api/admin/sample-codes/x', 'PATCH', body),
        params()
      );
      expect(response.status).toBe(400);
    }
    expect(mockOps.markHandedOut).not.toHaveBeenCalled();
  });
});

describe('search and export', () => {
  it('passes the filters and pages at most 50 rows', async () => {
    await searchRoute(
      request(
        '/api/admin/sample-codes?status=EXPIRED&last4=ghjk&mine=1&resellerId=&page=2&pageSize=500'
      )
    );
    expect(mockOps.searchCodes).toHaveBeenCalledWith(
      { status: 'EXPIRED', last4: 'GHJK', mine: '1' },
      'admin-1',
      { page: 2, pageSize: 50 }
    );
  });

  it.each(['status=DELETED', 'last4=ab', 'holderType=USER'])(
    'refuses the query %s',
    async (query) => {
      const response = await searchRoute(
        request(`/api/admin/sample-codes?${query}`)
      );
      expect(response.status).toBe(400);
      expect(mockOps.searchCodes).not.toHaveBeenCalled();
    }
  );

  it('sends the CSV as a download that is never cached', async () => {
    const response = await exportRoute(
      request('/api/admin/sample-codes/batches/b/export'),
      params('b')
    );
    expect(response.headers.get('content-type')).toBe(
      'text/csv; charset=utf-8'
    );
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="FS-1.csv"'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('a\r\n');
    expect(mockOps.exportBatchCsv).toHaveBeenCalledWith('b', 'admin-1', null);
  });
});

describe('errors', () => {
  it('neither echoes nor logs a code that an error message carries', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    mockIssue.mockRejectedValue(
      new Error(`Invalid createMany: { code: "${CODE}" }`)
    );

    const response = await issueRoute(
      request('/api/admin/sample-codes/batches', 'POST', {
        holderType: 'ADMIN',
        count: 1,
      })
    );

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(CODE);
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(CODE);
    log.mockRestore();
  });
});

describe('source guard over every free-sample route', () => {
  const ROOTS = [
    'app/api/admin/sample-codes',
    'app/api/admin/settings/sample-codes',
  ];

  function routeFiles(dir: string): string[] {
    return readdirSync(join(process.cwd(), dir), {
      withFileTypes: true,
    }).flatMap((entry) =>
      entry.isDirectory()
        ? routeFiles(`${dir}/${entry.name}`)
        : entry.name === 'route.ts'
          ? [`${dir}/${entry.name}`]
          : []
    );
  }

  const files = ROOTS.flatMap(routeFiles);

  it('finds the eight route files', () => {
    expect(files).toHaveLength(8);
  });

  it.each(files)('%s guards every handler first', (file) => {
    const source = readFileSync(join(process.cwd(), file), 'utf8');
    const handlers = source.split(/export async function /).slice(1);
    expect(handlers.length).toBeGreaterThan(0);
    for (const handler of handlers) {
      const body = handler.slice(handler.indexOf('try {') + 'try {'.length);
      // the first statement of the try block is the admin guard
      expect(body.trimStart()).toMatch(
        /^(const session = )?await requireAdmin\(\);/
      );
    }
  });
});
