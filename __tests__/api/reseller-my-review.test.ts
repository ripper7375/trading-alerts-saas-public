/**
 * @jest-environment node
 */

/**
 * /api/reseller/reviews/mine (Stage 2): the signed-in customer's own review and the list of
 * resellers they are asked to rate.
 */

jest.mock('server-only', () => ({}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
const mockReviewsOn = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  ...jest.requireActual('@/lib/reseller/config'),
  isResellerReviewsEnabled: () => mockReviewsOn(),
}));
const mockEligibility = jest.fn();
jest.mock('@/lib/reseller/review-eligibility', () => ({
  reviewEligibility: (...a: unknown[]) => mockEligibility(...a),
}));
const mockLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockLimit(...a),
}));
jest.mock('@/lib/db/prisma', () => {
  const prisma: Record<string, any> = {
    $queryRaw: jest.fn(async () => []),
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(prisma)),
    user: { findUnique: jest.fn(), findMany: jest.fn() },
    resellerProfile: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    resellerCode: { findMany: jest.fn() },
    resellerCodeAttempt: { findMany: jest.fn() },
    resellerReview: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      aggregate: jest.fn(),
    },
    notification: { createMany: jest.fn() },
  };
  return { prisma };
});

import { NextRequest } from 'next/server';

import { DELETE, GET, PUT } from '@/app/api/reseller/reviews/mine/route';
import { prisma } from '@/lib/db/prisma';

const mockDb = prisma as any;

const BASE = 'http://localhost/api/reseller/reviews/mine';
const AT = new Date('2026-12-26T00:00:00.000Z');

const row = (over: Record<string, unknown> = {}) => ({
  id: 'rev-1',
  resellerId: 'res-1',
  authorUserId: 'u1',
  codeId: 'code-secret',
  rating: 5,
  body: 'Great',
  status: 'PUBLISHED',
  replyBody: null,
  updatedAt: AT,
  ...over,
});

const full = {
  allowed: true,
  maxStars: 5,
  held: false,
  codeId: 'code-secret',
  country: 'TH',
};

async function answer(response: Response) {
  const text = await response.text();
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(text).not.toMatch(/codeId|code-secret|authorUserId|res-1/);
  return { status: response.status, body: JSON.parse(text) };
}
const get = async (query = '') =>
  answer(await GET(new NextRequest(`${BASE}${query}`)));
const put = async (body: unknown) =>
  answer(
    await PUT(
      new NextRequest(BASE, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    )
  );
const remove = async (query = '?handle=TONY') =>
  answer(
    await DELETE(new NextRequest(`${BASE}${query}`, { method: 'DELETE' }))
  );

beforeEach(() => {
  jest.resetAllMocks();
  mockSession.mockResolvedValue({ user: { id: 'u1' } });
  mockReviewsOn.mockResolvedValue(true);
  mockEligibility.mockResolvedValue(full);
  mockLimit.mockResolvedValue({ success: true });
  mockDb.$queryRaw.mockResolvedValue([]);
  mockDb.$transaction.mockImplementation(
    async (cb: (tx: typeof mockDb) => unknown) => cb(mockDb)
  );
  mockDb.user.findUnique.mockResolvedValue({
    isActive: true,
    deletedAt: null,
    name: 'Somchai',
  });
  mockDb.user.findMany.mockResolvedValue([]);
  mockDb.resellerProfile.findUnique.mockResolvedValue({
    id: 'res-1',
    userId: 'reseller-user',
    partnerHandle: 'TONY',
  });
  mockDb.resellerReview.findUnique.mockResolvedValue(null);
  mockDb.resellerReview.create.mockImplementation(async ({ data }: any) =>
    row(data)
  );
  mockDb.resellerReview.update.mockResolvedValue(row());
  mockDb.resellerReview.aggregate.mockResolvedValue({
    _count: { _all: 1 },
    _sum: { rating: 5 },
  });
});

describe('who may call it', () => {
  it('answers 401 without a session and reads nothing', async () => {
    mockSession.mockResolvedValue(null);
    for (const call of [
      () => get(),
      () => put({ handle: 'TONY', rating: 5 }),
      () => remove(),
    ]) {
      expect((await call()).status).toBe(401);
    }
    expect(mockDb.resellerProfile.findUnique).not.toHaveBeenCalled();
    expect(mockLimit).not.toHaveBeenCalled();
  });

  it.each([
    [{ isActive: false, deletedAt: null }],
    [{ isActive: true, deletedAt: AT }],
    [null],
  ])('refuses the account %o', async (account) => {
    mockDb.user.findUnique.mockResolvedValue(account);
    for (const call of [
      () => get('?handle=TONY'),
      () => put({ handle: 'TONY', rating: 5 }),
      () => remove(),
    ]) {
      expect(await call()).toMatchObject({
        status: 403,
        body: { code: 'ACCOUNT_INACTIVE' },
      });
    }
    expect(mockDb.resellerReview.create).not.toHaveBeenCalled();
  });

  it('is not there while reviews are off', async () => {
    mockReviewsOn.mockResolvedValue(false);
    for (const call of [
      () => get(),
      () => get('?handle=TONY'),
      () => put({ handle: 'TONY', rating: 5 }),
      () => remove(),
    ]) {
      expect((await call()).status).toBe(404);
    }
    expect(mockDb.resellerReview.create).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown handle', async () => {
    mockDb.resellerProfile.findUnique.mockResolvedValue(null);
    expect((await get('?handle=NOBODY')).status).toBe(404);
    expect((await put({ handle: 'NOBODY', rating: 5 })).status).toBe(404);
    expect((await remove('?handle=NOBODY')).status).toBe(404);
    expect((await get('?handle=a-b')).status).toBe(404);
  });

  it('looks a handle up whatever its case and @', async () => {
    await get('?handle=%40tony');
    expect(mockDb.resellerProfile.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { partnerHandle: 'TONY' } })
    );
  });
});

