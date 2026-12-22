/**
 * @jest-environment node
 */

/**
 * Pre-publish video review, publish window, ad-code storage / reveal and strikes (Reseller
 * Milestone 4). The database is mocked; the SQL CHECKs behind these rules run in the gated
 * Postgres spec of the migration.
 */

jest.mock('server-only', () => ({}));

const mockDb: Record<string, Record<string, jest.Mock>> = {
  resellerProfile: { findUnique: jest.fn(), update: jest.fn() },
  resellerContract: { findFirst: jest.fn() },
  resellerVideoSubmission: {
    findUnique: jest.fn(),
    findUniqueOrThrow: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn(),
  },
  resellerAuditLog: { create: jest.fn() },
};
const mockTransaction = jest.fn((fn: (tx: unknown) => unknown) => fn(mockDb));
jest.mock('@/lib/db/prisma', () => ({
  prisma: new Proxy(
    {},
    {
      get: (_t, key: string) =>
        key === '$transaction' ? mockTransaction : mockDb[key],
    }
  ),
}));

import { encryptPaymentDetails } from '@/lib/affiliate/payment-details-crypto';
import {
  VIDEO_CHECK_KEYS,
  patchVideoSchema,
} from '@/lib/reseller/admin-schemas';
import {
  AD_CODE_MAX_DAYS,
  adCodeWindowError,
  patchVideo,
  publishWindowError,
  purgeExpiredAdCodes,
  revealAdCode,
  submitVideo,
} from '@/lib/reseller/video-ops';

const DAY = 86_400_000;
const NOW = new Date('2026-12-16T09:00:00.000Z');
const video = mockDb['resellerVideoSubmission']!;
const audit = mockDb['resellerAuditLog']!;

const allChecks = Object.fromEntries(VIDEO_CHECK_KEYS.map((k) => [k, true]));
const row = (over: Record<string, unknown> = {}) => ({
  id: 'vid-1',
  resellerId: 'res-1',
  contractId: 'con-1',
  platform: 'TIKTOK',
  title: 'Gold basics',
  captionText: null,
  draftUrl: 'https://example.com/draft',
  publishedUrl: null,
  publishedAt: null,
  status: 'DRAFT_SUBMITTED',
  prePublishApproved: false,
  ...Object.fromEntries(VIDEO_CHECK_KEYS.map((k) => [k, false])),
  reviewedBy: null,
  reviewedAt: null,
  reviewNotes: null,
  sparkAdsRequestedAt: null,
  sparkAdsAuthCodeEncrypted: null,
  sparkAdsExpiresAt: null,
  metaPartnershipCodeEncrypted: null,
  metaPartnershipExpiresAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(NOW);
  video['updateMany']!.mockResolvedValue({ count: 1 });
  video['findUniqueOrThrow']!.mockResolvedValue(row());
  audit['create']!.mockResolvedValue({});
});
afterEach(() => jest.useRealTimers());

describe('publishWindowError', () => {
  const base = {
    reviewedAt: new Date('2026-12-10T00:00:00.000Z'),
    startDate: new Date('2026-12-01T00:00:00.000Z'),
    endDate: new Date('2027-12-01T00:00:00.000Z'),
    now: NOW,
  };
  it('accepts a date after the review, inside the term, not in the future', () => {
    expect(
      publishWindowError({
        ...base,
        publishedAt: new Date('2026-12-12T00:00:00.000Z'),
      })
    ).toBeNull();
    // exactly at the review instant is allowed (publishedAt >= reviewedAt)
    expect(
      publishWindowError({ ...base, publishedAt: base.reviewedAt })
    ).toBeNull();
  });
  it.each([
    [
      'before the review',
      '2026-12-09T23:59:59.000Z',
      'PUBLISHED_BEFORE_APPROVAL',
    ],
    ['in the future', '2026-12-17T00:00:00.000Z', 'PUBLISH_DATE_IN_FUTURE'],
    ['not a date', 'nope', 'INVALID_INPUT'],
  ])('refuses a date %s', (_n, value, code) => {
    expect(
      publishWindowError({ ...base, publishedAt: new Date(value) })?.code
    ).toBe(code);
  });
  it('refuses a date outside the contract term', () => {
    expect(
      publishWindowError({
        ...base,
        reviewedAt: new Date('2026-11-01T00:00:00.000Z'),
        publishedAt: new Date('2026-11-15T00:00:00.000Z'),
      })?.code
    ).toBe('PUBLISHED_OUTSIDE_CONTRACT');
  });
});

