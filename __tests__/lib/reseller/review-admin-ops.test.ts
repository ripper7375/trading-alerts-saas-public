/**
 * @jest-environment node
 */

/**
 * Admin moderation of reviews (Stage 2): approve, hide for one of four reasons, restore and dismiss
 * a report. A small in-memory store stands in for the database.
 */

jest.mock('server-only', () => ({}));

type Row = Record<string, any>;

const store = {
  reviews: [] as Row[],
  profile: {} as Row,
  audits: [] as Row[],
  notices: [] as Row[],
  attempts: [] as Row[],
};

const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, value]) => {
    if (key === 'OR') {
      return (value as Row[]).some((part) => matches(row, part));
    }
    if (value !== null && typeof value === 'object') {
      if ('in' in value)
        return (value as { in: unknown[] }).in.includes(row[key]);
      if ('not' in value) return row[key] !== (value as { not: unknown }).not;
    }
    return row[key] === value;
  });

jest.mock('@/lib/db/prisma', () => {
  const prisma: Record<string, any> = {
    $queryRaw: jest.fn(async () => []),
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(prisma)),
    resellerReview: {
      findUnique: jest.fn(async ({ where }: { where: Row }) => {
        const row = store.reviews.find((r) => matches(r, where));
        return row ? { ...row } : null;
      }),
      findMany: jest.fn(async ({ where }: { where: Row }) =>
        store.reviews.filter((r) => matches(r, where))
      ),
      count: jest.fn(
        async ({ where }: { where: Row }) =>
          store.reviews.filter((r) => matches(r, where)).length
      ),
      update: jest.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const row = store.reviews.find((r) => matches(r, where))!;
        Object.assign(row, data);
        return { ...row };
      }),
      aggregate: jest.fn(async ({ where }: { where: Row }) => {
        const rows = store.reviews.filter((r) => matches(r, where));
        return {
          _count: { _all: rows.length },
          _sum: { rating: rows.reduce((sum, r) => sum + r['rating'], 0) },
        };
      }),
    },
    resellerProfile: {
      findUnique: jest.fn(async () => store.profile),
      findMany: jest.fn(async () => [store.profile]),
      update: jest.fn(async ({ data }: { data: Row }) =>
        Object.assign(store.profile, data)
      ),
    },
    user: {
      findMany: jest.fn(async () => [
        { id: 'u1', email: 'buyer@example.test' },
      ]),
    },
    resellerCode: {
      findMany: jest.fn(async () => [{ id: 'code-x', status: 'REDEEMED' }]),
    },
    resellerCodeAttempt: {
      findMany: jest.fn(async ({ where }: { where: Row }) =>
        store.attempts.filter((a) => matches(a, where))
      ),
    },
    resellerAuditLog: {
      create: jest.fn(async ({ data }: { data: Row }) => {
        store.audits.push(data);
        return data;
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

const mockAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: () => mockAdmin(),
}));

import { NextRequest } from 'next/server';

import { PATCH } from '@/app/api/admin/resellers/reviews/[reviewId]/route';
import { GET } from '@/app/api/admin/resellers/reviews/route';
import { AuthError } from '@/lib/auth/errors';
import {
  type ReviewDecision,
  decideReview,
  listReviewsForAdmin,
} from '@/lib/reseller/review-admin-ops';

const review = (over: Row = {}): Row => ({
  id: 'rev-1',
  resellerId: 'res-1',
  authorUserId: 'u1',
  codeId: 'code-1',
  rating: 2,
  body: 'Never paid for my code',
  status: 'PUBLISHED',
  basis: 'BUYER',
  hiddenBy: null,
  hiddenAt: null,
  hiddenReason: null,
  hiddenNote: null,
  reportedAt: null,
  reportReason: null,
  reportNote: null,
  createdAt: new Date('2026-12-20T00:00:00.000Z'),
  ...over,
});

const NOTE = 'It names a person by phone';
const hide: ReviewDecision = {
  action: 'HIDE',
  reason: 'PERSONAL_DATA',
  note: NOTE,
};

