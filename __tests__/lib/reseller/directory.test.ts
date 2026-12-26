/**
 * @jest-environment node
 */

/**
 * Milestone 6d, the public Authorized Reseller Directory: the status rules, the privacy allowlist
 * and the query the directory sends to the database. The real filters run against PostgreSQL in
 * directory.pg.spec.ts (gated); here the database is a recorder.
 */

jest.mock('server-only', () => ({}));

const findFirst = jest.fn();
const findMany = jest.fn();
const count = jest.fn();
const groupBy = jest.fn();
const findCodes = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerCode: { findMany: (...args: unknown[]) => findCodes(...args) },
    resellerProfile: {
      findFirst: (...args: unknown[]) => findFirst(...args),
      findMany: (...args: unknown[]) => findMany(...args),
      count: (...args: unknown[]) => count(...args),
      groupBy: (...args: unknown[]) => groupBy(...args),
    },
  },
}));

import {
  DIRECTORY_PROFILE_SELECT,
  buildDirectoryItem,
  directoryQuerySchema,
  listDirectoryCountries,
  normalizeHandleQuery,
  resolveDirectoryStatus,
  searchDirectory,
  ratingAverageOf,
  verifiedSinceYearMonth,
  type ContractWindow,
  type DirectoryProfileRow,
} from '@/lib/reseller/directory';

const NOW = new Date('2026-12-21T00:00:00.000Z');
const day = (offset: number): Date =>
  new Date(NOW.getTime() + offset * 86_400_000);

const live: ContractWindow = {
  status: 'ACTIVE',
  startDate: new Date('2026-03-15T00:00:00.000Z'),
  endDate: day(200),
};
const expiredButActive: ContractWindow = {
  status: 'ACTIVE',
  startDate: day(-400),
  endDate: day(-1),
};
const terminated: ContractWindow = {
  status: 'TERMINATED_BREACH',
  startDate: day(-300),
  endDate: day(60),
};
const scheduled: ContractWindow = {
  status: 'SCHEDULED',
  startDate: day(10),
  endDate: day(375),
};

function row(over: Partial<DirectoryProfileRow> = {}): DirectoryProfileRow {
  return {
    partnerHandle: 'TONY',
    country: 'TH',
    status: 'ACTIVE',
    primaryPlatform: 'TIKTOK',
    primaryChannelUrl: 'https://tiktok.com/@tony',
    contracts: [live],
    publicListing: {
      isPublished: true,
      displayName: 'Tony Gold Deals',
      publicContactChannel: 'LINE',
      publicContactHandle: '@tonygold',
    },
    ...over,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  count.mockResolvedValue(0);
  findMany.mockResolvedValue([]);
  findFirst.mockResolvedValue(null);
  findCodes.mockResolvedValue([]);
});

describe('resolveDirectoryStatus', () => {
  it.each([
    ['ACTIVE', [live], 'VERIFIED_ACTIVE'],
    ['ACTIVE', [expiredButActive], 'NO_LONGER_AUTHORIZED'],
    ['ACTIVE', [terminated], 'NO_LONGER_AUTHORIZED'],
    ['ACTIVE', [{ ...live, status: 'EXPIRED' }], 'NO_LONGER_AUTHORIZED'],
    ['SUSPENDED', [live], 'SUSPENDED'],
    ['SUSPENDED', [], 'SUSPENDED'],
    ['TERMINATED', [terminated], 'NO_LONGER_AUTHORIZED'],
  ] as const)('%s with %j is %s', (profile, contracts, expected) => {
    expect(resolveDirectoryStatus(profile, contracts, NOW)).toBe(expected);
  });

  it('claims nothing for a partner still being onboarded or one that never held a contract', () => {
    expect(
      resolveDirectoryStatus('PENDING_ONBOARDING', [live], NOW)
    ).toBeNull();
    expect(resolveDirectoryStatus('ACTIVE', [], NOW)).toBeNull();
    expect(resolveDirectoryStatus('ACTIVE', [scheduled], NOW)).toBeNull();
    expect(resolveDirectoryStatus('WHATEVER', [live], NOW)).toBeNull();
  });

  it('treats a contract that has not started or has just ended as not live', () => {
    const notStarted = { ...live, startDate: day(1) };
    const endsNow = { ...live, endDate: NOW };
    expect(resolveDirectoryStatus('ACTIVE', [notStarted], NOW)).toBeNull();
    expect(resolveDirectoryStatus('ACTIVE', [endsNow], NOW)).toBe(
      'NO_LONGER_AUTHORIZED'
    );
  });
});