describe('adCodeWindowError', () => {
  it('needs a future expiry within 60 days (+1 day of tolerance)', () => {
    const at = (days: number) => new Date(NOW.getTime() + days * DAY);
    expect(
      adCodeWindowError({ expiresAt: at(45), requestedAt: null, now: NOW })
    ).toBeNull();
    expect(
      adCodeWindowError({
        expiresAt: at(AD_CODE_MAX_DAYS),
        requestedAt: null,
        now: NOW,
      })
    ).toBeNull();
    expect(
      adCodeWindowError({ expiresAt: at(-1), requestedAt: null, now: NOW })
    ).toMatch(/expired/);
    expect(
      adCodeWindowError({ expiresAt: at(90), requestedAt: null, now: NOW })
    ).toMatch(/60 days/);
  });
  it('holds the whole validity to 30-60 days when the request date is given', () => {
    const requestedAt = new Date(NOW.getTime() - 10 * DAY);
    expect(
      adCodeWindowError({
        expiresAt: new Date(NOW.getTime() + 25 * DAY),
        requestedAt,
        now: NOW,
      })
    ).toBeNull(); // 35 days in total
    expect(
      adCodeWindowError({
        expiresAt: new Date(NOW.getTime() + 5 * DAY),
        requestedAt,
        now: NOW,
      })
    ).toMatch(/30 to 60 days/); // 15 days in total
    expect(
      adCodeWindowError({
        expiresAt: new Date(NOW.getTime() + 20 * DAY),
        requestedAt: new Date(NOW.getTime() + DAY),
        now: NOW,
      })
    ).toMatch(/future/);
  });
});

describe('patchVideoSchema', () => {
  const review = {
    action: 'review',
    videoId: 'v',
    decision: 'APPROVE',
    ...allChecks,
  };
  it('approves only with all 7 checks true', () => {
    expect(patchVideoSchema.safeParse(review).success).toBe(true);
    for (const key of VIDEO_CHECK_KEYS) {
      expect(
        patchVideoSchema.safeParse({ ...review, [key]: false }).success
      ).toBe(false);
    }
  });
  it('needs notes for a change request or a rejection', () => {
    for (const decision of ['REQUEST_CHANGES', 'REJECT']) {
      const body = { ...review, decision, checkUtmLinkPlaced: false };
      expect(patchVideoSchema.safeParse(body).success).toBe(false);
      expect(
        patchVideoSchema.safeParse({
          ...body,
          reviewNotes: 'Add the pinned link please',
        }).success
      ).toBe(true);
    }
  });
  it('refuses unknown keys, a non-https publish URL and a code without its expiry', () => {
    expect(patchVideoSchema.safeParse({ ...review, extra: 1 }).success).toBe(
      false
    );
    expect(
      patchVideoSchema.safeParse({
        action: 'publish',
        videoId: 'v',
        publishedUrl: 'http://example.com/x',
        publishedAt: '2026-12-12T00:00:00Z',
      }).success
    ).toBe(false);
    expect(
      patchVideoSchema.safeParse({
        action: 'set_ad_codes',
        videoId: 'v',
        sparkAdsAuthCode: 'ABCDEF123',
      }).success
    ).toBe(false);
    expect(
      patchVideoSchema.safeParse({ action: 'set_ad_codes', videoId: 'v' })
        .success
    ).toBe(false);
    expect(
      patchVideoSchema.safeParse({
        action: 'set_ad_codes',
        videoId: 'v',
        sparkAdsAuthCode: 'ABCDEF123',
        sparkAdsExpiresAt: '2027-01-20T00:00:00Z',
      }).success
    ).toBe(true);
  });
});

