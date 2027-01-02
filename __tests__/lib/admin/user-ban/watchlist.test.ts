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
const mockReviewFindMany = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    securitySignal: {
      findMany: (...a: unknown[]) => mockSignalFindMany(...a),
      groupBy: (...a: unknown[]) => mockSignalGroupBy(...a),
    },
    user: { findMany: (...a: unknown[]) => mockUserFindMany(...a) },
    userBanAuditLog: {
      findMany: (...a: unknown[]) => mockReviewFindMany(...a),
    },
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
  mockReviewFindMany.mockResolvedValue([]);
});

describe('listWatchlist', () => {
  it('asks only for attributed signals that reached a verdict or matched input', async () => {
    await listWatchlist(1);

    expect(mockSignalFindMany.mock.calls[0]![0]).toMatchObject({
      where: {
        attributable: true,
        userId: { not: null },
        OR: [
          { evidence: { path: ['verdict'], equals: 'would_ban' } },
          { evidence: { path: ['verdict'], equals: 'watch' } },
          { evidence: { path: ['matchClass'], string_contains: '.' } },
          { evidence: { path: ['attempts'], gt: 0 } },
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
        matches: [],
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

  /** A stored signal about something the account sent. */
  const matched = (
    userId: string,
    excerpt: string,
    over: {
      verdict?: string;
      score?: number;
      ruleId?: string;
      minute?: number;
    } = {}
  ) => ({
    userId,
    ruleId: over.ruleId ?? 'UB-INJ-001',
    evidence: {
      verdict: over.verdict ?? 'none',
      score: over.score ?? 40,
      field: 'body.name',
      matchClass: 'sqli.union',
      excerpt,
    },
    createdAt: at(over.minute ?? 30),
  });

  it('lists an account for matched input below the watch score', async () => {
    mockSignalFindMany.mockResolvedValue([matched('u1', "' or 1=1--")]);

    const list = await listWatchlist(1);

    expect(list.accounts[0]).toMatchObject({
      userId: 'u1',
      verdict: 'flagged',
      score: 40,
      matches: [
        {
          ruleId: 'UB-INJ-001',
          field: 'body.name',
          matchClass: 'sqli.union',
          extract: "' or 1=1--",
          at: at(30).toISOString(),
        },
      ],
    });
  });

  it('keeps the strongest verdict whatever the order', async () => {
    mockSignalFindMany.mockResolvedValue([
      matched('u1', 'a', { verdict: 'none' }),
      flagged('u1', 'watch', 55),
      matched('u1', 'b', { verdict: 'would_ban', score: 120 }),
      flagged('u1', 'watch', 60),
    ]);

    const list = await listWatchlist(1);

    expect(list.accounts[0]).toMatchObject({
      verdict: 'would_ban',
      score: 120,
    });
  });

  it('shows the five newest different matches', async () => {
    mockSignalFindMany.mockResolvedValue([
      matched('u1', 'same', { minute: 50 }),
      matched('u1', 'same', { minute: 49 }),
      ...[1, 2, 3, 4, 5, 6].map((n) =>
        matched('u1', `value ${n}`, { minute: 40 - n })
      ),
    ]);

    const list = await listWatchlist(1);

    expect(list.accounts[0]!.matches.map((m) => m.extract)).toEqual([
      'same',
      'value 1',
      'value 2',
      'value 3',
      'value 4',
    ]);
  });

  /** A record of repeated tries (order UB-6c1): nothing typed, and often below the watch score. */
  const tried = (userId: string, ruleId: string, attempts: number) => ({
    userId,
    ruleId,
    evidence: { verdict: 'none', score: 40, attempts },
    createdAt: at(30),
  });

  it('lists an account for repeated tries below the watch score, with their number', async () => {
    mockSignalFindMany.mockResolvedValue([tried('u1', 'UB-AUTH-001', 8)]);
    mockSignalGroupBy.mockResolvedValue([
      group('u1', '/api/user/password', 1, 30, 30, 'UB-AUTH-001'),
    ]);

    const list = await listWatchlist(1);

    expect(list.accounts[0]).toMatchObject({
      userId: 'u1',
      verdict: 'flagged',
      score: 40,
      rules: ['UB-AUTH-001'],
      routes: ['/api/user/password'],
      matches: [],
      attempts: { 'UB-AUTH-001': 8 },
    });
  });

  it('names the highest number of tries of each rule', async () => {
    mockSignalFindMany.mockResolvedValue([
      tried('u1', 'UB-CODE-001', 25),
      tried('u1', 'UB-CODE-001', 60),
      tried('u1', 'UB-AUTH-001', 8),
      matched('u1', 'a'),
    ]);

    const list = await listWatchlist(1);

    expect(list.accounts[0]!.attempts).toEqual({
      'UB-CODE-001': 60,
      'UB-AUTH-001': 8,
    });
  });

  it('takes control and direction characters out of what is shown', async () => {
    mockSignalFindMany.mockResolvedValue([matched('u1', 'a\u202eb')]);

    const list = await listWatchlist(1);

    expect(list.accounts[0]!.matches[0]!.extract).toBe('ab');
  });

  it('shows an account that no longer exists as having no e-mail', async () => {
    mockSignalFindMany.mockResolvedValue([flagged('gone', 'watch', 50)]);

    const list = await listWatchlist(1);

    expect(list.accounts[0]).toMatchObject({ maskedEmail: '(no e-mail)' });
  });
});

describe('listWatchlist and reviews (order UB-7d1)', () => {
  const reviewed = (userId: string, upTo: Date) => ({
    detail: {
      userId,
      verdict: 'false_positive',
      ruleIds: ['UB-AUTHZ-001'],
      upTo: upTo.toISOString(),
      note: 'an ordinary client',
    },
  });
  const signalAt = (userId: string, minute: number, score = 60) => ({
    ...flagged(userId, 'watch', score),
    createdAt: at(minute),
  });

  it('hides an account reviewed up to its newest signal', async () => {
    mockSignalFindMany.mockResolvedValue([
      signalAt('u1', 30),
      signalAt('u2', 20),
    ]);
    mockReviewFindMany.mockResolvedValue([reviewed('u1', at(30))]);

    const list = await listWatchlist(1);

    expect(list.total).toBe(1);
    expect(list.accounts.map((row) => row.userId)).toEqual(['u2']);
    expect(mockReviewFindMany.mock.calls[0]![0]).toMatchObject({
      where: { caseId: null, action: 'SIGNALS_REVIEWED' },
    });
  });

  it('brings it back with a newer signal, showing only what is newer', async () => {
    mockSignalFindMany.mockResolvedValue([
      signalAt('u1', 45, 50),
      signalAt('u1', 30, 200),
    ]);
    mockReviewFindMany.mockResolvedValue([
      reviewed('u1', at(10)),
      reviewed('u1', at(30)),
    ]);
    mockSignalGroupBy.mockResolvedValue([
      group('u1', '/api/admin/a', 1, 45, 45),
    ]);

    const list = await listWatchlist(1);

    expect(list.accounts).toEqual([
      expect.objectContaining({
        userId: 'u1',
        score: 50,
        signals: 1,
        lastAt: at(45).toISOString(),
      }),
    ]);
    expect(mockSignalGroupBy.mock.calls[0]![0].where).toEqual({
      userId: { in: ['u1'] },
      attributable: true,
      NOT: [{ userId: 'u1', createdAt: { lte: at(30) } }],
    });
  });
});