describe('verifiedSinceYearMonth', () => {
  it('is the UTC year-month of the earliest started contract, never a day', () => {
    expect(verifiedSinceYearMonth([live, terminated], NOW)).toBe(
      day(-300).toISOString().slice(0, 7)
    );
    expect(verifiedSinceYearMonth([live], NOW)).toBe('2026-03');
  });

  it('ignores drafts and scheduled terms and is undefined without one', () => {
    expect(verifiedSinceYearMonth([scheduled], NOW)).toBeUndefined();
    expect(verifiedSinceYearMonth([], NOW)).toBeUndefined();
    expect(
      verifiedSinceYearMonth([{ ...live, startDate: day(1) }], NOW)
    ).toBeUndefined();
  });
});

describe('buildDirectoryItem: the card', () => {
  it('shows the public profile of a verified, published partner', () => {
    expect(buildDirectoryItem(row(), NOW)).toEqual({
      partnerHandle: 'TONY',
      country: 'TH',
      status: 'VERIFIED_ACTIVE',
      primaryPlatform: 'TIKTOK',
      primaryChannelUrl: 'https://tiktok.com/@tony',
      displayName: 'Tony Gold Deals',
      publicContactChannel: 'LINE',
      publicContactHandle: '@tonygold',
      verifiedSinceYearMonth: '2026-03',
    });
  });

  it('gives a verified but UNPUBLISHED partner only handle, country and status', () => {
    const unpublished = row({
      publicListing: { ...row().publicListing!, isPublished: false },
    });
    expect(buildDirectoryItem(unpublished, NOW)).toEqual({
      partnerHandle: 'TONY',
      country: 'TH',
      status: 'VERIFIED_ACTIVE',
    });
    expect(buildDirectoryItem(row({ publicListing: null }), NOW)).toEqual({
      partnerHandle: 'TONY',
      country: 'TH',
      status: 'VERIFIED_ACTIVE',
    });
  });

  it.each([
    ['SUSPENDED', 'SUSPENDED'],
    ['TERMINATED', 'NO_LONGER_AUTHORIZED'],
  ] as const)(
    'gives a %s partner only handle, country and status even when the listing is still on',
    (profileStatus, status) => {
      const item = buildDirectoryItem(
        row({ status: profileStatus, contracts: [terminated] }),
        NOW
      );
      expect(item).toEqual({ partnerHandle: 'TONY', country: 'TH', status });
      expect(JSON.stringify(item)).not.toMatch(
        /Tony Gold|tonygold|tiktok|2026-/i
      );
    }
  );

  it('gives an ACTIVE partner whose contract has expired the minimal no-longer-authorized card', () => {
    expect(
      buildDirectoryItem(row({ contracts: [expiredButActive] }), NOW)
    ).toEqual({
      partnerHandle: 'TONY',
      country: 'TH',
      status: 'NO_LONGER_AUTHORIZED',
    });
  });

  it('returns null for a partner in onboarding', () => {
    expect(
      buildDirectoryItem(row({ status: 'PENDING_ONBOARDING' }), NOW)
    ).toBeNull();
  });

  it('drops a channel link that is not https and a contact pair that is not a known chat app', () => {
    const item = buildDirectoryItem(
      row({
        primaryChannelUrl: 'http://tiktok.com/@tony',
        publicListing: {
          ...row().publicListing!,
          publicContactChannel: 'SMS',
        },
      }),
      NOW
    );
    expect(item).not.toHaveProperty('primaryChannelUrl');
    expect(item).not.toHaveProperty('publicContactChannel');
    expect(item).not.toHaveProperty('publicContactHandle');
  });
});