describe('submitVideo', () => {
  const input = {
    platform: 'TIKTOK' as const,
    title: 'Gold basics',
    draftUrl: 'https://example.com/d',
  };
  it('needs an ACTIVE reseller and an ACTIVE contract in term', async () => {
    mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
      id: 'res-1',
      status: 'SUSPENDED',
    });
    await expect(
      submitVideo('res-1', input, 'admin', null)
    ).rejects.toMatchObject({
      code: 'RESELLER_NOT_ACTIVE',
    });
    mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
      id: 'res-1',
      status: 'ACTIVE',
    });
    mockDb['resellerContract']!['findFirst']!.mockResolvedValue(null);
    await expect(
      submitVideo('res-1', input, 'admin', null)
    ).rejects.toMatchObject({
      code: 'CONTRACT_NOT_ACTIVE',
    });
    expect(video['create']).not.toHaveBeenCalled();
  });
  it('creates the draft under the in-term contract and audits it', async () => {
    mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
      id: 'res-1',
      status: 'ACTIVE',
    });
    mockDb['resellerContract']!['findFirst']!.mockResolvedValue({
      id: 'con-1',
      allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    });
    video['create']!.mockResolvedValue({ id: 'vid-1' });
    await submitVideo('res-1', input, 'admin', '1.2.3.4');
    expect(mockDb['resellerContract']!['findFirst']).toHaveBeenCalledWith({
      where: {
        resellerId: 'res-1',
        status: 'ACTIVE',
        startDate: { lte: NOW },
        endDate: { gt: NOW },
      },
      select: { id: true, allowedPlatforms: true },
    });
    expect(video['create']).toHaveBeenCalledWith({
      data: expect.objectContaining({
        contractId: 'con-1',
        status: 'DRAFT_SUBMITTED',
      }),
      select: { id: true },
    });
    expect(audit['create']).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'VIDEO_SUBMITTED',
        actorId: 'admin',
      }),
    });
  });

  it.each(['FACEBOOK_REELS', 'X'] as const)(
    'refuses %s on a contract that does not cover it (422), creating nothing',
    async (platform) => {
      mockDb['resellerProfile']!['findUnique']!.mockResolvedValue({
        id: 'res-1',
        status: 'ACTIVE',
      });
      mockDb['resellerContract']!['findFirst']!.mockResolvedValue({
        id: 'con-1',
        allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
      });
      await expect(
        submitVideo('res-1', { ...input, platform }, 'admin', null)
      ).rejects.toMatchObject({
        status: 422,
        code: 'PLATFORM_NOT_ALLOWED_BY_CONTRACT',
      });
      expect(video['create']).not.toHaveBeenCalled();
    }
  );
});

