/**
 * @jest-environment node
 */

/**
 * PUT /api/admin/resellers/[id]/public-listing (Milestone 6d): the admin gate fails closed before
 * any database access, nothing is published without recorded consent, only an ACTIVE reseller can
 * be published, every change writes a PUBLIC_LISTING_UPDATED audit row (flags, never free text),
 * and the preview is the exact buyer card.
 */

import { NextRequest } from 'next/server';

jest.mock('server-only', () => ({}));

const audit: Array<Record<string, unknown>> = [];
let profile: { id: string; userId: string; status: string } | null;
let listing: Record<string, unknown> | null;
let application: Record<string, unknown> | null;
let contracts: Array<Record<string, unknown>>;

function directoryRow() {
  return {
    partnerHandle: 'TONY',
    country: 'TH',
    status: profile?.status,
    primaryPlatform: 'TIKTOK',
    primaryChannelUrl: 'https://tiktok.com/@tony',
    contracts,
    publicListing: listing,
  };
}

const prismaStub: any = {
  resellerProfile: {
    findUnique: jest.fn(async (args: any) =>
      !profile || args.where.id !== profile.id
        ? null
        : args.select?.partnerHandle
          ? directoryRow()
          : { ...profile }
    ),
  },
  resellerPublicListing: {
    findUnique: jest.fn(async () => listing),
    upsert: jest.fn(async ({ create, update }: any) => {
      listing = {
        id: 'listing-1',
        updatedAt: new Date('2026-12-21T01:00:00.000Z'),
        createdAt: new Date('2026-12-21T01:00:00.000Z'),
        ...(listing ?? create),
        ...(listing ? update : {}),
      };
      return listing;
    }),
  },
  resellerApplication: { findFirst: jest.fn(async () => application) },
  resellerAuditLog: {
    create: jest.fn(async ({ data }: any) => {
      audit.push(data);
    }),
  },
  $transaction: jest.fn(async (fn: any) => fn(prismaStub)),
};
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return prismaStub;
  },
}));

let sessionUser: { id: string; role: string } | null = null;
jest.mock('@/lib/auth/session', () => {
  const { AuthError } = require('@/lib/auth/errors');
  return {
    requireAdmin: jest.fn(async () => {
      if (!sessionUser)
        throw new AuthError('Unauthorized', 'UNAUTHORIZED', 401);
      if (sessionUser.role !== 'ADMIN')
        throw new AuthError('Forbidden', 'FORBIDDEN', 403);
      return { user: sessionUser };
    }),
  };
});
jest.mock('@/lib/money-service/write-routes', () => ({
  MoneyServiceError: class extends Error {},
  forwardWriteRequestToMoneyService: jest.fn(),
}));
jest.mock('@/lib/reseller/config', () => ({
  ResellerPricingUnsetError: class extends Error {},
  resellerPricingUnsetBody: () => ({}),
}));

import { GET, PUT } from '@/app/api/admin/resellers/[id]/public-listing/route';

const ctx = (id = 'res-1') => ({ params: Promise.resolve({ id }) });