describe('the Prisma select is an allowlist', () => {
  const FORBIDDEN = [
    'id',
    'userId',
    'validationScore',
    'validationTier',
    'hardGatesPassed',
    'verificationChecklist',
    'fullLegalName',
    'entityName',
    'contactEmail',
    'personalInfoEncrypted',
    'payoutMethod',
    'payoutDetailsEncrypted',
    'taxIdEncrypted',
    'taxDocKey',
    'taxDocStatus',
    'suspensionReason',
    'suspendedAt',
    'notes',
    'messagingChannel',
    'messagingHandle',
    'utmUrl',
    'registeredTronWallet',
    'payoutWalletTrc20',
    'complianceStrikes',
    'contractNumber',
    'wholesalePriceUsd',
    'retailPriceUsd',
    'viewBonusRatePer1kUsd',
    'viewBonusCapUsd',
    'updatedBy',
    'consentedAt',
  ];

  function keysOf(value: unknown, out: string[] = []): string[] {
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        out.push(key);
        keysOf(child, out);
      }
    }
    return out;
  }

  it('names none of the private columns, at any depth', () => {
    const named = keysOf(DIRECTORY_PROFILE_SELECT);
    for (const forbidden of FORBIDDEN) expect(named).not.toContain(forbidden);
  });

  it('is exactly the reviewed set of public columns', () => {
    expect(Object.keys(DIRECTORY_PROFILE_SELECT).sort()).toEqual(
      [
        'contracts',
        'country',
        'partnerHandle',
        'primaryChannelUrl',
        'primaryPlatform',
        'publicListing',
        // ratings and reviews: shown as a count and an average, only while reviews are on
        'ratingCount',
        'ratingSum',
        'status',
      ].sort()
    );
    expect(DIRECTORY_PROFILE_SELECT.contracts.select).toEqual({
      status: true,
      startDate: true,
      endDate: true,
    });
    expect(DIRECTORY_PROFILE_SELECT.publicListing.select).toEqual({
      isPublished: true,
      displayName: true,
      publicContactChannel: true,
      publicContactHandle: true,
    });
  });

  it('every query the directory sends uses it', async () => {
    findFirst.mockResolvedValue(row());
    count.mockResolvedValue(1);
    findMany.mockResolvedValue([row()]);
    await searchDirectory(
      directoryQuerySchema.parse({ q: '@tony', page: '1' }),
      NOW
    );
    await searchDirectory(directoryQuerySchema.parse({}), NOW);
    for (const call of [...findFirst.mock.calls, ...findMany.mock.calls]) {
      expect(call[0].select).toBe(DIRECTORY_PROFILE_SELECT);
    }
  });
});

describe('directoryQuerySchema', () => {
  it('defaults to page 1 of 24 and all countries', () => {
    expect(directoryQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 24,
      sort: 'handle',
    });
  });

  it('treats empty query-string values as not given', () => {
    expect(
      directoryQuerySchema.parse({ country: '', q: '  ', page: '' })
    ).toEqual({ page: 1, pageSize: 24, sort: 'handle' });
  });

  it('upper-cases and trims the country, trims q', () => {
    expect(
      directoryQuerySchema.parse({ country: ' th ', q: '  @Tony  ' })
    ).toMatchObject({ country: 'TH', q: '@Tony' });
  });

  it.each([
    { country: 'THA' },
    { country: 'T1' },
    { q: 'x'.repeat(65) },
    { q: 'a%b' },
    { q: 'a_b' },
    { q: "a'; DROP TABLE x;--" },
    { page: '0' },
    { page: '501' },
    { page: '1.5' },
    { pageSize: '25' },
    { pageSize: '0' },
    { unknown: 'x' },
  ])('refuses %j', (input) => {
    expect(directoryQuerySchema.safeParse(input).success).toBe(false);
  });

  it('accepts the limits, and non-Latin channel names', () => {
    expect(
      directoryQuerySchema.parse({ page: '500', pageSize: '24' })
    ).toMatchObject({ page: 500, pageSize: 24 });
    expect(directoryQuerySchema.safeParse({ q: 'ช่องทองคำ' }).success).toBe(
      true
    );
  });
});

