/**
 * @jest-environment node
 */

/**
 * The two-step screen-recording claim (View Bonus v2 M2): the upload intent, then the commit that
 * checks what really arrived. The database and R2 are mocked; the CHECKs and the unique indexes run
 * in the gated Postgres specs.
 */

import { createHash } from 'crypto';

jest.mock('server-only', () => ({}));

const mockEnabled = jest.fn(() => true);
jest.mock('@/lib/reseller/evidence-gates', () => ({
  isVideoEvidenceEnabled: () => mockEnabled(),
  isAiVideoReviewEnabled: () => true,
}));

const mockStorage = {
  putResellerObject: jest.fn(),
  deleteResellerObject: jest.fn(),
  signResellerObject: jest.fn(),
  signEvidenceUpload: jest.fn(),
  headEvidence: jest.fn(),
  readEvidenceRange: jest.fn(),
  streamEvidence: jest.fn(),
};
jest.mock('@/lib/reseller/storage', () => ({
  ...jest.requireActual('@/lib/reseller/storage'),
  putResellerObject: (...a: unknown[]) => mockStorage.putResellerObject(...a),
  deleteResellerObject: (...a: unknown[]) =>
    mockStorage.deleteResellerObject(...a),
  signResellerObject: (...a: unknown[]) => mockStorage.signResellerObject(...a),
  signEvidenceUpload: (...a: unknown[]) => mockStorage.signEvidenceUpload(...a),
  headEvidence: (...a: unknown[]) => mockStorage.headEvidence(...a),
  readEvidenceRange: (...a: unknown[]) => mockStorage.readEvidenceRange(...a),
  streamEvidence: (...a: unknown[]) => mockStorage.streamEvidence(...a),
}));

const mockDb: Record<string, Record<string, jest.Mock>> = {
  resellerVideoSubmission: { findUnique: jest.fn() },
  resellerViewBonusClaim: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    count: jest.fn(),
  },
  resellerBonusEvidenceUpload: {
    create: jest.fn(),
    findUnique: jest.fn(),
    updateMany: jest.fn(),
  },
  resellerBonusAiReview: { create: jest.fn() },
  resellerAuditLog: { create: jest.fn() },
};
(mockDb as Record<string, unknown>)['$queryRaw'] = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: new Proxy(
    {},
    {
      get: (_t, key: string) =>
        key === '$transaction'
          ? (fn: (tx: unknown) => unknown) => fn(mockDb)
          : mockDb[key],
    }
  ),
}));

import {
  commitVideoBonusClaim,
  createEvidenceUpload,
  signBonusScreenshot,
  submitBonusClaim,
} from '@/lib/reseller/bonus-ops';
import { MAX_EVIDENCE_VIDEO_BYTES } from '@/lib/reseller/evidence-config';

const DAY = 86_400_000;
const NOW = new Date('2027-02-16T09:00:00.000Z');
const PUBLISHED = new Date(NOW.getTime() - 31 * DAY);
const decimal = (s: string) => ({ toString: () => s });

const MP4 = new Uint8Array([
  0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 7,
]);
const KEY = 'reseller-evidence/vid-1/11111111-1111-4111-8111-111111111111.mp4';

function video(over: Record<string, unknown> = {}) {
  return {
    id: 'vid-1',
    resellerId: 'res-1',
    status: 'PUBLISHED',
    prePublishApproved: true,
    publishedAt: PUBLISHED,
    platform: 'TIKTOK',
    contract: {
      id: 'con-1',
      status: 'ACTIVE',
      viewBonusRatePer1kUsd: decimal('1.50'),
      viewBonusCapUsd: decimal('20.00'),
      viewBonusWindowDays: 30,
      viewBonusGraceDays: 7 as number | null,
      maxBonusVideosPerContract: null as number | null,
      bonusGeoMode: 'VIEWS_AND_GEO',
      bonusGeoPlatforms: ['TIKTOK'],
      bonusEvidenceMode: 'VIDEO_RECORDING',
    },
    bonusClaims: [] as Array<{ status: string; reviewedAt: Date | null }>,
    ...over,
  };
}
const withContract = (terms: Record<string, unknown>) =>
  video({ contract: { ...video().contract, ...terms } });