function put(body: unknown): NextRequest {
  return new NextRequest(
    'http://localhost:3000/api/admin/resellers/res-1/public-listing',
    {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
}

const GOOD = {
  isPublished: true,
  displayName: 'Tony Gold Deals',
  publicContactChannel: 'LINE',
  publicContactHandle: '@tonygold',
  consentConfirmed: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  audit.length = 0;
  sessionUser = { id: 'admin-1', role: 'ADMIN' };
  profile = { id: 'res-1', userId: 'user-1', status: 'ACTIVE' };
  listing = null;
  application = null;
  contracts = [
    {
      status: 'ACTIVE',
      startDate: new Date('2026-03-15T00:00:00.000Z'),
      endDate: new Date(Date.now() + 100 * 86_400_000),
    },
  ];
});

describe('admin gate (fail closed)', () => {
  it.each([
    [null, 401],
    [{ id: 'u', role: 'USER' }, 403],
  ])(
    'refuses %j with %i before touching the database',
    async (user, status) => {
      sessionUser = user;

      const put_ = await PUT(put(GOOD), ctx());
      const get_ = await GET(
        new NextRequest(
          'http://localhost:3000/api/admin/resellers/res-1/public-listing'
        ),
        ctx()
      );

      expect(put_.status).toBe(status);
      expect(get_.status).toBe(status);
      expect(prismaStub.$transaction).not.toHaveBeenCalled();
      expect(prismaStub.resellerProfile.findUnique).not.toHaveBeenCalled();
      expect(audit).toEqual([]);
    }
  );
});

describe('PUT: publishing', () => {
  it('publishes with confirmed consent, records it, writes one audit row and returns the buyer card', async () => {
    const response = await PUT(put(GOOD), ctx());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(listing).toMatchObject({
      resellerId: 'res-1',
      isPublished: true,
      displayName: 'Tony Gold Deals',
      publicContactChannel: 'LINE',
      publicContactHandle: '@tonygold',
      updatedBy: 'admin-1',
    });
    expect(listing?.['consentedAt']).toBeInstanceOf(Date);
    expect(body.listedInBrowse).toBe(true);
    expect(body.preview).toMatchObject({
      partnerHandle: 'TONY',
      status: 'VERIFIED_ACTIVE',
      displayName: 'Tony Gold Deals',
      publicContactHandle: '@tonygold',
      verifiedSinceYearMonth: '2026-03',
    });

    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      resellerId: 'res-1',
      actorId: 'admin-1',
      actorRole: 'ADMIN',
      action: 'PUBLIC_LISTING_UPDATED',
      entityType: 'ResellerPublicListing',
    });
    // flags only: no display name, no handle in the audit row
    expect(JSON.stringify(audit[0]!['metadata'])).not.toMatch(
      /Tony Gold|tonygold/
    );
    expect(audit[0]!['metadata']).toMatchObject({
      isPublished: true,
      wasPublished: false,
      consentNewlyConfirmed: true,
    });
  });

  it('NEVER publishes without consent, even when the application said yes', async () => {
    application = {
      publicDirectoryConsent: true,
      publicContactChannel: 'LINE',
      publicContactHandle: '@fromform',
    };

    const response = await PUT(
      put({ ...GOOD, consentConfirmed: false }),
      ctx()
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      code: 'CONSENT_REQUIRED',
    });
    expect(listing).toBeNull();
    expect(audit).toEqual([]);
  });

  it('keeps an earlier recorded consent, so a later edit needs no new tick', async () => {
    listing = {
      id: 'listing-1',
      resellerId: 'res-1',
      isPublished: false,
      consentedAt: new Date('2026-12-01T00:00:00.000Z'),
      displayName: null,
      publicContactChannel: null,
      publicContactHandle: null,
      updatedAt: new Date(),
      createdAt: new Date(),
    };

    const response = await PUT(
      put({ ...GOOD, consentConfirmed: undefined }),
      ctx()
    );

    expect(response.status).toBe(200);
    expect((listing?.['consentedAt'] as Date).toISOString()).toBe(
      '2026-12-01T00:00:00.000Z'
    );
    expect(audit[0]!['metadata']).toMatchObject({
      consentNewlyConfirmed: false,
    });
  });

  it.each(['PENDING_ONBOARDING', 'SUSPENDED', 'TERMINATED'])(
    'will not publish a %s reseller',
    async (status) => {
      profile = { id: 'res-1', userId: 'user-1', status };
      const response = await PUT(put(GOOD), ctx());
      expect(response.status).toBe(409);
      expect(listing).toBeNull();
    }
  );

  it('lets an Admin UNPUBLISH a suspended reseller (and the card then shows only the warning)', async () => {
    listing = {
      id: 'listing-1',
      resellerId: 'res-1',
      isPublished: true,
      consentedAt: new Date('2026-12-01T00:00:00.000Z'),
      displayName: 'Tony Gold Deals',
      publicContactChannel: 'LINE',
      publicContactHandle: '@tonygold',
      updatedAt: new Date(),
      createdAt: new Date(),
    };
    profile = { id: 'res-1', userId: 'user-1', status: 'SUSPENDED' };

    const response = await PUT(
      put({
        isPublished: false,
        displayName: 'Tony Gold Deals',
        publicContactChannel: 'LINE',
        publicContactHandle: '@tonygold',
      }),
      ctx()
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(listing?.['isPublished']).toBe(false);
    expect(body.preview).toEqual({
      partnerHandle: 'TONY',
      country: 'TH',
      status: 'SUSPENDED',
    });
    expect(audit[0]!['metadata']).toMatchObject({
      wasPublished: true,
      isPublished: false,
    });
  });

  it('answers 404 for an unknown reseller', async () => {
    const response = await PUT(put(GOOD), ctx('nope'));
    expect(response.status).toBe(404);
  });
});

describe('PUT: input validation', () => {
  it.each([
    ['a link as the handle', { publicContactHandle: 'https://t.me/tony' }],
    ['a scheme-less link', { publicContactHandle: 'www.t.me/tony' }],
    ['spaces in the handle', { publicContactHandle: '@my channel' }],
    [
      'a handle over 100 characters',
      { publicContactHandle: '@' + 'a'.repeat(100) },
    ],
    ['a display name over 100 characters', { displayName: 'x'.repeat(101) }],
    ['an unknown chat app', { publicContactChannel: 'SMS' }],
    ['a channel without a handle', { publicContactHandle: '' }],
    ['a handle without a channel', { publicContactChannel: '' }],
    ['an unknown field (a legal name)', { fullLegalName: 'Somchai' }],
  ])('refuses %s', async (_label, patch) => {
    const response = await PUT(put({ ...GOOD, ...patch }), ctx());
    expect(response.status).toBe(400);
    expect(listing).toBeNull();
    expect(audit).toEqual([]);
  });

  it('accepts a listing with no chat contact at all (a brand name only)', async () => {
    const response = await PUT(
      put({
        isPublished: true,
        displayName: 'Tony',
        publicContactChannel: '',
        publicContactHandle: '',
        consentConfirmed: true,
      }),
      ctx()
    );
    expect(response.status).toBe(200);
    expect(listing).toMatchObject({
      publicContactChannel: null,
      publicContactHandle: null,
    });
  });
});

describe('GET: the form data', () => {
  it('returns the application consent hint, the listing and the preview', async () => {
    application = {
      publicDirectoryConsent: true,
      publicContactChannel: 'TELEGRAM',
      publicContactHandle: '@tonygold',
    };

    const response = await GET(
      new NextRequest(
        'http://localhost:3000/api/admin/resellers/res-1/public-listing'
      ),
      ctx()
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.listing).toBeNull();
    expect(body.applicationHint).toEqual(application);
    // not auto-published: the hint is only a hint
    expect(body.listedInBrowse).toBe(false);
    expect(body.preview).toEqual({
      partnerHandle: 'TONY',
      country: 'TH',
      status: 'VERIFIED_ACTIVE',
    });
    expect(body.canPublish).toBe(true);
  });
});