describe('normalizeHandleQuery', () => {
  it('drops leading @ signs and upper-cases (handles are stored upper case)', () => {
    expect(normalizeHandleQuery('@tony')).toBe('TONY');
    expect(normalizeHandleQuery('@@Tony ')).toBe('TONY');
    expect(normalizeHandleQuery(undefined)).toBe('');
    expect(normalizeHandleQuery('@')).toBe('');
  });
});

describe('searchDirectory: browse mode', () => {
  it('asks only for ACTIVE, published partners with a live contract, in one country', async () => {
    count.mockResolvedValue(1);
    findMany.mockResolvedValue([row()]);

    const page = await searchDirectory(
      directoryQuerySchema.parse({ country: 'th' }),
      NOW
    );

    expect(findFirst).not.toHaveBeenCalled();
    const { where, skip, take, orderBy } = findMany.mock.calls[0][0];
    expect(where).toEqual({
      status: 'ACTIVE',
      country: 'TH',
      publicListing: { is: { isPublished: true } },
      contracts: {
        some: {
          status: 'ACTIVE',
          startDate: { lte: NOW },
          endDate: { gt: NOW },
        },
      },
    });
    expect([skip, take, orderBy]).toEqual([0, 24, { partnerHandle: 'asc' }]);
    expect(page).toMatchObject({
      mode: 'browse',
      total: 1,
      totalPages: 1,
      page: 1,
      pageSize: 24,
    });
    expect(page.items.map((item) => item.partnerHandle)).toEqual(['TONY']);
  });

  it('pages with skip and take, and never takes more than 24', async () => {
    count.mockResolvedValue(100);
    await searchDirectory(
      directoryQuerySchema.parse({ page: '3', pageSize: '24' }),
      NOW
    );
    expect(findMany.mock.calls[0][0]).toMatchObject({ skip: 48, take: 24 });
    const page = await searchDirectory(
      directoryQuerySchema.parse({ page: '2', pageSize: '10' }),
      NOW
    );
    expect(findMany.mock.calls[1][0]).toMatchObject({ skip: 10, take: 10 });
    expect(page.totalPages).toBe(10);
  });

  it('never shows a row that is not verified, even if the database returned it', async () => {
    count.mockResolvedValue(2);
    findMany.mockResolvedValue([
      row(),
      row({ partnerHandle: 'GONE', status: 'SUSPENDED' }),
    ]);
    const page = await searchDirectory(directoryQuerySchema.parse({}), NOW);
    expect(page.items.map((item) => item.partnerHandle)).toEqual(['TONY']);
  });

  it('has one empty page, not zero, when nobody is listed', async () => {
    const page = await searchDirectory(directoryQuerySchema.parse({}), NOW);
    expect(page).toMatchObject({ items: [], total: 0, totalPages: 1 });
  });
});

