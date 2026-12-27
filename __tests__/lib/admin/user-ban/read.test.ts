/**
 * @jest-environment node
 */
/**
 * The reads behind the User Ban console (order UB-3, section 5.2): masking in the list, the three
 * tabs, search and type filters, and the gate state of a case (match / mismatch / unknown).
 */

const mockCaseFindMany = jest.fn();
const mockCaseFindUnique = jest.fn();
const mockCaseCount = jest.fn();
const mockUserFindMany = jest.fn();
const mockUserFindUnique = jest.fn();
const mockSubscriptionFindUnique = jest.fn();
const mockAffiliateFindMany = jest.fn();
const mockAffiliateFindUnique = jest.fn();
const mockResellerFindMany = jest.fn();
const mockResellerFindUnique = jest.fn();
const mockCommissionGroupBy = jest.fn();
const mockDeletionFindFirst = jest.fn();
const mockSignalFindMany = jest.fn();
const mockAuditFindMany = jest.fn();
const mockRedisExists = jest.fn();

jest.mock('server-only', () => ({}));

jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    userBanCase: {
      findMany: (...a: unknown[]) => mockCaseFindMany(...a),
      findUnique: (...a: unknown[]) => mockCaseFindUnique(...a),
      count: (...a: unknown[]) => mockCaseCount(...a),
    },
    user: {
      findMany: (...a: unknown[]) => mockUserFindMany(...a),
      findUnique: (...a: unknown[]) => mockUserFindUnique(...a),
    },
    subscription: {
      findUnique: (...a: unknown[]) => mockSubscriptionFindUnique(...a),
    },
    affiliateProfile: {
      findMany: (...a: unknown[]) => mockAffiliateFindMany(...a),
      findUnique: (...a: unknown[]) => mockAffiliateFindUnique(...a),
    },
    resellerProfile: {
      findMany: (...a: unknown[]) => mockResellerFindMany(...a),
      findUnique: (...a: unknown[]) => mockResellerFindUnique(...a),
    },
    commission: {
      groupBy: (...a: unknown[]) => mockCommissionGroupBy(...a),
    },
    accountDeletionRequest: {
      findFirst: (...a: unknown[]) => mockDeletionFindFirst(...a),
    },
    securitySignal: {
      findMany: (...a: unknown[]) => mockSignalFindMany(...a),
    },
    userBanAuditLog: {
      findMany: (...a: unknown[]) => mockAuditFindMany(...a),
    },
  },
}));

jest.mock('@/lib/redis/client', () => ({
  __esModule: true,
  getRedisClient: () => ({
    exists: (...a: unknown[]) => mockRedisExists(...a),
  }),
}));

import {
  getBanCaseDetail,
  getBanSummary,
  listBanCases,
  maskEmail,
  searchBanCandidates,
} from '@/lib/admin/user-ban/read';

const bannedAt = new Date('2026-12-25T10:04:00.000Z');

function caseRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'case-1',
    ref: 'BC-ABC123',
    userId: 'user-1',
    status: 'OPEN',
    trigger: 'MANUAL_ADMIN',
    mode: 'manual',
    ruleIds: [],
    riskScore: 0,
    summary: 'Manual ban: scraping',
    atoHint: false,
    bannedAt,
    bannedBy: 'admin-1',
    adminSeenAt: null,
    probationUntil: null,
    resolvedAt: null,
    resolvedBy: null,
    resolution: null,
    resolutionNote: null,
    undoUntil: null,
    terminationRequestedBy: null,
    terminationRequestedAt: null,
    version: 3,
    ...overrides,
  };
}