const actor = { role: 'RESELLER' as const, resellerId: 'res-1' };
const intent = (over: Record<string, unknown> = {}) => ({
  id: 'up-1',
  resellerId: 'res-1',
  videoSubmissionId: 'vid-1',
  objectKey: KEY,
  contentType: 'video/mp4',
  declaredBytes: MP4.length,
  consumedAt: null,
  ...over,
});

const claimRow = {
  id: 'clm-9',
  videoSubmissionId: 'vid-1',
  resellerId: 'res-1',
  contractId: 'con-1',
  analyticsCapturedAt: NOW,
  screenshotKey: KEY,
  retentionPurgedAt: null,
  evidenceType: 'VIDEO',
  reportedOrganicViews: null,
  verifiedOrganicViews: null,
  targetGeoSharePct: null,
  geoVerified: false,
  botCheckPassed: false,
  bonusGeoMode: 'VIEWS_AND_GEO',
  ratePer1kUsd: decimal('1.50'),
  capUsd: decimal('20.00'),
  calculatedBonusUsd: null,
  status: 'SUBMITTED',
  reviewedBy: null,
  reviewedAt: null,
  rejectReason: null,
  payoutDueAt: null,
  payoutMethod: null,
  payoutReference: null,
  paidAt: null,
  paidBy: null,
  createdAt: NOW,
};

const commit = () =>
  commitVideoBonusClaim('vid-1', 'up-1', 'user-1', '1.2.3.4', actor);
const upload = (over: { contentType?: 'video/mp4'; bytes?: number } = {}) =>
  createEvidenceUpload(
    'vid-1',
    { contentType: 'video/mp4', bytes: 1000, ...over },
    actor
  );
const found = (row: unknown) =>
  mockDb['resellerVideoSubmission']!['findUnique']!.mockResolvedValue(row);

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(NOW);
  mockEnabled.mockReturnValue(true);
  found(video());
  mockDb['resellerViewBonusClaim']!['findFirst']!.mockResolvedValue(null);
  mockDb['resellerViewBonusClaim']!['count']!.mockResolvedValue(0);
  mockDb['resellerViewBonusClaim']!['create']!.mockResolvedValue(claimRow);
  mockDb['resellerBonusEvidenceUpload']!['findUnique']!.mockResolvedValue(
    intent()
  );
  mockDb['resellerBonusEvidenceUpload']!['create']!.mockResolvedValue({
    id: 'up-1',
  });
  mockDb['resellerBonusEvidenceUpload']!['updateMany']!.mockResolvedValue({
    count: 1,
  });
  mockStorage.signEvidenceUpload.mockResolvedValue(
    'https://signed.example/put'
  );
  mockStorage.deleteResellerObject.mockResolvedValue(undefined);
  mockStorage.headEvidence.mockResolvedValue({
    contentLength: MP4.length,
    contentType: 'video/mp4',
  });
  mockStorage.readEvidenceRange.mockResolvedValue(MP4);
  mockStorage.streamEvidence.mockImplementation(async () =>
    (async function* () {
      yield MP4.subarray(0, 5);
      yield MP4.subarray(5);
    })()
  );
});
afterEach(() => jest.useRealTimers());

const createdData = () =>
  mockDb['resellerViewBonusClaim']!['create']!.mock.calls[0]?.[0].data;