describe('searchDirectory: handle verification', () => {
  it('looks the handle up exactly (leading @ ignored, upper case) among ALL statuses', async () => {
    findFirst.mockResolvedValue(
      row({ status: 'SUSPENDED', publicListing: null })
    );
    const page = await searchDirectory(
      directoryQuerySchema.parse({ q: '@tony' }),
      NOW
    );
    expect(findFirst.mock.calls[0][0].where).toEqual({ partnerHandle: 'TONY' });
    expect(page.mode).toBe('verify');
    expect(page.items).toEqual([
      { partnerHandle: 'TONY', country: 'TH', status: 'SUSPENDED' },
    ]);
  });

  it('warns about a terminated handle instead of answering "not found"', async () => {
    findFirst.mockResolvedValue(
      row({ status: 'TERMINATED', contracts: [terminated] })
    );
    const page = await searchDirectory(
      directoryQuerySchema.parse({ q: 'tony' }),
      NOW
    );
    expect(page.items).toEqual([
      { partnerHandle: 'TONY', country: 'TH', status: 'NO_LONGER_AUTHORIZED' },
    ]);
  });

  it('puts the exact match first on page 1 and adds published substring matches after it', async () => {
    findFirst.mockResolvedValue(row());
    count.mockResolvedValue(1);
    findMany.mockResolvedValue([row({ partnerHandle: 'TONYTWO' })]);

    const page = await searchDirectory(
      directoryQuerySchema.parse({ q: '@tony', country: 'th' }),
      NOW
    );

    expect(page.items.map((item) => item.partnerHandle)).toEqual([
      'TONY',
      'TONYTWO',
    ]);
    expect(page.total).toBe(2);
    const { where, take, skip } = findMany.mock.calls[0][0];
    expect(take).toBe(23);
    expect(skip).toBe(0);
    // browse filter + not the exact one + handle or display-name contains
    expect(where.AND[0]).toMatchObject({
      status: 'ACTIVE',
      country: 'TH',
      publicListing: { is: { isPublished: true } },
    });
    expect(where.AND[1]).toEqual({ partnerHandle: { not: 'TONY' } });
    expect(JSON.stringify(where.AND[2])).toContain('"mode":"insensitive"');
  });

  it('keeps the page arithmetic right when the exact match takes one slot', async () => {
    findFirst.mockResolvedValue(row());
    count.mockResolvedValue(60);
    await searchDirectory(
      directoryQuerySchema.parse({ q: 'tony', page: '2' }),
      NOW
    );
    // virtual list = [exact, ...rows]; page 2 starts at index 24 = rows index 23
    expect(findMany.mock.calls[0][0]).toMatchObject({ skip: 23, take: 24 });
  });

  it('answers "nothing" for an unknown handle, so the page can say do NOT pay', async () => {
    const page = await searchDirectory(
      directoryQuerySchema.parse({ q: '@nobody' }),
      NOW
    );
    expect(page).toMatchObject({ mode: 'verify', items: [], total: 0 });
  });

  it('does not run a substring search for a single character', async () => {
    findFirst.mockResolvedValue(null);
    await searchDirectory(directoryQuerySchema.parse({ q: 'a' }), NOW);
    expect(findMany.mock.calls[0]?.[0].where ?? { id: { in: [] } }).toEqual({
      id: { in: [] },
    });
  });

  it('an exact match ignores the country filter (a verifier never says "not found" because of it)', async () => {
    findFirst.mockResolvedValue(row({ country: 'VN' }));
    const page = await searchDirectory(
      directoryQuerySchema.parse({ q: 'tony', country: 'TH' }),
      NOW
    );
    expect(findFirst.mock.calls[0][0].where).toEqual({ partnerHandle: 'TONY' });
    expect(page.items[0]?.country).toBe('VN');
  });
});

describe('listDirectoryCountries', () => {
  it('lists the countries of browsable partners only', async () => {
    groupBy.mockResolvedValue([{ country: 'ID' }, { country: 'TH' }]);
    await expect(listDirectoryCountries(NOW)).resolves.toEqual(['ID', 'TH']);
    expect(groupBy.mock.calls[0][0].where).toMatchObject({
      status: 'ACTIVE',
      publicListing: { is: { isPublished: true } },
    });
  });
});