const decide = (decision: ReviewDecision) =>
  decideReview('rev-1', decision, 'admin-1', '203.0.113.9');
const only = () => store.reviews[0]!;
const totals = () => [store.profile['ratingCount'], store.profile['ratingSum']];

beforeEach(() => {
  jest.clearAllMocks();
  mockAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  store.reviews = [review()];
  store.profile = {
    id: 'res-1',
    userId: 'reseller-user',
    partnerHandle: 'TONY',
    ratingCount: 1,
    ratingSum: 2,
  };
  store.audits = [];
  store.notices = [];
  store.attempts = [];
});

describe('decideReview', () => {
  it('approves a held review, counts it and tells the reseller', async () => {
    store.reviews = [review({ status: 'HELD' })];
    await decide({ action: 'APPROVE' });
    expect(only()['status']).toBe('PUBLISHED');
    expect(totals()).toEqual([1, 2]);
    expect(store.notices).toEqual([
      expect.objectContaining({ userId: 'reseller-user' }),
    ]);
    expect(store.audits).toEqual([
      expect.objectContaining({
        action: 'REVIEW_APPROVED',
        entityType: 'ResellerReview',
        entityId: 'rev-1',
        resellerId: 'res-1',
        actorId: 'admin-1',
      }),
    ]);
  });

  it.each(['HELD', 'PUBLISHED'])(
    'hides a %s review with its reason, clearing the report',
    async (status) => {
      store.reviews = [
        review({ status, reportedAt: new Date(), reportReason: 'ABUSE' }),
      ];
      await decide(hide);
      expect(only()).toMatchObject({
        status: 'HIDDEN',
        hiddenBy: 'admin-1',
        hiddenAt: expect.any(Date),
        hiddenReason: 'PERSONAL_DATA',
        hiddenNote: NOTE,
        reportedAt: null,
        reportReason: null,
        reportNote: null,
      });
      expect(totals()).toEqual([0, 0]);
      expect(store.audits[0]).toMatchObject({
        action: 'REVIEW_HIDDEN',
        metadata: { reason: 'PERSONAL_DATA' },
      });
      // the audit holds the reason, never the text
      expect(JSON.stringify(store.audits)).not.toContain('Never paid');
      expect(store.notices).toEqual([]);
    }
  );

  it('restores a hidden review and remembers that it was hidden', async () => {
    const hiddenAt = new Date('2026-12-21T00:00:00.000Z');
    store.reviews = [
      review({ status: 'HIDDEN', hiddenAt, hiddenReason: 'ABUSE' }),
    ];
    store.profile['ratingCount'] = 0;
    store.profile['ratingSum'] = 0;
    await decide({ action: 'RESTORE' });
    expect(only()).toMatchObject({ status: 'PUBLISHED', hiddenAt });
    expect(totals()).toEqual([1, 2]);
    expect(store.audits[0]).toMatchObject({ action: 'REVIEW_RESTORED' });
  });

  it('dismisses a report and leaves the review as it was', async () => {
    store.reviews = [
      review({
        reportedAt: new Date(),
        reportReason: 'FAKE',
        reportNote: 'x',
      }),
    ];
    await decide({ action: 'DISMISS_REPORT' });
    expect(only()).toMatchObject({
      status: 'PUBLISHED',
      reportedAt: null,
      reportReason: null,
      reportNote: null,
    });
    expect(store.audits[0]).toMatchObject({
      action: 'REVIEW_REPORT_DISMISSED',
    });
  });

  it.each([
    [{ action: 'APPROVE' }, 'PUBLISHED'],
    [{ action: 'APPROVE' }, 'HIDDEN'],
    [{ action: 'APPROVE' }, 'DELETED'],
    [hide, 'HIDDEN'],
    [hide, 'DELETED'],
    [{ action: 'RESTORE' }, 'PUBLISHED'],
    [{ action: 'RESTORE' }, 'HELD'],
    [{ action: 'DISMISS_REPORT' }, 'PUBLISHED'],
  ] as Array<[ReviewDecision, string]>)(
    'refuses %o on a %s review',
    async (decision, status) => {
      store.reviews = [review({ status })];
      await expect(decide(decision)).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_STATE',
      });
      expect(only()['status']).toBe(status);
      expect(store.audits).toEqual([]);
    }
  );

  it('answers 404 for an unknown review', async () => {
    store.reviews = [];
    await expect(decide({ action: 'APPROVE' })).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('listReviewsForAdmin', () => {
  it('lists the held ones with the handle, the text and the author e-mail', async () => {
    store.reviews = [
      review({ status: 'HELD' }),
      review({ id: 'rev-2', status: 'PUBLISHED' }),
    ];
    const [row, ...rest] = await listReviewsForAdmin('HELD');
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      id: 'rev-1',
      partnerHandle: 'TONY',
      rating: 2,
      body: 'Never paid for my code',
      status: 'HELD',
      authorEmail: 'buyer@example.test',
      failedCode: null,
      createdAt: '2026-12-20T00:00:00.000Z',
    });
  });

  it('lists the reported and the hidden ones', async () => {
    store.reviews = [
      review({ reportedAt: new Date(), reportReason: 'ABUSE' }),
      review({ id: 'rev-2', status: 'HIDDEN', hiddenReason: 'FAKE' }),
    ];
    expect((await listReviewsForAdmin('REPORTED')).map((r) => r.id)).toEqual([
      'rev-1',
    ]);
    expect((await listReviewsForAdmin('HIDDEN')).map((r) => r.id)).toEqual([
      'rev-2',
    ]);
  });

  it('says how a failed code answered and how many accounts tried it', async () => {
    store.reviews = [
      review({ status: 'HELD', basis: 'FAILED_CODE', codeId: 'code-x' }),
    ];
    store.attempts = ['u1', 'u2', 'u3', 'u4', 'u5'].map((userId) => ({
      userId,
      codeId: 'code-x',
      answer: 'USED',
    }));
    const [row] = await listReviewsForAdmin('HELD');
    expect(row!.failedCode).toEqual({
      answer: 'USED',
      codeStatus: 'REDEEMED',
      accounts: 5,
    });
  });
});

