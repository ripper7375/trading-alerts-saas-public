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
const mockAppealFindMany = jest.fn();
const mockAppealFindUnique = jest.fn();
const mockAppealCount = jest.fn();
const mockConfigFindUnique = jest.fn();
const mockEventCount = jest.fn();
const mockEventFindMany = jest.fn();
const mockEntryGroupBy = jest.fn();
const mockEntryFindMany = jest.fn();
const mockLinkFindMany = jest.fn();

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
    systemConfig: {
      findUnique: (...a: unknown[]) => mockConfigFindUnique(...a),
    },
    signupBlockEvent: {
      count: (...a: unknown[]) => mockEventCount(...a),
      findMany: (...a: unknown[]) => mockEventFindMany(...a),
    },
    blockedIdentity: {
      groupBy: (...a: unknown[]) => mockEntryGroupBy(...a),
      findMany: (...a: unknown[]) => mockEntryFindMany(...a),
    },
    deviceUserLink: {
      findMany: (...a: unknown[]) => mockLinkFindMany(...a),
    },
    userBanAppeal: {
      findMany: (...a: unknown[]) => mockAppealFindMany(...a),
      findUnique: (...a: unknown[]) => mockAppealFindUnique(...a),
      count: (...a: unknown[]) => mockAppealCount(...a),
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
  listBlockList,
  listSignupEvents,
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
  mockAppealFindMany.mockResolvedValue([]);
  mockAppealFindUnique.mockResolvedValue(null);
  mockAppealCount.mockResolvedValue(0);
  mockConfigFindUnique.mockResolvedValue(null);
  mockEventCount.mockResolvedValue(0);
  mockEventFindMany.mockResolvedValue([]);
  mockEntryGroupBy.mockResolvedValue([]);
  mockEntryFindMany.mockResolvedValue([]);
  mockLinkFindMany.mockResolvedValue([]);
});

describe('maskEmail', () => {
  it('keeps one letter and the domain', () => {
    expect(maskEmail('alice@example.com')).toBe('a***@example.com');
    expect(maskEmail(null)).toBe('(no e-mail)');
    expect(maskEmail(undefined)).toBe('(no e-mail)');
  });
});

