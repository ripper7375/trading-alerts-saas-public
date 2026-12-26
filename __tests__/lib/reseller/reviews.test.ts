/**
 * @jest-environment node
 */

/**
 * Customer reviews (Stage 2): writing, editing and deleting one, the rating totals on the reseller
 * and the in-app notices. The store is a small in-memory stand-in; eligibility has its own test.
 */

jest.mock('server-only', () => ({}));

const mockReviewsOn = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  isResellerReviewsEnabled: () => mockReviewsOn(),
}));

type Row = Record<string, any>;

const store = {
  reviews: [] as Row[],
  notices: [] as Row[],
  profile: {} as Row,
  codes: [] as Row[],
};

const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (key === 'resellerId_authorUserId') return matches(row, value as Row);
    if (value !== null && typeof value === 'object' && 'in' in value) {
      return (value as { in: unknown[] }).in.includes(row[key]);
    }
    return row[key] === value;
  });

jest.mock('@/lib/db/prisma', () => {
  const prisma: Record<string, any> = {
    $queryRaw: jest.fn(async () => []),
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(prisma)),
    user: {
      findUnique: jest.fn(async () => ({ name: 'Somchai Jaidee' })),
      findMany: jest.fn(async () => [{ id: 'admin-1' }, { id: 'admin-2' }]),
    },
    resellerCode: {
      findMany: jest.fn(async ({ where }: { where: Row }) =>
        store.codes.filter((c) => matches(c, where))
      ),
    },
    resellerProfile: {
      findUnique: jest.fn(async () => store.profile),
      findFirst: jest.fn(async ({ where }: { where: Row }) =>
        matches(store.profile, where) ? { ...store.profile } : null
      ),
      update: jest.fn(async ({ data }: { data: Row }) =>
        Object.assign(store.profile, data)
      ),
    },
    resellerReview: {
      findUnique: jest.fn(async ({ where }: { where: Row }) => {
        const row = store.reviews.find((r) => matches(r, where));
        return row ? { ...row } : null;
      }),
      create: jest.fn(async ({ data }: { data: Row }) => {
        const row = {
          id: `rev-${store.reviews.length + 1}`,
          replyBody: null,
          repliedAt: null,
          hiddenAt: null,
          updatedAt: new Date('2026-12-26T00:00:00.000Z'),
          ...data,
        };
        store.reviews.push(row);
        return { ...row };
      }),
      update: jest.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const row = store.reviews.find((r) => matches(r, where))!;
        Object.assign(row, data);
        return { ...row };
      }),
      findMany: jest.fn(
        async ({
          where,
          skip,
          take,
        }: {
          where: Row;
          skip: number;
          take: number;
        }) =>
          store.reviews
            .filter((r) => matches(r, where))
            .sort((a, b) => b['createdAt'] - a['createdAt'])
            .slice(skip, skip + take)
      ),
      count: jest.fn(
        async ({ where }: { where: Row }) =>
          store.reviews.filter((r) => matches(r, where)).length
      ),
      aggregate: jest.fn(async ({ where }: { where: Row }) => {
        const rows = store.reviews.filter((r) => matches(r, where));
        return {
          _count: { _all: rows.length },
          _sum: {
            rating: rows.length
              ? rows.reduce((sum, r) => sum + r['rating'], 0)
              : null,
          },
        };
      }),
    },
    notification: {
      createMany: jest.fn(async ({ data }: { data: Row[] }) => {
        store.notices.push(...data);
        return { count: data.length };
      }),
    },
  };
  return { prisma };
});

const mockEligibility = jest.fn();
jest.mock('@/lib/reseller/review-eligibility', () => ({
  reviewEligibility: (...a: unknown[]) => mockEligibility(...a),
}));

import { prisma } from '@/lib/db/prisma';
import {
  REVIEWS_PAGE_SIZE,
  deleteMyReview,
  getPublicReviewPage,
  saveMyReview,
} from '@/lib/reseller/reviews';

const mockDb = prisma as any;

const full = {
  allowed: true,
  maxStars: 5,
  held: false,
  codeId: 'code-1',
  country: 'TH',
};
const capped = { ...full, maxStars: 3 };
const failedCode = { ...full, maxStars: 3, held: true, codeId: 'code-x' };