describe('the admin routes', () => {
  const params = { params: Promise.resolve({ reviewId: 'rev-1' }) };
  const list = (query = '') =>
    GET(
      new NextRequest(`http://localhost/api/admin/resellers/reviews${query}`)
    );
  const patch = (body: unknown) =>
    PATCH(
      new NextRequest('http://localhost/api/admin/resellers/reviews/rev-1', {
        method: 'PATCH',
        body: JSON.stringify(body),
        headers: { 'content-type': 'application/json' },
      }),
      params
    );

  it('are for admins only', async () => {
    mockAdmin.mockRejectedValue(new AuthError('No', 'FORBIDDEN', 403));
    expect((await list()).status).toBe(403);
    expect((await patch({ action: 'APPROVE' })).status).toBe(403);
    expect(store.audits).toEqual([]);
  });

  it('list with the open counts, held by default', async () => {
    store.reviews = [
      review({ status: 'HELD' }),
      review({ id: 'rev-2', reportedAt: new Date() }),
      review({ id: 'rev-3', status: 'DELETED' }),
    ];
    const body = await (await list()).json();
    expect(body.reviews.map((r: Row) => r['id'])).toEqual(['rev-1']);
    expect(body.open).toBe(2);
    expect((await list('?filter=nonsense')).status).toBe(400);
  });

  it.each([
    ['no reason', { action: 'HIDE', note: NOTE }],
    ['a reason that is not one of four', { ...hide, reason: 'NEGATIVE' }],
    ['a short note', { ...hide, note: 'too short' }],
    ['an unknown action', { action: 'DELETE' }],
  ])('refuse %s', async (_, body) => {
    expect((await patch(body)).status).toBe(400);
    expect(only()['status']).toBe('PUBLISHED');
  });

  it('decide', async () => {
    const response = await patch(hide);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(only()['status']).toBe('HIDDEN');
  });
});
