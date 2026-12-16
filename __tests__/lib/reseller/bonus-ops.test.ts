/**
 * @jest-environment node
 */

/**
 * Day-30 claim filing and the screenshot viewer (Reseller Milestone 4). The database and R2 are
 * mocked; the partial unique indexes and CHECKs run in the gated Postgres specs.
 */

jest.mock('server-only', () => ({}));

const mockStorage = {
  putResellerObject: jest.fn(),
  deleteResellerObject: jest.fn(),
  signResellerObject: jest.fn(),
};
jest.mock('@/lib/reseller/storage', () => ({
  ...jest.requireActual('@/lib/reseller/storage'),
  putResellerObject: (...a: unknown[]) => mockStorage.putResellerObject(...a),
  deleteResellerObject: (...a: unknown[]) =>
    mockStorage.deleteResellerObject(...a),
  signResellerObject: (...a: unknown[]) => mockStorage.signResellerObject(...a),
}));

const mockDb: Record<string, Record<string, jest.Mock>> = {
  resellerVideoSubmission: { findUnique: jest.fn() },
  resellerViewBonusClaim: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    count: jest.fn(),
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

import {
  claimConflictOf,
  claimOpensAt,
  signBonusScreenshot,
  submitBonusClaim,
} from '@/lib/reseller/bonus-ops';
import { sha16 } from '@/lib/reseller/storage';
import { slipSha256 } from '@/lib/transfer/slip-image';

const DAY = 86_400_000;
const NOW = new Date('2026-12-16T09:00:00.000Z');
const PUBLISHED = new Date(NOW.getTime() - 31 * DAY);
const png = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]);
const input = {
  reportedOrganicViews: 12_000,
  analyticsCapturedAt: new Date(NOW.getTime() - DAY),
};
const decimal = (s: string) => ({ toString: () => s });
const claimRow = { id: 'clm-1', status: 'SUBMITTED' };

function video(over: Record<string, unknown> = {}) {
  return {
    id: 'vid-1',
    resellerId: 'res-1',
    status: 'PUBLISHED',
    prePublishApproved: true,
    publishedAt: PUBLISHED,
    contract: {
      id: 'con-1',
      status: 'ACTIVE',
      viewBonusRatePer1kUsd: decimal('1.50'),
      viewBonusCapUsd: decimal('30.00'),
      viewBonusWindowDays: 30,
    },
    ...over,
  };
}

const file = () =>
  submitBonusClaim('vid-1', input as never, png, 'admin-1', '1.2.3.4');

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(NOW);
  mockDb['resellerVideoSubmission']!['findUnique']!.mockResolvedValue(video());
  mockDb['resellerViewBonusClaim']!['findFirst']!.mockResolvedValue(null);
  mockDb['resellerViewBonusClaim']!['create']!.mockResolvedValue({
    ...claimRow,
    videoSubmissionId: 'vid-1',
    resellerId: 'res-1',
    contractId: 'con-1',
    analyticsCapturedAt: input.analyticsCapturedAt,
    screenshotKey: 'k',
    retentionPurgedAt: null,
    reportedOrganicViews: 12_000,
    verifiedOrganicViews: null,
    targetGeoSharePct: null,
    geoVerified: false,
    botCheckPassed: false,
    ratePer1kUsd: decimal('1.50'),
    capUsd: decimal('30.00'),
    calculatedBonusUsd: null,
    reviewedBy: null,
    reviewedAt: null,
    rejectReason: null,
    payoutDueAt: null,
    payoutMethod: null,
    payoutReference: null,
    paidAt: null,
    paidBy: null,
    createdAt: NOW,
  });
  mockDb['resellerViewBonusClaim']!['count']!.mockResolvedValue(0);
  mockStorage.putResellerObject.mockResolvedValue(undefined);
  mockStorage.deleteResellerObject.mockResolvedValue(undefined);
});
afterEach(() => jest.useRealTimers());