describe('getBanSummary', () => {
  it('counts unseen open cases, active bans, terminated cases and waiting appeals', async () => {
    mockCaseCount
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(5)
      .mockResolvedValueOnce(1);
    mockAppealCount.mockResolvedValue(3);

    await expect(getBanSummary()).resolves.toEqual({
      unseen: 2,
      active: 5,
      terminated: 1,
      appealsPending: 3,
    });
    // An appealed case is counted by its waiting appeal only, never as unseen too.
    expect(mockCaseCount.mock.calls.map((c) => c[0])).toEqual([
      { where: { status: { in: ['OPEN'] }, adminSeenAt: null } },
      { where: { status: { in: ['OPEN', 'APPEALED'] } } },
      { where: { status: { in: ['TERMINATED'] } } },
    ]);
    // A kept case stays APPEALED, so appeals are counted by their own status.
    expect(mockAppealCount).toHaveBeenCalledWith({
      where: { status: 'PENDING' },
    });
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

describe('the Appeals tab', () => {
  const sent = (hour: number) => new Date(Date.UTC(2026, 11, 26, hour));
  /** `count` waiting appeals, the oldest first, and their cases in another order. */
  function waiting(count: number) {
    const ids = Array.from({ length: count }, (_, i) => i + 1);
    mockAppealFindMany.mockResolvedValue(
      ids.map((i) => ({ caseId: `case-${i}`, submittedAt: sent(i % 24) }))
    );
    mockCaseFindMany.mockResolvedValue(
      [...ids]
        .reverse()
        .map((i) =>
          caseRow({ id: `case-${i}`, ref: `BC-${i}`, status: 'APPEALED' })
        )
    );
  }

  it('lists the cases of waiting appeals, the oldest appeal first', async () => {
    waiting(2);

    const result = await listBanCases({ tab: 'appeals', page: 1 });

    expect(mockAppealFindMany).toHaveBeenCalledWith({
      where: { status: 'PENDING' },
      orderBy: { submittedAt: 'asc' },
      select: { caseId: true, submittedAt: true },
    });
    expect(mockCaseFindMany.mock.calls[0]![0]).toMatchObject({
      where: {
        status: { in: ['APPEALED'] },
        id: { in: ['case-1', 'case-2'] },
      },
    });
    expect(result.cases.map((row) => [row.ref, row.appealSubmittedAt])).toEqual(
      [
        ['BC-1', sent(1).toISOString()],
        ['BC-2', sent(2).toISOString()],
      ]
    );
    expect(result).toMatchObject({ total: 2, totalPages: 1 });
  });

  it('pages in the order of the appeals', async () => {
    waiting(27);

    const result = await listBanCases({ tab: 'appeals', page: 2 });

    expect(result.cases.map((row) => row.ref)).toEqual(['BC-26', 'BC-27']);
    expect(result).toMatchObject({ total: 27, page: 2, totalPages: 2 });
  });

  it('keeps the search and type filters', async () => {
    mockAppealFindMany.mockResolvedValue([
      { caseId: 'case-1', submittedAt: sent(1) },
    ]);
    mockCaseFindMany.mockResolvedValueOnce([{ userId: 'user-1' }]);
    mockAffiliateFindMany.mockResolvedValueOnce([{ userId: 'user-1' }]);

    await listBanCases({ tab: 'appeals', type: 'AFFILIATE', page: 1 });

    expect(mockCaseFindMany.mock.calls[1]![0]).toMatchObject({
      where: {
        status: { in: ['APPEALED'] },
        userId: { in: ['user-1'] },
        id: { in: ['case-1'] },
      },
    });
  });

  it.each([
    [null, 72],
    [{ value: '24' }, 24],
    [{ value: 'soon' }, 72],
  ])('gives the review target of the setting %j', async (row, hours) => {
    mockConfigFindUnique.mockResolvedValue(row);

    const result = await listBanCases({ tab: 'appeals', page: 1 });

    expect(result.appealTargetHours).toBe(hours);
    expect(mockConfigFindUnique).toHaveBeenCalledWith({
      where: { key: 'user_ban.sla.appeal_hours' },
      select: { value: true },
    });
  });

  it('reads no appeal text for the list', async () => {
    waiting(1);
    await listBanCases({ tab: 'appeals', page: 1 });
    expect(mockAppealFindMany.mock.calls[0]![0].select).not.toHaveProperty(
      'message'
    );
  });
});

describe('the appeal of a case', () => {
  const appeal = {
    status: 'PENDING',
    message: 'I did nothing wrong. Please look again.',
    addendum: null,
    locale: 'th',
    submittedAt: new Date('2026-12-27T01:00:00.000Z'),
    reviewedAt: null,
    reviewedBy: null,
  };

  it('is null while none was sent', async () => {
    const detail = await getBanCaseDetail('BC-ABC123');
    expect(detail?.appeal).toBeNull();
    expect(mockAppealFindUnique.mock.calls[0]![0]).toMatchObject({
      where: { caseId: 'case-1' },
    });
  });

  it('is given with its language and time', async () => {
    mockAppealFindUnique.mockResolvedValue(appeal);

    const detail = await getBanCaseDetail('BC-ABC123');

    expect(detail?.appeal).toEqual({
      ...appeal,
      submittedAt: '2026-12-27T01:00:00.000Z',
    });
  });

  it('names who answered it, and is cleaned like other stored text', async () => {
    mockAppealFindUnique.mockResolvedValue({
      ...appeal,
      status: 'REVIEWED',
      message: 'a\u202Eb\u0007c\nd',
      addendum: 'e\u2066f',
      reviewedAt: new Date('2026-12-28T01:00:00.000Z'),
      reviewedBy: 'admin-2',
    });
    mockUserFindMany.mockResolvedValue([
      { id: 'admin-2', name: 'Bea', email: 'bea@example.com' },
    ]);

    const detail = await getBanCaseDetail('BC-ABC123');

    expect(detail?.appeal).toMatchObject({
      status: 'REVIEWED',
      message: 'abc\nd',
      addendum: 'ef',
      reviewedAt: '2026-12-28T01:00:00.000Z',
      reviewedBy: { id: 'admin-2', name: 'Bea', email: 'bea@example.com' },
    });
  });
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
    expect(detail?.billing).toBeNull();
    expect(detail?.terminateBilling).toBe('automatic');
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
      found('gone', { accountStatus: 'BANNED' }),
      found('closed', { accountStatus: 'TERMINATED' }),
    ]);

    const result = await searchBanCandidates('a');

    expect(result.map((user) => [user.id, user.blocked])).toEqual([
      ['plain', null],
      ['boss', 'ADMIN'],
      ['gone', 'BANNED'],
      ['closed', 'TERMINATED'],
    ]);
    // a partner is banned like anyone, so no profile is read
    expect(mockAffiliateFindMany).not.toHaveBeenCalled();
    expect(mockResellerFindMany).not.toHaveBeenCalled();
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

// UB-5c
const signupEvent = (over: Record<string, unknown> = {}) => ({
  ref: 'SB-ABC123',
  createdAt: new Date('2026-12-30T08:00:00.000Z'),
  decision: 'BLOCK',
  score: 100,
  provider: 'google',
  caseIds: ['case-2', 'case-1'],
  status: 'OPEN',
  ...over,
});

describe('listSignupEvents', () => {
  beforeEach(() => {
    mockCaseFindMany.mockResolvedValue([
      { id: 'case-1', ref: 'BC-AAAAAA' },
      { id: 'case-2', ref: 'BC-BBBBBB' },
    ]);
    mockEventCount.mockResolvedValue(26);
  });

  it('lists them newest first with the matched cases, strongest first', async () => {
    mockEventFindMany.mockResolvedValue([signupEvent()]);

    await expect(listSignupEvents({ page: 2 })).resolves.toEqual({
      signups: [
        {
          ref: 'SB-ABC123',
          createdAt: '2026-12-30T08:00:00.000Z',
          decision: 'BLOCK',
          score: 100,
          provider: 'google',
          cases: ['BC-BBBBBB', 'BC-AAAAAA'],
          status: 'OPEN',
          canAllow: true,
        },
      ],
      total: 26,
      page: 2,
      pageSize: 25,
      totalPages: 2,
    });
    expect(mockEventFindMany.mock.calls[0]![0]).toMatchObject({
      where: {},
      orderBy: { createdAt: 'desc' },
      skip: 25,
      take: 25,
    });
  });

  it('never reads a hash', async () => {
    await listSignupEvents({ page: 1 });

    const { select } = mockEventFindMany.mock.calls[0]![0] as {
      select: Record<string, boolean>;
    };
    expect(Object.keys(select).join(' ')).not.toMatch(/hash|kid|userId/i);
  });

  it('searches by the reference the person quotes', async () => {
    await listSignupEvents({ q: 'sb-abc', page: 1 });

    const where = { ref: { contains: 'sb-abc', mode: 'insensitive' } };
    expect(mockEventCount).toHaveBeenCalledWith({ where });
    expect(mockEventFindMany.mock.calls[0]![0]).toMatchObject({ where });
  });

  it.each([
    ['a review, which went through', { decision: 'REVIEW' }],
    ['an allowed one', { status: 'ALLOWED' }],
    ['a dismissed one', { status: 'DISMISSED' }],
  ])('offers no allowance for %s', async (_name, over) => {
    mockEventFindMany.mockResolvedValue([signupEvent(over)]);

    const { signups } = await listSignupEvents({ page: 1 });

    expect(signups[0]!.canAllow).toBe(false);
  });
});

const listEntry = (over: Record<string, unknown> = {}) => ({
  id: 'entry-1',
  caseId: 'case-1',
  kind: 'DEVICE_ID',
  createdAt: new Date('2026-12-20T00:00:00.000Z'),
  expiresAt: null,
  shared: false,
  ...over,
});

describe('listBlockList', () => {
  beforeEach(() => {
    mockEntryGroupBy.mockResolvedValue([
      { caseId: 'case-2' },
      { caseId: 'case-1' },
    ]);
    // The first call counts the cases, the second reads the page's entries.
    mockEntryFindMany
      .mockResolvedValueOnce([{ caseId: 'case-1' }, { caseId: 'case-2' }])
      .mockResolvedValueOnce([
        listEntry(),
        listEntry({
          id: 'entry-2',
          caseId: 'case-2',
          kind: 'IP',
          expiresAt: new Date('2027-12-20T00:00:00.000Z'),
          shared: true,
        }),
      ]);
    mockCaseFindMany.mockResolvedValue([{ id: 'case-1', ref: 'BC-AAAAAA' }]);
  });

  it('groups the live entries by case, the newest case first', async () => {
    await expect(listBlockList({ page: 1 })).resolves.toEqual({
      cases: [
        {
          caseRef: null,
          entries: [
            {
              id: 'entry-2',
              kind: 'IP',
              createdAt: '2026-12-20T00:00:00.000Z',
              expiresAt: '2027-12-20T00:00:00.000Z',
              shared: true,
            },
          ],
        },
        {
          caseRef: 'BC-AAAAAA',
          entries: [
            {
              id: 'entry-1',
              kind: 'DEVICE_ID',
              createdAt: '2026-12-20T00:00:00.000Z',
              expiresAt: null,
              shared: false,
            },
          ],
        },
      ],
      total: 2,
      page: 1,
      pageSize: 25,
      totalPages: 1,
    });
  });

  it('reads only entries in force, and never the value', async () => {
    await listBlockList({ page: 1 });

    const [args] = mockEntryFindMany.mock.calls[1]! as [
      { where: Record<string, unknown>; select: Record<string, boolean> },
    ];
    expect(args.where).toMatchObject({
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: expect.any(Date) } }],
    });
    expect(Object.keys(args.select).join(' ')).not.toMatch(/hash|kid|note/i);
  });

  it('narrows to the cases a searched reference names', async () => {
    mockCaseFindMany
      .mockReset()
      .mockResolvedValue([{ id: 'case-1', ref: 'BC-AAAAAA' }]);
    mockEntryGroupBy.mockResolvedValue([{ caseId: 'case-1' }]);

    await listBlockList({ q: 'aaa', page: 1 });

    expect(mockCaseFindMany.mock.calls[0]![0]).toMatchObject({
      where: { ref: { contains: 'aaa', mode: 'insensitive' } },
    });
    expect(mockEntryGroupBy.mock.calls[0]![0]).toMatchObject({
      where: { caseId: { in: ['case-1'] } },
    });
  });
});

describe('other accounts seen on the same browser', () => {
  const seen = (userId: string, didHash: string, day: string) => ({
    userId,
    didHash,
    lastSeenAt: new Date(`2026-12-${day}T00:00:00.000Z`),
  });

  it('lists them masked, newest first, with their latest case', async () => {
    mockLinkFindMany
      .mockResolvedValueOnce([{ didHash: 'd1' }, { didHash: 'd2' }])
      .mockResolvedValueOnce([
        seen('user-2', 'd1', '30'),
        seen('user-3', 'd1', '20'),
        seen('user-2', 'd2', '10'),
      ]);
    mockUserFindMany.mockResolvedValue([
      {
        id: 'user-3',
        email: 'carol@example.com',
        tier: 'FREE',
        accountStatus: 'ACTIVE',
      },
      {
        id: 'user-2',
        email: 'bob@example.com',
        tier: 'PRO',
        accountStatus: 'BANNED',
      },
    ]);
    mockCaseFindMany.mockResolvedValue([
      { userId: 'user-2', ref: 'BC-BBBBBB' },
      { userId: 'user-2', ref: 'BC-AAAAAA' },
    ]);

    const detail = await getBanCaseDetail('BC-ABC123');

    expect(detail?.linkedAccounts).toEqual([
      {
        maskedEmail: 'b***@example.com',
        tier: 'PRO',
        accountStatus: 'BANNED',
        lastSeenAt: '2026-12-30T00:00:00.000Z',
        sharedBrowsers: 2,
        caseRef: 'BC-BBBBBB',
      },
      {
        maskedEmail: 'c***@example.com',
        tier: 'FREE',
        accountStatus: 'ACTIVE',
        lastSeenAt: '2026-12-20T00:00:00.000Z',
        sharedBrowsers: 1,
        caseRef: null,
      },
    ]);
    expect(mockLinkFindMany.mock.calls[1]![0]).toMatchObject({
      where: { didHash: { in: ['d1', 'd2'] }, userId: { not: 'user-1' } },
    });
    expect(JSON.stringify(detail?.linkedAccounts)).not.toContain('d1');
  });

  it('is empty for an account never seen on a recorded browser', async () => {
    const detail = await getBanCaseDetail('BC-ABC123');

    expect(detail?.linkedAccounts).toEqual([]);
    expect(mockLinkFindMany).toHaveBeenCalledTimes(1);
  });
});
