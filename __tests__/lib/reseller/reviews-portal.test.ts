/**
 * @jest-environment node
 */

/**
 * The reseller's side of reviews (Stage 2): the published ones about themselves, one reply each and
 * a report. Nothing that leads back to a customer record.
 */

jest.mock('server-only', () => ({}));

const mockReviewsOn = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  ...jest.requireActual('@/lib/reseller/config'),
  isResellerReviewsEnabled: () => mockReviewsOn(),
}));
const mockReseller = jest.fn();
jest.mock('@/lib/reseller/guard', () => ({
  requireReseller: () => mockReseller(),
}));
const mockLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockLimit(...a),
}));
jest.mock('@/lib/db/prisma', () => {
  const prisma: Record<string, any> = {
    $transaction: jest.fn(),
    resellerReview: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    resellerCode: { findMany: jest.fn() },
    resellerProfile: { findUnique: jest.fn() },
    user: { findMany: jest.fn() },
    notification: { createMany: jest.fn() },
  };
  return { prisma };
});

import { NextRequest } from 'next/server';

import { PUT as putReply } from '@/app/api/reseller/reviews/[reviewId]/reply/route';
import { POST as postReport } from '@/app/api/reseller/reviews/[reviewId]/report/route';
import { GET } from '@/app/api/reseller/reviews/route';
import { prisma } from '@/lib/db/prisma';
import {
  REVIEW_REASONS,
  listReviewsForReseller,
  reportReview,
  setReviewReply,
} from '@/lib/reseller/reviews';

const mockDb = prisma as any;

const row = (over: Record<string, unknown> = {}) => ({
  id: 'rev-1',
  authorUserId: 'author-secret',
  authorDisplay: 'S***',
  authorCountry: 'TH',
  createdAt: new Date('2026-12-10T00:00:00.000Z'),
  rating: 4,
  body: 'Fast',
  replyBody: null,
  reportedAt: null,
  ...over,
});

const dto = {
  id: 'rev-1',
  authorDisplay: 'S***',
  authorCountry: 'TH',
  month: '2026-12',
  activated: false,
  rating: 4,
  body: 'Fast',
  replyBody: null,
  reported: false,
};

beforeEach(() => {
  jest.resetAllMocks();
  mockReviewsOn.mockResolvedValue(true);
  mockReseller.mockResolvedValue({
    session: { user: { id: 'reseller-user' } },
    reseller: { id: 'res-1' },
  });
  mockLimit.mockResolvedValue({ success: true });
  mockDb.$transaction.mockImplementation(
    async (cb: (tx: typeof mockDb) => unknown) => cb(mockDb)
  );
  mockDb.resellerReview.findFirst.mockResolvedValue(row());
  mockDb.resellerReview.findMany.mockResolvedValue([row()]);
  mockDb.resellerReview.count.mockResolvedValue(1);
  mockDb.resellerReview.update.mockImplementation(async ({ data }: any) =>
    row(data)
  );
  mockDb.resellerReview.updateMany.mockResolvedValue({ count: 1 });
  mockDb.resellerCode.findMany.mockResolvedValue([]);
  mockDb.resellerProfile.findUnique.mockResolvedValue({
    partnerHandle: 'TONY',
    ratingCount: 3,
    ratingSum: 13,
  });
  mockDb.user.findMany.mockResolvedValue([{ id: 'admin-1' }]);
});

describe('listReviewsForReseller', () => {
  it('lists only the published reviews of this reseller, with exact fields', async () => {
    await expect(listReviewsForReseller('res-1', 1)).resolves.toEqual({
      reviews: [dto],
      page: 1,
      totalPages: 1,
    });
    expect(mockDb.resellerReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { resellerId: 'res-1', status: 'PUBLISHED' },
      })
    );
  });

  // `?page=1e20` on the public page must not reach the database as an impossible offset.
  it('caps an absurd page number', async () => {
    const { page } = await listReviewsForReseller('res-1', 1e20);
    expect(page).toBe(500);
    expect(mockDb.resellerReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 4990 })
    );
  });

  it('says which ones are already reported', async () => {
    mockDb.resellerReview.findMany.mockResolvedValue([
      row({ reportedAt: new Date() }),
    ]);
    const { reviews } = await listReviewsForReseller('res-1', 1);
    expect(reviews[0]!.reported).toBe(true);
  });
});