describe('claimOpensAt / claimConflictOf', () => {
  it('opens publishedAt + the window days', () => {
    expect(claimOpensAt(PUBLISHED, 30).getTime()).toBe(
      PUBLISHED.getTime() + 30 * DAY
    );
  });
  it('tells the two unique indexes apart', () => {
    expect(
      claimConflictOf({ code: 'P2002', meta: { target: ['screenshotSha256'] } })
    ).toBe('DUPLICATE_ANALYTICS_SCREENSHOT');
    expect(
      claimConflictOf({
        code: 'P2002',
        meta: { target: ['videoSubmissionId'] },
      })
    ).toBe('CLAIM_ALREADY_OPEN');
    expect(claimConflictOf({ code: 'P2002' })).toBe('CLAIM_ALREADY_OPEN');
    expect(claimConflictOf(new Error('x'))).toBeNull();
  });
});

describe('submitBonusClaim', () => {
  it('stores the screenshot under reseller-analytics/<videoId>/<sha16>.<ext> and stamps the CONTRACT rate and cap', async () => {
    const result = await file();

    const put = mockStorage.putResellerObject.mock.calls[0]?.[0];
    expect(put.key).toBe(`reseller-analytics/vid-1/${sha16(png)}.png`);
    expect(put.prefix).toBe('reseller-analytics/');
    expect(put.contentType).toBe('image/png');
    expect(mockDb['resellerViewBonusClaim']!['create']).toHaveBeenCalledWith({
      data: expect.objectContaining({
        videoSubmissionId: 'vid-1',
        resellerId: 'res-1',
        contractId: 'con-1',
        screenshotKey: put.key,
        screenshotSha256: slipSha256(png),
        reportedOrganicViews: 12_000,
        // copied from the contract, never typed or hard-coded
        ratePer1kUsd: expect.objectContaining({
          toString: expect.any(Function),
        }),
        capUsd: expect.objectContaining({ toString: expect.any(Function) }),
        status: 'SUBMITTED',
      }),
      select: expect.any(Object),
    });
    const data =
      mockDb['resellerViewBonusClaim']!['create']!.mock.calls[0]?.[0].data;
    expect(data.ratePer1kUsd.toString()).toBe('1.50');
    expect(data.capUsd.toString()).toBe('30.00');
    expect(mockDb['resellerAuditLog']!['create']).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'BONUS_CLAIM_SUBMITTED',
        entityId: 'clm-1',
      }),
    });
    // the DTO carries no key and no hash
    expect(result).toMatchObject({ hasScreenshot: true, status: 'SUBMITTED' });
    expect(JSON.stringify(result)).not.toMatch(
      /screenshotKey|screenshotSha256|reseller-analytics/
    );
  });

  it.each([
    ['no screenshot', null, 400, 'SCREENSHOT_REQUIRED'],
    ['a text file', new Uint8Array([1, 2, 3, 4]), 400, 'NOT_AN_IMAGE'],
    [
      'a 5 MB image',
      Object.assign(new Uint8Array(5 * 1024 * 1024), {
        0: 0xff,
        1: 0xd8,
        2: 0xff,
      }),
      413,
      'FILE_TOO_LARGE',
    ],
  ])('refuses %s before touching R2', async (_n, bytes, status, code) => {
    await expect(
      submitBonusClaim('vid-1', input as never, bytes as never, 'a', null)
    ).rejects.toMatchObject({ status, code });
    expect(mockStorage.putResellerObject).not.toHaveBeenCalled();
  });

  it('refuses a video that is not pre-publish approved and published (422)', async () => {
    for (const over of [
      { prePublishApproved: false },
      { publishedAt: null },
      { status: 'COMPLIANCE_STRIKE' },
      { status: 'APPROVED' },
    ]) {
      mockDb['resellerVideoSubmission']!['findUnique']!.mockResolvedValue(
        video(over)
      );
      await expect(file()).rejects.toMatchObject({
        status: 422,
        code: 'VIDEO_NOT_ELIGIBLE',
      });
    }
    expect(mockStorage.putResellerObject).not.toHaveBeenCalled();
  });

  it('refuses before the contract window has elapsed (422 BONUS_WINDOW_NOT_ELAPSED) and says when it opens', async () => {
    const publishedAt = new Date(NOW.getTime() - 29 * DAY);
    mockDb['resellerVideoSubmission']!['findUnique']!.mockResolvedValue(
      video({ publishedAt })
    );
    await expect(file()).rejects.toMatchObject({
      status: 422,
      code: 'BONUS_WINDOW_NOT_ELAPSED',
      extra: {
        claimOpensAt: new Date(publishedAt.getTime() + 30 * DAY).toISOString(),
      },
    });
    expect(mockStorage.putResellerObject).not.toHaveBeenCalled();
  });

  it('uses the window of THIS contract, not a constant', async () => {
    mockDb['resellerVideoSubmission']!['findUnique']!.mockResolvedValue(
      video({
        publishedAt: new Date(NOW.getTime() - 40 * DAY),
        contract: { ...video().contract, viewBonusWindowDays: 45 },
      })
    );
    await expect(file()).rejects.toMatchObject({
      code: 'BONUS_WINDOW_NOT_ELAPSED',
    });
  });

  it.each(['ACTIVE', 'EXPIRED', 'TERMINATED_CONVENIENCE'])(
    'accepts a claim on a %s contract (published in term)',
    async (status) => {
      mockDb['resellerVideoSubmission']!['findUnique']!.mockResolvedValue(
        video({ contract: { ...video().contract, status } })
      );
      await expect(file()).resolves.toMatchObject({ status: 'SUBMITTED' });
    }
  );

  it.each(['TERMINATED_BREACH', 'DRAFT', 'SCHEDULED'])(
    'refuses a new claim on a %s contract',
    async (status) => {
      mockDb['resellerVideoSubmission']!['findUnique']!.mockResolvedValue(
        video({ contract: { ...video().contract, status } })
      );
      await expect(file()).rejects.toMatchObject({
        code: 'CONTRACT_NOT_CLAIMABLE',
      });
    }
  );

  it('refuses a screenshot dated before the publish or in the future', async () => {
    for (const analyticsCapturedAt of [
      new Date(PUBLISHED.getTime() - DAY),
      new Date(NOW.getTime() + DAY),
    ]) {
      await expect(
        submitBonusClaim(
          'vid-1',
          { ...input, analyticsCapturedAt } as never,
          png,
          'a',
          null
        )
      ).rejects.toMatchObject({ code: 'ANALYTICS_DATE_INVALID' });
    }
  });

  it('409 CLAIM_ALREADY_OPEN and 409 DUPLICATE_ANALYTICS_SCREENSHOT, and the object is deleted when nothing else points at it', async () => {
    mockDb['resellerViewBonusClaim']!['findFirst']!.mockResolvedValueOnce({
      id: 'other',
    });
    await expect(file()).rejects.toMatchObject({
      status: 409,
      code: 'CLAIM_ALREADY_OPEN',
    });
    expect(mockStorage.deleteResellerObject).toHaveBeenCalledTimes(1);

    mockDb['resellerViewBonusClaim']!['findFirst']!.mockResolvedValueOnce(
      null
    ).mockResolvedValueOnce({ id: 'other' });
    await expect(file()).rejects.toMatchObject({
      status: 409,
      code: 'DUPLICATE_ANALYTICS_SCREENSHOT',
    });
    expect(mockStorage.deleteResellerObject).toHaveBeenCalledTimes(2);
  });

  it('keeps the object when an earlier (rejected) claim of the same video points at the same key', async () => {
    mockDb['resellerViewBonusClaim']!['findFirst']!.mockResolvedValueOnce({
      id: 'other',
    });
    mockDb['resellerViewBonusClaim']!['count']!.mockResolvedValue(1);
    await expect(file()).rejects.toMatchObject({ code: 'CLAIM_ALREADY_OPEN' });
    expect(mockStorage.deleteResellerObject).not.toHaveBeenCalled();
  });

  it('maps a P2002 race to the right 409 and deletes the object', async () => {
    mockDb['resellerViewBonusClaim']!['create']!.mockRejectedValue(
      Object.assign(new Error('unique'), {
        code: 'P2002',
        meta: { target: ['screenshotSha256'] },
      })
    );
    await expect(file()).rejects.toMatchObject({
      status: 409,
      code: 'DUPLICATE_ANALYTICS_SCREENSHOT',
    });
    expect(mockStorage.deleteResellerObject).toHaveBeenCalledWith(
      expect.objectContaining({ prefix: 'reseller-analytics/' })
    );
  });

  it('deletes the object and rethrows when the database insert fails for another reason', async () => {
    mockDb['resellerViewBonusClaim']!['create']!.mockRejectedValue(
      new Error('db down')
    );
    await expect(file()).rejects.toThrow('db down');
    expect(mockStorage.deleteResellerObject).toHaveBeenCalledTimes(1);
  });
});

