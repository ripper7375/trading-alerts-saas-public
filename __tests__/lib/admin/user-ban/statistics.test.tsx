/**
 * The Statistics tab (order UB-7d1): numbers per rule and month and the review log, from seeded
 * rows. The grouping of the signals is the database's; here its answer is given.
 */

import { render, screen, within } from '@testing-library/react';

import { BanStatisticsPanel } from '@/components/admin/user-ban/statistics';
import { getBanStatistics } from '@/lib/admin/user-ban/statistics';

const mockQueryRaw = jest.fn();
const mockReviewFindMany = jest.fn();
const mockUserFindMany = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    $queryRaw: (...a: unknown[]) => mockQueryRaw(...a),
    userBanAuditLog: {
      findMany: (...a: unknown[]) => mockReviewFindMany(...a),
    },
    user: { findMany: (...a: unknown[]) => mockUserFindMany(...a) },
  },
}));
jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: jest.fn(),
}));
jest.mock('@/lib/i18n/server-locale', () => ({
  getServerLocalePreferences: async () => ({
    timezone: 'UTC',
    dateFormat: 'YMD',
    timeFormat: '24h',
  }),
}));

const HOSTILE = '<img src=x onerror=alert(1)>';

const month = (m: string, ruleId: string, counts: Partial<object> = {}) => ({
  month: m,
  ruleId,
  signals: 4,
  accounts: 2,
  watch: 1,
  wouldBan: 1,
  ...counts,
});

const review = (
  id: string,
  day: string,
  upTo: string,
  verdict: string,
  ruleIds: string[],
  note = 'looked at it'
) => ({
  id,
  createdAt: new Date(`${day}T09:30:00.000Z`),
  actorId: 'admin-1',
  detail: {
    userId: 'user-1',
    verdict,
    ruleIds,
    upTo: `${upTo}T08:00:00.000Z`,
    note,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockQueryRaw.mockResolvedValue([
    month('2026-12', 'UB-INJ-001'),
    month('2027-01', 'UB-INJ-001', { signals: 7 }),
    month('2027-01', 'UB-AUTHZ-001'),
  ]);
  mockReviewFindMany.mockResolvedValue([
    review('r3', '2027-01-03', '2027-01-02', 'false_positive', [
      'UB-AUTHZ-001',
      'UB-INJ-001',
    ]),
    // Of a December signal, reviewed in January: counted in December.
    review('r2', '2027-01-01', '2026-12-31', 'real', ['UB-INJ-001'], HOSTILE),
    // Its signals are gone.
    review('r1', '2026-09-02', '2026-09-01', 'real', ['UB-API-001']),
    // Not a review row: left out.
    { id: 'x', createdAt: new Date(), actorId: 'admin-1', detail: {} },
  ]);
  mockUserFindMany.mockResolvedValue([
    { id: 'user-1', name: null, email: 'alice@example.com' },
    { id: 'admin-1', name: 'Ada', email: 'ada@example.com' },
  ]);
});

describe('getBanStatistics', () => {
  it('puts each review under the month of the signals it covered', async () => {
    const { rules } = await getBanStatistics(1);

    expect(
      rules.map((r) => [r.month, r.ruleId, r.signals, r.real, r.falsePositive])
    ).toEqual([
      ['2027-01', 'UB-AUTHZ-001', 4, 0, 1],
      ['2027-01', 'UB-INJ-001', 7, 0, 1],
      ['2026-12', 'UB-INJ-001', 4, 1, 0],
      ['2026-09', 'UB-API-001', 0, 1, 0],
    ]);
  });

  it('lists the reviews newest first with masked accounts', async () => {
    const stats = await getBanStatistics(1);

    expect(stats.total).toBe(3);
    expect(stats.reviews[0]).toEqual({
      id: 'r3',
      at: '2027-01-03T09:30:00.000Z',
      admin: 'Ada',
      userId: 'user-1',
      maskedEmail: 'a***@example.com',
      rules: ['UB-AUTHZ-001', 'UB-INJ-001'],
      verdict: 'false_positive',
      note: 'looked at it',
    });
    expect(JSON.stringify(stats)).not.toContain('alice@example.com');
    expect(mockReviewFindMany.mock.calls[0]![0]).toMatchObject({
      where: { caseId: null, action: 'SIGNALS_REVIEWED' },
      orderBy: { createdAt: 'desc' },
    });
  });

  it('asks for nobody when there is nothing', async () => {
    mockQueryRaw.mockResolvedValue([]);
    mockReviewFindMany.mockResolvedValue([]);

    await expect(getBanStatistics(1)).resolves.toMatchObject({
      rules: [],
      reviews: [],
      total: 0,
      totalPages: 0,
    });
    expect(mockUserFindMany).not.toHaveBeenCalled();
  });
});

describe('the Statistics tab', () => {
  it('shows both tables, with notes as text', async () => {
    render(await BanStatisticsPanel({ page: 1 }));

    const [rules, log] = screen.getAllByRole('table');
    expect(within(rules!).getAllByRole('row')).toHaveLength(5);
    expect(log).toHaveTextContent('2027-01-03 09:30');
    expect(log).toHaveTextContent('a***@example.com');
    expect(log).toHaveTextContent('False positive');
    expect(within(log!).getByText(HOSTILE).tagName).toBe('TD');
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByRole('link', { name: 'Statistics' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('says when it cannot be loaded', async () => {
    mockQueryRaw.mockRejectedValue(new Error('database is down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    render(await BanStatisticsPanel({ page: 1 }));

    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
  });
});