describe('GET ?handle=', () => {
  it('says what the customer may do, with their review', async () => {
    mockDb.resellerReview.findUnique.mockResolvedValue(row());
    expect((await get('?handle=TONY')).body).toEqual({
      allowed: true,
      maxStars: 5,
      held: false,
      review: {
        rating: 5,
        body: 'Great',
        status: 'PUBLISHED',
        replyBody: null,
        updatedAt: AT.toISOString(),
      },
    });
  });

  it('says why not, and when', async () => {
    mockEligibility.mockResolvedValue({
      allowed: false,
      reason: 'TOO_EARLY',
      openFrom: AT,
    });
    expect((await get('?handle=TONY')).body).toEqual({
      allowed: false,
      reason: 'TOO_EARLY',
      openFrom: AT.toISOString(),
      review: null,
    });
  });

  it('shows a deleted review as none', async () => {
    mockDb.resellerReview.findUnique.mockResolvedValue(
      row({ status: 'DELETED' })
    );
    expect((await get('?handle=TONY')).body.review).toBeNull();
  });
});

describe('GET (whom to rate)', () => {
  it('lists resellers the customer may rate and has not answered', async () => {
    mockDb.resellerCode.findMany.mockResolvedValue([
      { resellerId: 'res-1' },
      { resellerId: 'res-answered' },
      { resellerId: 'res-early' },
      { resellerId: 'res-1' },
    ]);
    mockDb.resellerCodeAttempt.findMany.mockResolvedValue([
      { resellerId: 'res-failed' },
    ]);
    mockDb.resellerReview.findMany.mockResolvedValue([
      { resellerId: 'res-answered' },
    ]);
    mockEligibility.mockImplementation(async (_u: string, id: string) =>
      id === 'res-early'
        ? { allowed: false, reason: 'TOO_EARLY', openFrom: null }
        : full
    );
    mockDb.resellerProfile.findMany.mockResolvedValue([
      { partnerHandle: 'ANNA' },
      { partnerHandle: 'TONY' },
    ]);

    expect((await get()).body).toEqual({
      prompts: [{ partnerHandle: 'ANNA' }, { partnerHandle: 'TONY' }],
    });
    expect(mockDb.resellerProfile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['res-1', 'res-failed'] } },
      })
    );
    expect(mockDb.resellerReview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { authorUserId: 'u1' } })
    );
  });

  it('is empty for someone who never used a code', async () => {
    mockDb.resellerCode.findMany.mockResolvedValue([]);
    mockDb.resellerCodeAttempt.findMany.mockResolvedValue([]);
    mockDb.resellerReview.findMany.mockResolvedValue([]);
    expect((await get()).body).toEqual({ prompts: [] });
    expect(mockDb.resellerProfile.findMany).not.toHaveBeenCalled();
  });
});

describe('PUT', () => {
  it('saves and answers the review', async () => {
    const { status, body } = await put({
      handle: 'TONY',
      rating: 5,
      body: 'Great',
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({ rating: 5, status: 'PUBLISHED' });
    expect(mockDb.resellerReview.create).toHaveBeenCalled();
    expect(mockLimit).toHaveBeenCalledWith('u1', {
      limit: 10,
      windowSeconds: 3600,
      prefix: 'reseller:review',
    });
  });

  it.each([
    ['0 stars', { handle: 'TONY', rating: 0 }],
    ['6 stars', { handle: 'TONY', rating: 6 }],
    ['half a star', { handle: 'TONY', rating: 2.5 }],
    ['501 characters', { handle: 'TONY', rating: 5, body: 'x'.repeat(501) }],
    ['an extra field', { handle: 'TONY', rating: 5, status: 'PUBLISHED' }],
    ['no handle', { rating: 5 }],
  ])('refuses %s', async (_, payload) => {
    expect((await put(payload)).status).toBe(400);
    expect(mockDb.resellerReview.create).not.toHaveBeenCalled();
  });

  it('refuses 2 stars without a comment', async () => {
    expect(await put({ handle: 'TONY', rating: 2 })).toMatchObject({
      status: 422,
      body: { code: 'COMMENT_REQUIRED' },
    });
  });

  it('refuses the 11th write in an hour', async () => {
    mockLimit.mockResolvedValue({ success: false, reset: 100 });
    expect((await put({ handle: 'TONY', rating: 5 })).status).toBe(429);
    expect((await remove()).status).toBe(429);
    expect(mockDb.resellerReview.create).not.toHaveBeenCalled();
  });
});

describe('DELETE', () => {
  it('deletes and answers ok', async () => {
    mockDb.resellerReview.findUnique.mockResolvedValue(row());
    expect(await remove()).toEqual({ status: 200, body: { ok: true } });
    expect(mockDb.resellerReview.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'DELETED' }),
      })
    );
  });
});