describe('signBonusScreenshot', () => {
  it('signs a 60-second URL under the analytics prefix and audits the view', async () => {
    mockDb['resellerViewBonusClaim']!['findUnique']!.mockResolvedValue({
      id: 'clm-1',
      resellerId: 'res-1',
      screenshotKey: 'reseller-analytics/vid-1/0123456789abcdef.png',
      retentionPurgedAt: null,
    });
    mockStorage.signResellerObject.mockResolvedValue(
      'https://r2.example/signed'
    );
    await expect(
      signBonusScreenshot('clm-1', 'admin-1', '1.2.3.4')
    ).resolves.toEqual({
      url: 'https://r2.example/signed',
      expiresInSeconds: 60,
    });
    expect(mockStorage.signResellerObject).toHaveBeenCalledWith({
      key: 'reseller-analytics/vid-1/0123456789abcdef.png',
      prefix: 'reseller-analytics/',
    });
    expect(mockDb['resellerAuditLog']!['create']).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'ANALYTICS_VIEWED',
        entityId: 'clm-1',
        actorId: 'admin-1',
      }),
    });
  });

  it('404 unknown, 404 no screenshot, 410 after the 90-day purge; nothing signed or audited', async () => {
    mockDb['resellerViewBonusClaim']!['findUnique']!.mockResolvedValue(null);
    await expect(signBonusScreenshot('x', 'a', null)).rejects.toMatchObject({
      status: 404,
    });
    mockDb['resellerViewBonusClaim']!['findUnique']!.mockResolvedValue({
      id: 'c',
      resellerId: 'r',
      screenshotKey: null,
      retentionPurgedAt: null,
    });
    await expect(signBonusScreenshot('c', 'a', null)).rejects.toMatchObject({
      status: 404,
      code: 'NO_SCREENSHOT',
    });
    mockDb['resellerViewBonusClaim']!['findUnique']!.mockResolvedValue({
      id: 'c',
      resellerId: 'r',
      screenshotKey: null,
      retentionPurgedAt: NOW,
    });
    await expect(signBonusScreenshot('c', 'a', null)).rejects.toMatchObject({
      status: 410,
      code: 'SCREENSHOT_PURGED',
    });
    expect(mockStorage.signResellerObject).not.toHaveBeenCalled();
    expect(mockDb['resellerAuditLog']!['create']).not.toHaveBeenCalled();
  });

  it('never signs a key outside the analytics prefix (a tampered column)', async () => {
    mockDb['resellerViewBonusClaim']!['findUnique']!.mockResolvedValue({
      id: 'c',
      resellerId: 'r',
      screenshotKey: 'transfer-slips/x.png',
      retentionPurgedAt: null,
    });
    mockStorage.signResellerObject.mockRejectedValue(
      new Error('outside prefix')
    );
    await expect(signBonusScreenshot('c', 'a', null)).rejects.toThrow(
      'outside prefix'
    );
    expect(mockDb['resellerAuditLog']!['create']).not.toHaveBeenCalled();
    expect(mockStorage.signResellerObject.mock.calls[0]?.[0].prefix).toBe(
      'reseller-analytics/'
    );
  });
});