const user = {
  id: 'user-1',
  name: 'Alice',
  email: 'alice@example.com',
  tier: 'PRO',
  role: 'USER',
  accountStatus: 'BANNED',
  isActive: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

beforeEach(() => {
  jest.clearAllMocks();
  mockCaseFindMany.mockResolvedValue([]);
  mockCaseFindUnique.mockResolvedValue(caseRow());
  mockCaseCount.mockResolvedValue(0);
  mockUserFindMany.mockResolvedValue([]);
  mockUserFindUnique.mockResolvedValue(user);
  mockSubscriptionFindUnique.mockResolvedValue(null);
  mockAffiliateFindMany.mockResolvedValue([]);
  mockAffiliateFindUnique.mockResolvedValue(null);
  mockResellerFindMany.mockResolvedValue([]);
  mockResellerFindUnique.mockResolvedValue(null);
  mockCommissionGroupBy.mockResolvedValue([]);
  mockDeletionFindFirst.mockResolvedValue(null);
  mockSignalFindMany.mockResolvedValue([]);
  mockAuditFindMany.mockResolvedValue([]);
  mockRedisExists.mockResolvedValue(1);
});

describe('maskEmail', () => {
  it('keeps one letter and the domain', () => {
    expect(maskEmail('alice@example.com')).toBe('a***@example.com');
    expect(maskEmail(null)).toBe('(no e-mail)');
    expect(maskEmail(undefined)).toBe('(no e-mail)');
  });
});

describe('getBanSummary', () => {
  it('counts unseen open cases, active bans and terminated cases', async () => {
    mockCaseCount
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(1);

    await expect(getBanSummary()).resolves.toEqual({
      unseen: 2,
      active: 5,
      terminated: 1,
      appealsPending: 0,
    });
    expect(mockCaseCount.mock.calls.map((c) => c[0])).toEqual([
      {
        where: { status: { in: ['OPEN', 'APPEALED'] }, adminSeenAt: null },
      },
      { where: { status: { in: ['OPEN', 'APPEALED'] } } },
      { where: { status: { in: ['TERMINATED'] } } },
    ]);
  });
});

describe('listBanCases', () => {
  it.each([
    ['review', { status: { in: ['OPEN'] } }],
    ['active', { status: { in: ['OPEN', 'APPEALED'] } }],
    ['terminated', { status: { in: ['TERMINATED'] } }],
  ] as const)('the %s tab asks for its statuses', async (tab, where) => {
    await listBanCases({ tab, page: 1 });
    expect(mockCaseCount).toHaveBeenCalledWith({ where });
    expect(mockCaseFindMany.mock.calls[0]![0]).toMatchObject({
      where,
      orderBy: { bannedAt: 'desc' },
      skip: 0,
      take: 25,
    });
  });

  it('pages', async () => {
    mockCaseCount.mockResolvedValue(60);
    const result = await listBanCases({ tab: 'review', page: 3 });
    expect(mockCaseFindMany.mock.calls[0]![0]).toMatchObject({
      skip: 50,
      take: 25,
    });
    expect(result).toMatchObject({ total: 60, page: 3, totalPages: 3 });
  });

  it('masks the e-mail and shows the account types; no name or full address leaves', async () => {
    mockCaseCount.mockResolvedValue(1);
    mockCaseFindMany.mockResolvedValue([caseRow()]);
    mockUserFindMany.mockResolvedValue([
      { id: 'user-1', email: 'alice@example.com', tier: 'PRO' },
    ]);
    mockAffiliateFindMany.mockResolvedValue([{ userId: 'user-1' }]);
    mockResellerFindMany.mockResolvedValue([{ userId: 'user-1' }]);

    const result = await listBanCases({ tab: 'review', page: 1 });

    expect(result.cases).toEqual([
      {
        ref: 'BC-ABC123',
        status: 'OPEN',
        maskedEmail: 'a***@example.com',
        types: ['PRO', 'AFFILIATE', 'RESELLER'],
        bannedAt: bannedAt.toISOString(),
        summary: 'Manual ban: scraping',
        score: 0,
        seen: false,
        terminationRequested: false,
        undoUntil: null,
      },
    ]);
    const json = JSON.stringify(result);
    expect(json).not.toContain('alice@');
    expect(json).not.toContain('Alice');
    expect(json).not.toContain('user-1');
  });

  it('searches the reference, e-mail and name of the accounts in the tab only', async () => {
    mockCaseFindMany.mockResolvedValueOnce([
      { userId: 'user-1' },
      { userId: 'user-2' },
    ]);
    mockUserFindMany.mockResolvedValueOnce([{ id: 'user-2' }]);

    await listBanCases({ tab: 'active', q: 'bob', page: 1 });

    expect(mockUserFindMany.mock.calls[0]![0]).toEqual({
      where: {
        id: { in: ['user-1', 'user-2'] },
        OR: [
          { email: { contains: 'bob', mode: 'insensitive' } },
          { name: { contains: 'bob', mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    });
    expect(mockCaseCount).toHaveBeenCalledWith({
      where: {
        status: { in: ['OPEN', 'APPEALED'] },
        OR: [
          { ref: { contains: 'bob', mode: 'insensitive' } },
          { userId: { in: ['user-2'] } },
        ],
      },
    });
  });

  it('keeps the type filter when a reference is searched', async () => {
    mockCaseFindMany.mockResolvedValueOnce([
      { userId: 'user-1' },
      { userId: 'user-2' },
    ]);
    mockAffiliateFindMany.mockResolvedValueOnce([{ userId: 'user-2' }]);
    mockUserFindMany.mockResolvedValueOnce([]);

    await listBanCases({
      tab: 'review',
      type: 'AFFILIATE',
      q: 'BC-ABC',
      page: 1,
    });

    expect(mockCaseCount).toHaveBeenCalledWith({
      where: {
        status: { in: ['OPEN'] },
        userId: { in: ['user-2'] },
        OR: [
          { ref: { contains: 'BC-ABC', mode: 'insensitive' } },
          { userId: { in: [] } },
        ],
      },
    });
  });

  it.each([
    ['FREE', mockUserFindMany, [{ id: 'user-2' }]],
    ['PRO', mockUserFindMany, [{ id: 'user-2' }]],
    ['AFFILIATE', mockAffiliateFindMany, [{ userId: 'user-2' }]],
    ['RESELLER', mockResellerFindMany, [{ userId: 'user-2' }]],
  ] as const)(
    'the %s filter narrows to those accounts',
    async (type, finder, rows) => {
      mockCaseFindMany.mockResolvedValueOnce([
        { userId: 'user-1' },
        { userId: 'user-2' },
      ]);
      finder.mockResolvedValueOnce(rows);

      await listBanCases({ tab: 'review', type, page: 1 });

      expect(mockCaseCount).toHaveBeenCalledWith({
        where: { status: { in: ['OPEN'] }, userId: { in: ['user-2'] } },
      });
    }
  );
});

describe('getBanCaseDetail', () => {
  it('answers null for an unknown case', async () => {
    mockCaseFindUnique.mockResolvedValue(null);
    await expect(getBanCaseDetail('BC-ABC123')).resolves.toBeNull();
  });

  it('shows the user unmasked with subscription, partner records and the version', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      status: 'ACTIVE',
      planType: 'MONTHLY',
      stripeSubscriptionId: 'sub_123',
      dLocalPaymentId: null,
      billingProvider: null,
      stripeCurrentPeriodEnd: new Date('2027-01-10T00:00:00.000Z'),
      expiresAt: null,
      cancelAtPeriodEnd: false,
    });
    mockAffiliateFindUnique.mockResolvedValue({
      id: 'aff-1',
      status: 'SUSPENDED',
    });
    mockCommissionGroupBy.mockResolvedValue([
      { status: 'PENDING', _sum: { commissionAmount: '12.40' } },
      { status: 'APPROVED', _sum: { commissionAmount: '100' } },
    ]);
    mockResellerFindUnique.mockResolvedValue({
      id: 'res-1',
      status: 'SUSPENDED',
      partnerHandle: 'TON',
    });

    const detail = await getBanCaseDetail('BC-ABC123');

    expect(detail?.user).toMatchObject({
      email: 'alice@example.com',
      name: 'Alice',
      tier: 'PRO',
    });
    expect(detail?.case.version).toBe(3);
    expect(detail?.subscription).toEqual({
      status: 'ACTIVE',
      planType: 'MONTHLY',
      provider: 'STRIPE',
      renewsAt: '2027-01-10T00:00:00.000Z',
      cancelAtPeriodEnd: false,
      stripeSubscriptionId: 'sub_123',
    });
    expect(detail?.affiliate).toEqual({
      profileId: 'aff-1',
      status: 'SUSPENDED',
      pendingUsd: 12.4,
      approvedUnpaidUsd: 100,
    });
    expect(detail?.reseller).toEqual({
      profileId: 'res-1',
      status: 'SUSPENDED',
      partnerHandle: 'TON',
    });
  });

  it('never selects the deletion token or a password', async () => {
    await getBanCaseDetail('BC-ABC123');
    const deletion = mockDeletionFindFirst.mock.calls[0]![0] as {
      select: Record<string, boolean>;
      where: unknown;
    };
    expect(deletion.where).toEqual({
      userId: 'user-1',
      status: { in: ['PENDING', 'CONFIRMED'] },
    });
    expect(Object.keys(deletion.select)).not.toContain('token');
    for (const [args] of [
      ...mockUserFindUnique.mock.calls,
      ...mockUserFindMany.mock.calls,
    ]) {
      const select = (args as { select?: Record<string, boolean> }).select;
      expect(select).toBeDefined();
      expect(Object.keys(select!)).not.toContain('password');
    }
  });

  it('names the admins of the case and its audit trail, and flattens the detail', async () => {
    mockAuditFindMany.mockResolvedValue([
      {
        id: 'log-1',
        createdAt: bannedAt,
        actorType: 'ADMIN',
        actorId: 'admin-1',
        action: 'BAN_APPLIED',
        detail: { reason: 'scraping', suspended: { affiliate: false } },
      },
    ]);
    mockUserFindMany.mockResolvedValue([
      { id: 'admin-1', name: 'Ada', email: 'ada@example.com' },
    ]);

    const detail = await getBanCaseDetail('BC-ABC123');

    const ada = { id: 'admin-1', name: 'Ada', email: 'ada@example.com' };
    expect(detail?.case.bannedBy).toEqual(ada);
    expect(detail?.audit).toEqual([
      {
        id: 'log-1',
        createdAt: bannedAt.toISOString(),
        actorType: 'ADMIN',
        actor: ada,
        action: 'BAN_APPLIED',
        detail: ['reason: scraping', 'suspended: {"affiliate":false}'],
      },
    ]);
  });

  it('strips control and bidirectional characters from stored text and the name', async () => {
    // U+202E right-to-left override, U+0007 bell, U+2066 isolate
    const hostile = 'a‮b\u0007c⁦d\ne';
    mockCaseFindUnique.mockResolvedValue(
      caseRow({ summary: hostile, resolutionNote: hostile })
    );
    mockUserFindUnique.mockResolvedValue({ ...user, name: hostile });
    mockAuditFindMany.mockResolvedValue([
      {
        id: 'log-1',
        createdAt: bannedAt,
        actorType: 'ADMIN',
        actorId: 'admin-1',
        action: 'NOTE',
        detail: { text: hostile },
      },
    ]);

    const detail = await getBanCaseDetail('BC-ABC123');

    expect(detail?.case.summary).toBe('abcd\ne');
    expect(detail?.case.resolutionNote).toBe('abcd\ne');
    expect(detail?.user?.name).toBe('abcd\ne');
    expect(detail?.audit[0]?.detail).toEqual(['text: abcd\ne']);
  });

  describe('the gate state', () => {
    it.each([
      ['BANNED', 'USER', 1, 'match', true],
      ['BANNED', 'USER', 0, 'mismatch', true],
      ['TERMINATED', 'USER', 1, 'match', true],
      ['ACTIVE', 'USER', 0, 'match', false],
      ['ACTIVE', 'USER', 1, 'mismatch', false],
      // an administrator never gets a key
      ['BANNED', 'ADMIN', 0, 'match', false],
    ])(
      '%s %s with %d keys is %s',
      async (accountStatus, role, keys, state, shouldBeClosed) => {
        mockUserFindUnique.mockResolvedValue({ ...user, accountStatus, role });
        mockRedisExists.mockResolvedValue(keys);

        const detail = await getBanCaseDetail('BC-ABC123');

        expect(mockRedisExists).toHaveBeenCalledWith('ub:ban:user-1');
        expect(detail?.gate).toEqual({ state, shouldBeClosed });
      }
    );

    it('is unknown when Redis refuses', async () => {
      mockRedisExists.mockRejectedValue(new Error('ECONNREFUSED'));
      const detail = await getBanCaseDetail('BC-ABC123');
      expect(detail?.gate).toEqual({ state: 'unknown', shouldBeClosed: true });
    });

    it('is unknown when Redis does not answer in a second', async () => {
      jest.useFakeTimers();
      try {
        mockRedisExists.mockReturnValue(new Promise(() => undefined));
        const pending = getBanCaseDetail('BC-ABC123');
        await jest.advanceTimersByTimeAsync(1_500);
        await expect(pending).resolves.toMatchObject({
          gate: { state: 'unknown' },
        });
      } finally {
        jest.useRealTimers();
      }
    });
  });
});

describe('searchBanCandidates', () => {
  const found = (id: string, extra: Record<string, unknown> = {}) => ({
    id,
    email: `${id}@example.com`,
    name: null,
    tier: 'FREE',
    role: 'USER',
    accountStatus: 'ACTIVE',
    ...extra,
  });

  it('matches name or e-mail with an explicit select and a limit', async () => {
    await expect(searchBanCandidates('ali')).resolves.toEqual([]);
    const contains = { contains: 'ali', mode: 'insensitive' };
    expect(mockUserFindMany).toHaveBeenCalledWith({
      where: { OR: [{ email: contains }, { name: contains }] },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        email: true,
        name: true,
        tier: true,
        role: true,
        accountStatus: true,
      },
    });
    expect(mockAffiliateFindMany).not.toHaveBeenCalled();
  });

  it('says why an account cannot be banned by hand', async () => {
    mockUserFindMany.mockResolvedValue([
      found('plain'),
      found('boss', { role: 'ADMIN' }),
      found('aff'),
      found('res'),
      found('both'),
      found('gone', { accountStatus: 'BANNED' }),
      found('closed', { accountStatus: 'TERMINATED' }),
    ]);
    mockAffiliateFindMany.mockResolvedValue([
      { userId: 'aff' },
      { userId: 'both' },
      { userId: 'gone' },
    ]);
    mockResellerFindMany.mockResolvedValue([
      { userId: 'res' },
      { userId: 'both' },
    ]);

    const result = await searchBanCandidates('a');

    expect(result.map((user) => [user.id, user.blocked])).toEqual([
      ['plain', null],
      ['boss', 'ADMIN'],
      ['aff', null],
      ['res', 'PARTNER'],
      ['both', 'PARTNER'],
      ['gone', 'BANNED'],
      ['closed', 'TERMINATED'],
    ]);
    // the role stays on the server
    expect(JSON.stringify(result)).not.toContain('role');
  });

  it('strips control and bidirectional characters from a name', async () => {
    mockUserFindMany.mockResolvedValue([
      found('plain', { name: 'Eve\u202Egnp.exe' }),
    ]);
    const [user_] = await searchBanCandidates('eve');
    expect(user_!.name).toBe('Evegnp.exe');
  });
});