describe('setReviewReply', () => {
  it('sets, changes and removes the reply, cleaned', async () => {
    await expect(
      setReviewReply('res-1', 'rev-1', '  Thank you\u202E  ')
    ).resolves.toMatchObject({ replyBody: 'Thank you' });
    expect(mockDb.resellerReview.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'rev-1' },
        data: { replyBody: 'Thank you', repliedAt: expect.any(Date) },
      })
    );
    await setReviewReply('res-1', 'rev-1', null);
    expect(mockDb.resellerReview.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: { replyBody: null, repliedAt: null },
      })
    );
  });

  it('refuses contact details, never holding the reply', async () => {
    await expect(
      setReviewReply('res-1', 'rev-1', 'LINE: tony.gold')
    ).rejects.toMatchObject({ status: 422, code: 'REPLY_HAS_CONTACT' });
    expect(mockDb.resellerReview.update).not.toHaveBeenCalled();
  });

  it("answers 404 for another reseller's review or one not published", async () => {
    mockDb.resellerReview.findFirst.mockResolvedValue(null);
    await expect(setReviewReply('res-1', 'rev-9', 'Hi')).rejects.toMatchObject({
      status: 404,
    });
    expect(mockDb.resellerReview.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'rev-9', resellerId: 'res-1', status: 'PUBLISHED' },
      })
    );
  });
});

describe('reportReview', () => {
  it('allows the four reasons only', () => {
    expect(REVIEW_REASONS).toEqual([
      'PERSONAL_DATA',
      'ABUSE',
      'OFF_TOPIC',
      'FAKE',
    ]);
  });

  it('records the report and tells the admins, changing nothing public', async () => {
    await expect(
      reportReview('res-1', 'rev-1', 'ABUSE', 'rude words')
    ).resolves.toMatchObject({ reported: true, rating: 4, body: 'Fast' });
    expect(mockDb.resellerReview.updateMany).toHaveBeenCalledWith({
      where: { id: 'rev-1', reportedAt: null },
      data: {
        reportedAt: expect.any(Date),
        reportReason: 'ABUSE',
        reportNote: 'rude words',
      },
    });
    expect(mockDb.notification.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: 'admin-1',
          link: '/admin/resellers/reviews',
        }),
      ],
    });
  });

  it('changes nothing and sends no second notice while a report is open', async () => {
    mockDb.resellerReview.updateMany.mockResolvedValue({ count: 0 });
    mockDb.resellerReview.findFirst.mockResolvedValue(
      row({ reportedAt: new Date() })
    );
    await expect(
      reportReview('res-1', 'rev-1', 'FAKE', null)
    ).resolves.toMatchObject({ reported: true });
    expect(mockDb.notification.createMany).not.toHaveBeenCalled();
  });

  it("answers 404 for another reseller's review", async () => {
    mockDb.resellerReview.findFirst.mockResolvedValue(null);
    await expect(
      reportReview('res-1', 'rev-9', 'FAKE', null)
    ).rejects.toMatchObject({ status: 404 });
    expect(mockDb.resellerReview.updateMany).not.toHaveBeenCalled();
  });
});

describe('the portal routes', () => {
  const params = { params: Promise.resolve({ reviewId: 'rev-1' }) };
  const send = (method: string, path: string, body?: unknown) =>
    new NextRequest(`http://localhost/api/reseller/reviews${path}`, {
      method,
      ...(body !== undefined && { body: JSON.stringify(body) }),
      headers: { 'content-type': 'application/json' },
    });
  const list = (query = '') => GET(send('GET', query));
  const reply = (body: unknown) =>
    putReply(send('PUT', '/rev-1/reply', body), params);
  const report = (body: unknown) =>
    postReport(send('POST', '/rev-1/report', body), params);

  it('lists with the rating of the reseller of the session', async () => {
    const response = await list('?page=2');
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toMatchObject({
      page: 2,
      ratingCount: 3,
      ratingAverage: 4.3,
    });
    expect(JSON.stringify(body)).not.toMatch(/author-secret|authorUserId/);
  });

  it('are not there while reviews are off', async () => {
    mockReviewsOn.mockResolvedValue(false);
    expect((await list()).status).toBe(404);
    expect((await reply({ body: 'Hi' })).status).toBe(404);
    expect((await report({ reason: 'FAKE' })).status).toBe(404);
    expect(mockDb.resellerReview.findMany).not.toHaveBeenCalled();
    expect(mockDb.resellerReview.update).not.toHaveBeenCalled();
    expect(mockDb.resellerReview.updateMany).not.toHaveBeenCalled();
  });

  it('take a strict body and a budget', async () => {
    expect((await reply({ body: 'Hi' })).status).toBe(200);
    expect((await report({ reason: 'FAKE', note: null })).status).toBe(200);
    expect((await reply({ body: 'x'.repeat(501) })).status).toBe(400);
    expect((await reply({ body: 'Hi', resellerId: 'res-2' })).status).toBe(400);
    expect((await report({ reason: 'NEGATIVE' })).status).toBe(400);
    expect(mockLimit).toHaveBeenCalledWith('reseller-user', {
      limit: 30,
      windowSeconds: 3600,
      prefix: 'reseller:review-reply',
    });
    mockLimit.mockResolvedValue({ success: false, reset: 10 });
    expect((await reply({ body: 'Hi' })).status).toBe(429);
  });
});