describe('review', () => {
  const review = {
    action: 'review' as const,
    videoId: 'vid-1',
    decision: 'APPROVE' as const,
    ...allChecks,
  } as never;

  it('approves a submitted draft: prePublishApproved true, reviewer and time stamped', async () => {
    video['findUnique']!.mockResolvedValue({
      id: 'vid-1',
      resellerId: 'res-1',
      status: 'DRAFT_SUBMITTED',
    });
    await patchVideo('res-1', review, 'admin-1', null);
    expect(video['updateMany']).toHaveBeenCalledWith({
      where: {
        id: 'vid-1',
        status: { in: ['DRAFT_SUBMITTED', 'CHANGES_REQUESTED'] },
      },
      data: expect.objectContaining({
        status: 'APPROVED',
        prePublishApproved: true,
        reviewedBy: 'admin-1',
        reviewedAt: NOW,
      }),
    });
  });

  it('never approves with a failed check, even if the schema was bypassed', async () => {
    video['findUnique']!.mockResolvedValue({
      id: 'vid-1',
      resellerId: 'res-1',
      status: 'CHANGES_REQUESTED',
    });
    await expect(
      patchVideo(
        'res-1',
        { ...(review as object), checkNoExactSlCalls: false } as never,
        'a',
        null
      )
    ).rejects.toMatchObject({ code: 'CHECKS_INCOMPLETE', status: 422 });
    expect(video['updateMany']).not.toHaveBeenCalled();
  });

  it.each([
    ['REQUEST_CHANGES', 'CHANGES_REQUESTED'],
    ['REJECT', 'REJECTED'],
  ])('%s leaves prePublishApproved false', async (decision, status) => {
    video['findUnique']!.mockResolvedValue({
      id: 'vid-1',
      resellerId: 'res-1',
      status: 'DRAFT_SUBMITTED',
    });
    await patchVideo(
      'res-1',
      {
        ...(review as object),
        decision,
        checkUtmLinkPlaced: false,
        reviewNotes: 'Add the link',
      } as never,
      'a',
      null
    );
    expect(video['updateMany']!.mock.calls[0]?.[0].data).toMatchObject({
      status,
      prePublishApproved: false,
    });
  });

  it.each(['APPROVED', 'PUBLISHED', 'REJECTED', 'COMPLIANCE_STRIKE'])(
    'refuses to review a video that is %s',
    async (status) => {
      video['findUnique']!.mockResolvedValue({
        id: 'vid-1',
        resellerId: 'res-1',
        status,
      });
      await expect(
        patchVideo('res-1', review, 'a', null)
      ).rejects.toMatchObject({
        code: 'VIDEO_NOT_REVIEWABLE',
      });
    }
  );

  it("answers 404 for another reseller's video", async () => {
    video['findUnique']!.mockResolvedValue({
      id: 'vid-1',
      resellerId: 'other',
      status: 'DRAFT_SUBMITTED',
    });
    await expect(patchVideo('res-1', review, 'a', null)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('review of an X video', () => {
  const review = (over: Record<string, unknown> = {}) =>
    ({
      action: 'review',
      videoId: 'vid-1',
      decision: 'APPROVE',
      ...allChecks,
      ...over,
    }) as never;
  beforeEach(() => {
    video['findUnique']!.mockResolvedValue({
      id: 'vid-1',
      resellerId: 'res-1',
      status: 'DRAFT_SUBMITTED',
      platform: 'X',
    });
  });

  it.each([undefined, false])(
    'is not approved while the video-post check is %s',
    async (checkXVideoPost) => {
      await expect(
        patchVideo('res-1', review({ checkXVideoPost }), 'a', null)
      ).rejects.toMatchObject({
        status: 422,
        code: 'X_VIDEO_CHECK_REQUIRED',
      });
      expect(video['updateMany']).not.toHaveBeenCalled();
    }
  );

  it('is approved once confirmed, and the audit row records it', async () => {
    await patchVideo('res-1', review({ checkXVideoPost: true }), 'a', null);
    expect(video['updateMany']).toHaveBeenCalled();
    expect(audit['create']).toHaveBeenCalledWith({
      data: expect.objectContaining({
        metadata: expect.objectContaining({ checkXVideoPost: true }),
      }),
    });
  });

  it('can still be sent back for changes without the confirmation', async () => {
    await patchVideo(
      'res-1',
      review({ decision: 'REJECT', reviewNotes: 'this is a text post' }),
      'a',
      null
    );
    expect(video['updateMany']).toHaveBeenCalled();
  });
});

describe('publish', () => {
  const publish = {
    action: 'publish' as const,
    videoId: 'vid-1',
    publishedUrl: 'https://tiktok.com/@x/video/1',
    publishedAt: new Date('2026-12-12T00:00:00.000Z'),
  };
  const approved = (over: Record<string, unknown> = {}) => ({
    id: 'vid-1',
    resellerId: 'res-1',
    status: 'APPROVED',
    platform: 'TIKTOK',
    prePublishApproved: true,
    reviewedAt: new Date('2026-12-10T00:00:00.000Z'),
    contract: {
      id: 'con-1',
      status: 'ACTIVE',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: new Date('2027-12-01T00:00:00.000Z'),
    },
    ...over,
  });

  it('publishes an approved video with an in-term date', async () => {
    video['findUnique']!.mockResolvedValue(approved());
    await patchVideo('res-1', publish as never, 'a', null);
    expect(video['updateMany']).toHaveBeenCalledWith({
      where: { id: 'vid-1', status: 'APPROVED', prePublishApproved: true },
      data: {
        status: 'PUBLISHED',
        publishedUrl: publish.publishedUrl,
        publishedAt: publish.publishedAt,
        canonicalPostId: '1',
      },
    });
  });

  it.each([
    ['another site', 'https://example.com/@x/video/1', 'HOST_NOT_ALLOWED'],
    [
      'another platform',
      'https://youtube.com/shorts/abcdefghijk',
      'HOST_NOT_ALLOWED',
    ],
    ['a short link', 'https://vm.tiktok.com/ZMabc123/', 'NOT_CANONICAL'],
  ])('refuses %s (422)', async (_label, publishedUrl, reason) => {
    video['findUnique']!.mockResolvedValue(approved());
    await expect(
      patchVideo('res-1', { ...publish, publishedUrl } as never, 'a', null)
    ).rejects.toMatchObject({
      status: 422,
      code: `PUBLISHED_URL_${reason}`,
    });
    expect(video['updateMany']).not.toHaveBeenCalled();
  });

  it('turns the unique-post index into 409 DUPLICATE_PUBLISHED_POST', async () => {
    video['findUnique']!.mockResolvedValue(approved());
    video['updateMany']!.mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002' })
    );
    await expect(
      patchVideo('res-1', publish as never, 'a', null)
    ).rejects.toMatchObject({
      status: 409,
      code: 'DUPLICATE_PUBLISHED_POST',
    });
  });

  it('refuses an unapproved video, a contract that is not active and a bad date', async () => {
    video['findUnique']!.mockResolvedValue(
      approved({
        status: 'DRAFT_SUBMITTED',
        prePublishApproved: false,
        reviewedAt: null,
      })
    );
    await expect(
      patchVideo('res-1', publish as never, 'a', null)
    ).rejects.toMatchObject({ code: 'VIDEO_NOT_APPROVED' });

    video['findUnique']!.mockResolvedValue(
      approved({
        contract: { ...approved().contract, status: 'TERMINATED_BREACH' },
      })
    );
    await expect(
      patchVideo('res-1', publish as never, 'a', null)
    ).rejects.toMatchObject({ code: 'CONTRACT_NOT_ACTIVE' });

    video['findUnique']!.mockResolvedValue(approved());
    await expect(
      patchVideo(
        'res-1',
        {
          ...publish,
          publishedAt: new Date('2026-12-09T00:00:00.000Z'),
        } as never,
        'a',
        null
      )
    ).rejects.toMatchObject({ code: 'PUBLISHED_BEFORE_APPROVAL', status: 422 });
    expect(video['updateMany']).not.toHaveBeenCalled();
  });
});

describe('ad codes', () => {
  const input = {
    action: 'set_ad_codes' as const,
    videoId: 'vid-1',
    sparkAdsAuthCode: 'SPARK-SECRET-123',
    sparkAdsExpiresAt: new Date(NOW.getTime() + 45 * DAY),
    metaPartnershipCode: 'META-SECRET-456',
    metaPartnershipExpiresAt: new Date(NOW.getTime() + 50 * DAY),
  };

  it('stores both codes encrypted and audits only the kinds and expiry dates', async () => {
    video['findUnique']!.mockResolvedValue({
      id: 'vid-1',
      resellerId: 'res-1',
      status: 'PUBLISHED',
    });
    await patchVideo('res-1', input as never, 'a', null);
    const data = video['updateMany']!.mock.calls[0]?.[0].data;
    expect(data.sparkAdsAuthCodeEncrypted).toMatch(/^v1:/);
    expect(JSON.stringify(data)).not.toContain('SPARK-SECRET-123');
    expect(JSON.stringify(data)).not.toContain('META-SECRET-456');
    const metadata = audit['create']!.mock.calls[0]?.[0].data.metadata;
    expect(metadata.kinds).toEqual(['SPARK', 'META_PARTNERSHIP']);
    expect(JSON.stringify(audit['create']!.mock.calls)).not.toMatch(/SECRET/);
  });

  it('refuses an expiry that is past or beyond 60 days, and a video that is not approved', async () => {
    video['findUnique']!.mockResolvedValue({
      id: 'vid-1',
      resellerId: 'res-1',
      status: 'PUBLISHED',
    });
    await expect(
      patchVideo(
        'res-1',
        { ...input, sparkAdsExpiresAt: new Date(NOW.getTime() - DAY) } as never,
        'a',
        null
      )
    ).rejects.toMatchObject({ code: 'AD_CODE_EXPIRY_INVALID', status: 422 });
    await expect(
      patchVideo(
        'res-1',
        {
          ...input,
          metaPartnershipExpiresAt: new Date(NOW.getTime() + 200 * DAY),
        } as never,
        'a',
        null
      )
    ).rejects.toMatchObject({ code: 'AD_CODE_EXPIRY_INVALID' });
    video['findUnique']!.mockResolvedValue({
      id: 'vid-1',
      resellerId: 'res-1',
      status: 'DRAFT_SUBMITTED',
    });
    await expect(
      patchVideo('res-1', input as never, 'a', null)
    ).rejects.toMatchObject({ code: 'VIDEO_NOT_APPROVED' });
    expect(video['updateMany']).not.toHaveBeenCalled();
  });
});

describe('strike', () => {
  it('marks the video and adds one strike in the same transaction, with an audit row', async () => {
    video['findUnique']!.mockResolvedValue({
      id: 'vid-1',
      resellerId: 'res-1',
      status: 'PUBLISHED',
    });
    mockDb['resellerProfile']!['update']!.mockResolvedValue({
      complianceStrikes: 2,
    });
    await patchVideo(
      'res-1',
      {
        action: 'strike',
        videoId: 'vid-1',
        reason: 'Promised guaranteed profits',
      } as never,
      'admin-1',
      null
    );
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(video['updateMany']!.mock.calls[0]?.[0].data).toMatchObject({
      status: 'COMPLIANCE_STRIKE',
    });
    expect(mockDb['resellerProfile']!['update']).toHaveBeenCalledWith({
      where: { id: 'res-1' },
      data: { complianceStrikes: { increment: 1 } },
      select: { complianceStrikes: true },
    });
    expect(audit['create']!.mock.calls[0]?.[0].data).toMatchObject({
      action: 'VIDEO_STRIKE',
      metadata: { reason: 'Promised guaranteed profits', strikesAfter: 2 },
    });
  });

  it.each(['REJECTED', 'COMPLIANCE_STRIKE'])(
    'refuses a video that is already %s',
    async (status) => {
      video['findUnique']!.mockResolvedValue({
        id: 'vid-1',
        resellerId: 'res-1',
        status,
      });
      await expect(
        patchVideo(
          'res-1',
          {
            action: 'strike',
            videoId: 'vid-1',
            reason: 'Promised guaranteed profits',
          } as never,
          'a',
          null
        )
      ).rejects.toMatchObject({ code: 'VIDEO_NOT_STRIKEABLE' });
      expect(mockDb['resellerProfile']!['update']).not.toHaveBeenCalled();
    }
  );
});

describe('revealAdCode', () => {
  const stored = (over: Record<string, unknown> = {}) => ({
    id: 'vid-1',
    resellerId: 'res-1',
    sparkAdsAuthCodeEncrypted: encryptPaymentDetails({
      code: 'SPARK-SECRET-123',
    }),
    sparkAdsExpiresAt: new Date(NOW.getTime() + 20 * DAY),
    metaPartnershipCodeEncrypted: null,
    metaPartnershipExpiresAt: null,
    ...over,
  });
  const ask = (kind: 'SPARK' | 'META_PARTNERSHIP' = 'SPARK') =>
    revealAdCode({
      videoId: 'vid-1',
      kind,
      adminId: 'admin-1',
      ipAddress: '1.2.3.4',
    });

  it('returns the plaintext once, and the audit row names only the kind', async () => {
    video['findUnique']!.mockResolvedValue(stored());
    const result = await ask();
    expect(result).toMatchObject({ kind: 'SPARK', code: 'SPARK-SECRET-123' });
    expect(audit['create']).toHaveBeenCalledTimes(1);
    expect(audit['create']!.mock.calls[0]?.[0].data).toMatchObject({
      action: 'AD_CODE_REVEALED',
      actorId: 'admin-1',
      entityId: 'vid-1',
      metadata: { kind: 'SPARK' },
    });
    expect(JSON.stringify(audit['create']!.mock.calls)).not.toContain('SECRET');
  });

  it('returns nothing when the audit row cannot be written', async () => {
    video['findUnique']!.mockResolvedValue(stored());
    audit['create']!.mockRejectedValue(new Error('db down'));
    await expect(ask()).rejects.toThrow('db down');
  });

  it('404 for no code, 410 for an expired one, 500 for an unreadable blob, nothing audited', async () => {
    video['findUnique']!.mockResolvedValue(stored());
    await expect(ask('META_PARTNERSHIP')).rejects.toMatchObject({
      status: 404,
      code: 'NO_AD_CODE',
    });
    video['findUnique']!.mockResolvedValue(
      stored({ sparkAdsExpiresAt: new Date(NOW.getTime() - 1000) })
    );
    await expect(ask()).rejects.toMatchObject({
      status: 410,
      code: 'AD_CODE_EXPIRED',
    });
    video['findUnique']!.mockResolvedValue(
      stored({ sparkAdsAuthCodeEncrypted: 'v1:garbage' })
    );
    await expect(ask()).rejects.toMatchObject({
      status: 500,
      code: 'AD_CODE_UNREADABLE',
    });
    video['findUnique']!.mockResolvedValue(null);
    await expect(ask()).rejects.toMatchObject({ status: 404 });
    expect(audit['create']).not.toHaveBeenCalled();
  });
});

describe('purgeExpiredAdCodes', () => {
  it('nulls only the ciphertext of codes past their own expiry', async () => {
    video['updateMany']!.mockResolvedValueOnce({
      count: 2,
    }).mockResolvedValueOnce({ count: 1 });
    await expect(purgeExpiredAdCodes(NOW)).resolves.toEqual({
      spark: 2,
      metaPartnership: 1,
    });
    const [spark, meta] = video['updateMany']!.mock.calls.map((c) => c[0]);
    expect(spark).toEqual({
      where: {
        sparkAdsAuthCodeEncrypted: { not: null },
        sparkAdsExpiresAt: { lte: NOW },
      },
      data: { sparkAdsAuthCodeEncrypted: null },
    });
    expect(meta).toEqual({
      where: {
        metaPartnershipCodeEncrypted: { not: null },
        metaPartnershipExpiresAt: { lte: NOW },
      },
      data: { metaPartnershipCodeEncrypted: null },
    });
  });
});
