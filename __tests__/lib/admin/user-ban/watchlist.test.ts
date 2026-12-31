/**
 * @jest-environment node
 */
/**
 * The Watchlist read (order UB-6a, section 4.5): the accounts whose stored signals reached "watch"
 * or "would ban", with which rules, how often and when. Read only.
 */

const mockSignalFindMany = jest.fn();
const mockSignalGroupBy = jest.fn();
const mockUserFindMany = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    securitySignal: {
      findMany: (...a: unknown[]) => mockSignalFindMany(...a),
      groupBy: (...a: unknown[]) => mockSignalGroupBy(...a),
    },
    user: { findMany: (...a: unknown[]) => mockUserFindMany(...a) },
  },
}));
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: jest.fn(),
}));

import { listWatchlist } from '@/lib/admin/user-ban/read';

const at = (minute: number): Date =>
  new Date(Date.UTC(2026, 11, 31, 10, minute));

const flagged = (userId: string, verdict: string, score: number) => ({
  userId,
  evidence: { verdict, score },
  createdAt: at(30),
});

const group = (
  userId: string,
  route: string,
  count: number,
  first: number,
  last: number,
  ruleId = 'UB-AUTHZ-001'
) => ({
  userId,
  ruleId,
  route,
  _count: { _all: count },
  _min: { createdAt: at(first) },
  _max: { createdAt: at(last) },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSignalFindMany.mockResolvedValue([]);
  mockSignalGroupBy.mockResolvedValue([]);
  mockUserFindMany.mockResolvedValue([]);
});

describe('listWatchlist', () => {
  it('asks only for attributed signals that reached a verdict', async () => {
    await listWatchlist(1);

    expect(mockSignalFindMany.mock.calls[0]![0]).toMatchObject({
      where: {
        attributable: true,
        userId: { not: null },
        OR: [
          { evidence: { path: ['verdict'], equals: 'would_ban' } },
          { evidence: { path: ['verdict'], equals: 'watch' } },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(mockSignalGroupBy).not.toHaveBeenCalled();
  });

  it('lists each account once, with its strongest verdict and highest score', async () => {
    mockSignalFindMany.mockResolvedValue([
      flagged('u1', 'watch', 50),
      flagged('u2', 'watch', 90),
      flagged('u1', 'would_ban', 130),
    ]);
    mockSignalGroupBy.mockResolvedValue([
      group('u1', '/api/admin/a', 3, 1, 5),
      group('u1', '/api/admin/b', 5, 0, 9),
      group('u2', '/api/admin/a', 4, 2, 4),
    ]);
    mockUserFindMany.mockResolvedValue([
      { id: 'u1', email: 'alice@example.com' },
      { id: 'u2', email: 'bob@example.com' },
    ]);

    const list = await listWatchlist(1);

    expect(list).toMatchObject({ total: 2, page: 1, totalPages: 1 });
    expect(list.accounts).toEqual([
      {
        userId: 'u1',
        maskedEmail: 'a***@example.com',
        verdict: 'would_ban',
        score: 130,
        signals: 8,
        rules: ['UB-AUTHZ-001'],
        routes: ['/api/admin/b', '/api/admin/a'],
        firstAt: at(0).toISOString(),
        lastAt: at(9).toISOString(),
      },
      expect.objectContaining({
        userId: 'u2',
        verdict: 'watch',
        score: 90,
        signals: 4,
      }),
    ]);
    expect(JSON.stringify(list)).not.toContain('alice@example.com');
  });

  it('pages the accounts and counts them all', async () => {
    mockSignalFindMany.mockResolvedValue(
      Array.from({ length: 30 }, (_, i) => flagged(`u${i}`, 'watch', 50))
    );

    const list = await listWatchlist(2);

    expect(list).toMatchObject({ total: 30, page: 2, totalPages: 2 });
    expect(list.accounts.map((a) => a.userId)).toEqual([
      'u25',
      'u26',
      'u27',
      'u28',
      'u29',
    ]);
    expect(mockSignalGroupBy.mock.calls[0]![0].where.userId.in).toHaveLength(5);
  });

  it('keeps the flagged time when the rows are gone before the count', async () => {
    mockSignalFindMany.mockResolvedValue([flagged('u1', 'watch', 50)]);

    const list = await listWatchlist(1);

    expect(list.accounts[0]).toMatchObject({
      signals: 0,
      firstAt: at(30).toISOString(),
      lastAt: at(30).toISOString(),
    });
  });

  it('shows an account that no longer exists as having no e-mail', async () => {
    mockSignalFindMany.mockResolvedValue([flagged('gone', 'watch', 50)]);

    const list = await listWatchlist(1);

    expect(list.accounts[0]).toMatchObject({ maskedEmail: '(no e-mail)' });
  });
});