describe('ratings and punctuality in the directory', () => {
  const rated = (over: Record<string, unknown> = {}) =>
    row({ ratingCount: 3, ratingSum: 13, ...over } as never);
  const reputation = { paidOnTimePct: 80 };
  const paidClaims = (handle: string) =>
    Array.from({ length: 5 }, () => ({
      claimedAt: day(-10),
      contract: { remittanceSlaHours: 48 },
      settlement: {
        status: 'CONFIRMED',
        cutoffBatchDate: day(-9),
        createdAt: day(-10),
        paidAt: day(-9),
      },
      reseller: { partnerHandle: handle },
    }));

  it.each([
    [2, 10, null],
    [3, 13, 4.3],
    [4, 17, 4.3],
    [10, 40, 4],
  ])('%i reviews summing to %i average %s', (n, sum, average) => {
    expect(ratingAverageOf(n, sum)).toBe(average);
  });

  it('reads the rating totals and still never the id', () => {
    expect(DIRECTORY_PROFILE_SELECT).toMatchObject({
      ratingCount: true,
      ratingSum: true,
    });
    expect(DIRECTORY_PROFILE_SELECT).not.toHaveProperty('id');
  });

  it('adds nothing while reviews are off', () => {
    expect(buildDirectoryItem(rated(), NOW)).not.toHaveProperty('ratingCount');
  });

  it('shows the count alone under 3 reviews, the average from 3', () => {
    expect(
      buildDirectoryItem(
        rated({ ratingCount: 2, ratingSum: 9 }),
        NOW,
        reputation
      )
    ).toMatchObject({ ratingCount: 2, paidOnTimePct: 80 });
    expect(
      buildDirectoryItem(
        rated({ ratingCount: 2, ratingSum: 9 }),
        NOW,
        reputation
      )
    ).not.toHaveProperty('ratingAverage');
    expect(buildDirectoryItem(rated(), NOW, reputation)).toMatchObject({
      ratingCount: 3,
      ratingAverage: 4.3,
    });
  });

  it('leaves the share out when there is none', () => {
    expect(
      buildDirectoryItem(rated(), NOW, { paidOnTimePct: null })
    ).not.toHaveProperty('paidOnTimePct');
  });

  it.each([
    ['suspended', { status: 'SUSPENDED' }],
    ['former', { status: 'TERMINATED' }],
    ['unlisted', { publicListing: null }],
  ])('shows no rating for a %s partner', (_, over) => {
    const item = buildDirectoryItem(rated(over), NOW, reputation)!;
    for (const key of ['ratingCount', 'ratingAverage', 'paidOnTimePct']) {
      expect(item).not.toHaveProperty(key);
    }
  });

  it('searches without reputation and ignores the sort while reviews are off', async () => {
    count.mockResolvedValue(1);
    findMany.mockResolvedValue([rated()]);
    const page = await searchDirectory(
      directoryQuerySchema.parse({ sort: 'rating' }),
      NOW
    );
    expect(findMany.mock.calls[0][0].orderBy).toEqual({
      partnerHandle: 'asc',
    });
    expect(page.items[0]).not.toHaveProperty('ratingCount');
    expect(findCodes).not.toHaveBeenCalled();
  });

  it('adds reputation and sorts by rating, the exact handle still first', async () => {
    findFirst.mockResolvedValue(rated({ partnerHandle: 'ZED' }));
    count.mockResolvedValue(1);
    findMany.mockResolvedValue([rated({ partnerHandle: 'ZEDD' })]);
    findCodes.mockResolvedValue([...paidClaims('ZED')]);

    const page = await searchDirectory(
      directoryQuerySchema.parse({ q: 'zed', sort: 'rating' }),
      NOW,
      { reviews: true }
    );

    expect(findMany.mock.calls[0][0].orderBy).toEqual([
      { ratingRank: 'desc' },
      { ratingCount: 'desc' },
      { partnerHandle: 'asc' },
    ]);
    expect(page.items.map((item) => item.partnerHandle)).toEqual([
      'ZED',
      'ZEDD',
    ]);
    expect(page.items[0]).toMatchObject({
      ratingAverage: 4.3,
      paidOnTimePct: 100,
    });
    expect(page.items[1]).not.toHaveProperty('paidOnTimePct');
  });

  it('accepts only the two sort orders', () => {
    expect(directoryQuerySchema.parse({}).sort).toBe('handle');
    expect(directoryQuerySchema.parse({ sort: '' }).sort).toBe('handle');
    expect(directoryQuerySchema.safeParse({ sort: 'price' }).success).toBe(
      false
    );
  });
});