const WORDS = 'The reseller never paid for my code';

const save = (rating: number, body: string | null = null, userId = 'u1') =>
  saveMyReview({ userId, resellerId: 'res-1', rating, body });

const only = () => {
  expect(store.reviews).toHaveLength(1);
  return store.reviews[0]!;
};

const totals = () => ({
  ratingCount: store.profile['ratingCount'],
  ratingSum: store.profile['ratingSum'],
  ratingRank: store.profile['ratingRank'],
});

beforeEach(() => {
  jest.clearAllMocks();
  store.reviews = [];
  store.notices = [];
  store.profile = {
    id: 'res-1',
    userId: 'reseller-user',
    partnerHandle: 'TONY',
    ratingCount: 0,
    ratingSum: 0,
    ratingRank: 0,
  };
  mockEligibility.mockResolvedValue(full);
});

describe('saveMyReview', () => {
  it.each([4, 5])(
    'publishes %i stars without a comment at once',
    async (rating) => {
      await expect(save(rating)).resolves.toMatchObject({
        rating,
        body: null,
        status: 'PUBLISHED',
        replyBody: null,
      });
      expect(only()).toMatchObject({
        authorUserId: 'u1',
        codeId: 'code-1',
        basis: 'BUYER',
        authorDisplay: 'S***',
        authorCountry: 'TH',
      });
      expect(totals()).toMatchObject({ ratingCount: 1, ratingSum: rating });
    }
  );

  it.each([
    [1, null],
    [3, null],
    [2, 'too short'],
    [3, '   \u200B '],
  ])(
    'refuses %i stars with %j as the comment, and writes nothing',
    async (rating, body) => {
      await expect(save(rating, body)).rejects.toMatchObject({
        status: 422,
        code: 'COMMENT_REQUIRED',
      });
      expect(store.reviews).toHaveLength(0);
      expect(mockDb.$transaction).not.toHaveBeenCalled();
    }
  );

  it('takes 3 stars with a comment of 10 characters', async () => {
    await expect(save(3, 'abcdefghij')).resolves.toMatchObject({
      status: 'PUBLISHED',
    });
  });

  it('refuses a comment longer than 500 characters after cleaning', async () => {
    await expect(save(5, 'x'.repeat(501))).rejects.toMatchObject({
      status: 400,
    });
    expect(store.reviews).toHaveLength(0);
  });

  it('holds every save that rests on a failed code, whatever the text, also after approval', async () => {
    mockEligibility.mockResolvedValue(failedCode);
    await expect(save(1, WORDS)).resolves.toMatchObject({ status: 'HELD' });
    expect(only()).toMatchObject({ basis: 'FAILED_CODE', codeId: 'code-x' });
    expect(totals()).toMatchObject({ ratingCount: 0, ratingSum: 0 });

    only()['status'] = 'PUBLISHED'; // the admin approves it
    await expect(save(1, `${WORDS} again`)).resolves.toMatchObject({
      status: 'HELD',
    });
    expect(totals()).toMatchObject({ ratingCount: 0 });
  });

  it('refuses 4 stars from a customer capped at 3 and writes nothing', async () => {
    mockEligibility.mockResolvedValue(capped);
    await expect(save(4)).rejects.toMatchObject({
      status: 422,
      code: 'TOO_MANY_STARS',
    });
    expect(store.reviews).toHaveLength(0);
  });

  it.each([
    ['NOT_A_BUYER', 403],
    ['TOO_EARLY', 409],
  ])('refuses %s', async (reason, status) => {
    mockEligibility.mockResolvedValue({
      allowed: false,
      reason,
      openFrom: null,
    });
    await expect(save(5)).rejects.toMatchObject({ status, code: reason });
    expect(store.reviews).toHaveLength(0);
  });

  it('holds a comment with a phone number and leaves it out of the count', async () => {
    await expect(save(5, 'call 081 234 5678')).resolves.toMatchObject({
      status: 'HELD',
    });
    expect(only()['basis']).toBe('BUYER');
    expect(totals()).toEqual({ ratingCount: 0, ratingSum: 0, ratingRank: 0 });
  });

  it('keeps one row per customer and reseller: a second save edits it', async () => {
    await save(5, 'Great');
    await save(2, WORDS);
    expect(only()).toMatchObject({ rating: 2, body: WORDS });
    expect(totals()).toMatchObject({ ratingCount: 1, ratingSum: 2 });
  });

  it('locks the reseller row before it writes', async () => {
    await save(5);
    const locked = mockDb.$queryRaw.mock.invocationCallOrder[0];
    expect(mockDb.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
    expect(locked).toBeLessThan(
      mockDb.resellerReview.create.mock.invocationCallOrder[0]
    );
  });

  it('holds any later version of a once hidden review, also after delete and rewrite', async () => {
    await save(5, 'Great');
    Object.assign(only(), {
      status: 'HIDDEN',
      hiddenAt: new Date(),
      hiddenBy: 'admin-1',
      hiddenReason: 'ABUSE',
    });
    await expect(save(5, 'Great again')).resolves.toMatchObject({
      status: 'HELD',
    });
    await deleteMyReview('u1', 'res-1');
    await expect(save(5)).resolves.toMatchObject({ status: 'HELD' });
  });

  it('starts again after a delete: new date, no old reply or report', async () => {
    await save(5, 'Great');
    Object.assign(only(), {
      replyBody: 'Thanks',
      repliedAt: new Date(),
      reportedAt: new Date(),
      reportReason: 'ABUSE',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });
    await deleteMyReview('u1', 'res-1');
    const now = new Date('2026-12-26T09:00:00.000Z');
    await saveMyReview(
      { userId: 'u1', resellerId: 'res-1', rating: 4, body: null },
      now
    );
    expect(only()).toMatchObject({
      createdAt: now,
      replyBody: null,
      repliedAt: null,
      reportedAt: null,
      reportReason: null,
      reportNote: null,
    });
  });

  it('sets count 3, sum 13, rank 433 for 5, 4 and 4 stars', async () => {
    await save(5, null, 'u1');
    await save(4, null, 'u2');
    expect(totals().ratingRank).toBe(0); // under 3 there is no average
    await save(4, null, 'u3');
    expect(totals()).toEqual({
      ratingCount: 3,
      ratingSum: 13,
      ratingRank: 433,
    });
  });

  it('notifies the reseller once for a new review and not for an edit', async () => {
    await save(5);
    await save(4);
    expect(store.notices).toEqual([
      expect.objectContaining({
        userId: 'reseller-user',
        link: '/reseller/dashboard',
      }),
    ]);
  });

  it('notifies each admin when a review becomes held, not when a held one is edited', async () => {
    mockEligibility.mockResolvedValue(failedCode);
    await save(1, WORDS);
    await save(2, WORDS);
    expect(store.notices).toEqual(
      ['admin-1', 'admin-2'].map((userId) =>
        expect.objectContaining({ userId, link: '/admin/resellers/reviews' })
      )
    );
  });
});

describe('deleteMyReview', () => {
  it('removes the text, the reply and the count, and keeps that it was hidden', async () => {
    await save(5, 'Great');
    const hiddenAt = new Date();
    Object.assign(only(), { replyBody: 'Thanks', hiddenAt });
    await deleteMyReview('u1', 'res-1');
    expect(only()).toMatchObject({
      status: 'DELETED',
      body: null,
      replyBody: null,
      repliedAt: null,
      reportReason: null,
      hiddenAt,
    });
    expect(totals()).toEqual({ ratingCount: 0, ratingSum: 0, ratingRank: 0 });
  });

  it('needs no eligibility, and does nothing without a review', async () => {
    await save(5);
    mockEligibility.mockResolvedValue({
      allowed: false,
      reason: 'NOT_A_BUYER',
      openFrom: null,
    });
    await expect(save(4)).rejects.toMatchObject({ status: 403 });
    await deleteMyReview('u1', 'res-1');
    await deleteMyReview('u9', 'res-1');
    expect(only()['status']).toBe('DELETED');
  });
});

describe('getPublicReviewPage', () => {
  const NOW = new Date('2026-12-26T00:00:00.000Z');
  const published = (n: number, over: Row = {}): Row => ({
    id: `rev-${n}`,
    resellerId: 'res-1',
    authorUserId: `author-${n}`,
    codeId: 'code-secret',
    rating: 5,
    body: `Review ${n}`,
    status: 'PUBLISHED',
    basis: 'BUYER',
    authorDisplay: 'S***',
    authorCountry: 'TH',
    replyBody: null,
    createdAt: new Date(Date.UTC(2026, 0, n)),
    ...over,
  });

  beforeEach(() => {
    mockReviewsOn.mockResolvedValue(true);
    store.profile = {
      ...store.profile,
      country: 'TH',
      status: 'ACTIVE',
      primaryPlatform: 'TIKTOK',
      primaryChannelUrl: 'https://tiktok.com/@tony',
      ratingCount: 3,
      ratingSum: 13,
      contracts: [
        {
          status: 'ACTIVE',
          startDate: new Date('2026-01-01T00:00:00.000Z'),
          endDate: new Date('2027-12-31T00:00:00.000Z'),
        },
      ],
      publicListing: {
        isPublished: true,
        displayName: 'Tony',
        publicContactChannel: 'LINE',
        publicContactHandle: '@tony',
      },
    };
    store.reviews = [published(1)];
    store.codes = [];
  });

  const read = (page = 1, handle = 'tony') =>
    getPublicReviewPage(handle, page, NOW);

  it('lists only published reviews, newest first, ten a page', async () => {
    store.reviews = [
      ...Array.from({ length: 12 }, (_, i) => published(i + 1)),
      published(20, { status: 'HELD' }),
      published(21, { status: 'HIDDEN' }),
      published(22, { status: 'DELETED' }),
      published(23, { resellerId: 'res-2' }),
    ];
    const first = await read();
    expect(REVIEWS_PAGE_SIZE).toBe(10);
    expect(first).toMatchObject({ page: 1, totalPages: 2 });
    expect(first.reviews).toHaveLength(10);
    expect(first.reviews[0]!.body).toBe('Review 12');
    expect((await read(2)).reviews.map((r) => r.body)).toEqual([
      'Review 2',
      'Review 1',
    ]);
  });

  it('answers exactly the public fields', async () => {
    store.reviews = [published(1, { replyBody: 'Thanks' })];
    const { reviews, item } = await read();
    expect(reviews[0]).toEqual({
      authorDisplay: 'S***',
      authorCountry: 'TH',
      month: '2026-01',
      activated: false,
      rating: 5,
      body: 'Review 1',
      replyBody: 'Thanks',
    });
    expect(JSON.stringify({ reviews, item })).not.toMatch(
      /author-1|code-secret|res-1|rev-1/
    );
    expect(item).toMatchObject({ partnerHandle: 'TONY', ratingCount: 3 });
  });

  it('turns "Activated" once the author has a redeemed code of this reseller', async () => {
    store.codes = [{ resellerId: 'res-1', redeemedByUserId: 'author-1' }];
    expect((await read()).reviews[0]!.activated).toBe(true);
  });

  it.each([
    ['suspended', { status: 'SUSPENDED' }],
    ['former', { status: 'TERMINATED' }],
    ['unlisted', { publicListing: null }],
  ])('shows no reviews of a %s reseller', async (_, over) => {
    Object.assign(store.profile, over);
    const page = await read();
    expect(page.reviews).toEqual([]);
    expect(page.item).toMatchObject({ partnerHandle: 'TONY' });
  });

  it('shows no reviews and no rating while reviews are off', async () => {
    mockReviewsOn.mockResolvedValue(false);
    const page = await read();
    expect(page.reviews).toEqual([]);
    expect(page.item).not.toHaveProperty('ratingCount');
  });

  it.each(['nobody', 'a-b', 'ABCDEFGHIJKLM'])(
    'has nothing for the handle %s',
    async (handle) => {
      await expect(read(1, handle)).resolves.toEqual({
        item: null,
        reviews: [],
        page: 1,
        totalPages: 1,
      });
    }
  );
});