describe('createEvidenceUpload', () => {
  it('records the intent and signs a PUT for that type and size only', async () => {
    const ticket = await upload();

    expect(ticket).toEqual({
      uploadId: 'up-1',
      url: 'https://signed.example/put',
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4', 'If-None-Match': '*' },
      expiresInSeconds: 300,
    });
    const data =
      mockDb['resellerBonusEvidenceUpload']!['create']!.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      resellerId: 'res-1',
      videoSubmissionId: 'vid-1',
      contentType: 'video/mp4',
      declaredBytes: 1000,
      expiresAt: new Date(NOW.getTime() + 300_000),
    });
    expect(data.objectKey).toMatch(
      /^reseller-evidence\/vid-1\/[0-9a-f-]{36}\.mp4$/
    );
    expect(mockStorage.signEvidenceUpload).toHaveBeenCalledWith({
      key: data.objectKey,
      contentType: 'video/mp4',
      contentLength: 1000,
      expiresInSeconds: 300,
    });
  });

  it('is refused while switched off, before anything is read', async () => {
    mockEnabled.mockReturnValue(false);
    await expect(upload()).rejects.toMatchObject({
      status: 503,
      code: 'VIDEO_EVIDENCE_DISABLED',
    });
    expect(
      mockDb['resellerVideoSubmission']!['findUnique']
    ).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a file over the limit',
      () => upload({ bytes: MAX_EVIDENCE_VIDEO_BYTES + 1 }),
      413,
      'FILE_TOO_LARGE',
    ],
    [
      'a screenshot contract',
      () => {
        found(withContract({ bonusEvidenceMode: 'IMAGE_SCREENSHOT' }));
        return upload();
      },
      422,
      'EVIDENCE_MODE_IMAGE_REQUIRED',
    ],
    [
      'another reseller’s video',
      () => {
        found(video({ resellerId: 'res-2' }));
        return upload();
      },
      404,
      'NOT_FOUND',
    ],
    [
      'a window that has closed',
      () => {
        found(video({ publishedAt: new Date(NOW.getTime() - 60 * DAY) }));
        return upload();
      },
      422,
      'BONUS_CLAIM_WINDOW_EXPIRED',
    ],
    [
      'an open claim',
      () => {
        found(
          video({ bonusClaims: [{ status: 'SUBMITTED', reviewedAt: null }] })
        );
        return upload();
      },
      409,
      'CLAIM_ALREADY_OPEN',
    ],
    [
      'a full video cap',
      () => {
        found(withContract({ maxBonusVideosPerContract: 2 }));
        mockDb['resellerViewBonusClaim']!['count']!.mockResolvedValue(2);
        return upload();
      },
      422,
      'BONUS_CONTRACT_CAP_REACHED',
    ],
  ])('refuses %s', async (_name, act, status, code) => {
    await expect(act()).rejects.toMatchObject({ status, code });
    expect(mockStorage.signEvidenceUpload).not.toHaveBeenCalled();
    expect(
      mockDb['resellerBonusEvidenceUpload']!['create']
    ).not.toHaveBeenCalled();
  });
});

describe('commitVideoBonusClaim', () => {
  it('files the claim with a server-computed hash, no typed views, and queues the AI review', async () => {
    const result = await commit();

    expect(createdData()).toMatchObject({
      videoSubmissionId: 'vid-1',
      screenshotKey: KEY,
      screenshotSha256: createHash('sha256').update(MP4).digest('hex'),
      evidenceType: 'VIDEO',
      evidenceMime: 'video/mp4',
      evidenceBytes: MP4.length,
      reportedOrganicViews: null,
      analyticsCapturedAt: NOW,
      bonusGeoMode: 'VIEWS_AND_GEO',
      status: 'SUBMITTED',
    });
    expect(mockStorage.readEvidenceRange).toHaveBeenCalledWith(KEY, 0, 63);
    expect(
      mockDb['resellerBonusEvidenceUpload']!['updateMany']
    ).toHaveBeenCalledWith({
      where: { id: 'up-1', consumedAt: null },
      data: { consumedAt: NOW },
    });
    expect(mockDb['resellerBonusAiReview']!['create']).toHaveBeenCalledWith({
      data: { claimId: 'clm-9', status: 'QUEUED' },
    });
    expect(result.evidenceType).toBe('VIDEO');
    expect(result).not.toHaveProperty('screenshotKey');
  });

  it.each([
    ['another reseller’s upload', { resellerId: 'res-2' }],
    ['another video’s upload', { videoSubmissionId: 'vid-2' }],
  ])('404s %s and touches nothing', async (_n, over) => {
    mockDb['resellerBonusEvidenceUpload']!['findUnique']!.mockResolvedValue(
      intent(over)
    );
    await expect(commit()).rejects.toMatchObject({
      status: 404,
      code: 'UPLOAD_NOT_FOUND',
    });
    expect(mockStorage.headEvidence).not.toHaveBeenCalled();
  });

  it('409s a used intent, and a lost race for it', async () => {
    mockDb['resellerBonusEvidenceUpload']!['findUnique']!.mockResolvedValue(
      intent({ consumedAt: NOW })
    );
    await expect(commit()).rejects.toMatchObject({
      code: 'UPLOAD_ALREADY_USED',
    });

    mockDb['resellerBonusEvidenceUpload']!['findUnique']!.mockResolvedValue(
      intent()
    );
    mockDb['resellerBonusEvidenceUpload']!['updateMany']!.mockResolvedValue({
      count: 0,
    });
    await expect(commit()).rejects.toMatchObject({
      code: 'UPLOAD_ALREADY_USED',
    });
    expect(mockDb['resellerViewBonusClaim']!['create']).not.toHaveBeenCalled();
  });

  it('409s an object that has not arrived', async () => {
    mockStorage.headEvidence.mockResolvedValue(null);
    await expect(commit()).rejects.toMatchObject({ code: 'UPLOAD_INCOMPLETE' });
    expect(mockStorage.deleteResellerObject).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a size other than announced',
      () =>
        mockStorage.headEvidence.mockResolvedValue({
          contentLength: MP4.length + 1,
          contentType: 'video/mp4',
        }),
      'UPLOAD_SIZE_MISMATCH',
    ],
    [
      'a file that is not a video',
      () =>
        mockStorage.readEvidenceRange.mockResolvedValue(
          new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])
        ),
      'NOT_A_VIDEO',
    ],
  ])('deletes the object at once for %s', async (_n, arrange, code) => {
    arrange();
    await expect(commit()).rejects.toMatchObject({ status: 422, code });
    expect(mockStorage.deleteResellerObject).toHaveBeenCalledWith({
      key: KEY,
      prefix: 'reseller-evidence/',
    });
    expect(mockDb['resellerViewBonusClaim']!['create']).not.toHaveBeenCalled();
  });

  it('deletes a recording already used on another claim', async () => {
    mockDb['resellerViewBonusClaim']!['findFirst']!.mockResolvedValueOnce(
      null
    ).mockResolvedValueOnce({ id: 'other' });
    await expect(commit()).rejects.toMatchObject({
      status: 409,
      code: 'DUPLICATE_ANALYTICS_SCREENSHOT',
    });
    expect(mockStorage.deleteResellerObject).toHaveBeenCalled();
  });

  it('refuses when the window closed between the upload and the commit', async () => {
    found(video({ publishedAt: new Date(NOW.getTime() - 60 * DAY) }));
    await expect(commit()).rejects.toMatchObject({
      code: 'BONUS_CLAIM_WINDOW_EXPIRED',
    });
    expect(mockStorage.headEvidence).not.toHaveBeenCalled();
  });
});

describe('the screenshot path and the viewer', () => {
  it('refuses a screenshot on a recording contract and stores nothing', async () => {
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    await expect(
      submitBonusClaim(
        'vid-1',
        { reportedOrganicViews: 5000, analyticsCapturedAt: NOW },
        png,
        'admin-1',
        null
      )
    ).rejects.toMatchObject({
      status: 422,
      code: 'EVIDENCE_MODE_VIDEO_REQUIRED',
    });
    expect(mockStorage.putResellerObject).not.toHaveBeenCalled();
  });

  it('signs a recording from the evidence prefix for 10 minutes and audits the view', async () => {
    mockDb['resellerViewBonusClaim']!['findUnique']!.mockResolvedValue({
      id: 'clm-9',
      resellerId: 'res-1',
      screenshotKey: KEY,
      retentionPurgedAt: null,
      evidenceType: 'VIDEO',
    });
    mockStorage.signResellerObject.mockResolvedValue(
      'https://signed.example/v'
    );

    await expect(
      signBonusScreenshot('clm-9', 'admin-1', null)
    ).resolves.toEqual({
      url: 'https://signed.example/v',
      expiresInSeconds: 600,
    });
    expect(mockStorage.signResellerObject).toHaveBeenCalledWith({
      key: KEY,
      prefix: 'reseller-evidence/',
      expiresInSeconds: 600,
    });
    expect(mockDb['resellerAuditLog']!['create']).toHaveBeenCalled();
  });
});
