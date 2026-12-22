/**
 * @jest-environment node
 */

/**
 * Pre-merge polish, behaviour of the two new admin routes:
 *  - POST /api/admin/resellers/[id]/codes/report-sold: the admin marks unpaid codes as sold;
 *  - GET  /api/admin/resellers/[id]/contracts/[contractId]/draft-docx: the filled Draft .docx.
 */

jest.mock('server-only', () => ({}));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: () => mockRequireAdmin(),
}));
const mockReportSold = jest.fn();
jest.mock('@/lib/reseller/inventory-ops', () => ({
  reportCodesSold: (...a: unknown[]) => mockReportSold(...a),
}));
jest.mock('@/lib/reseller/config', () => ({
  requireResellerPricing: jest.fn(),
  getResellerSettings: jest.fn(),
  ResellerPricingUnsetError: class extends Error {},
  resellerPricingUnsetBody: () => ({}),
}));
const mockDb: Record<string, Record<string, jest.Mock>> = {
  resellerContract: { findUnique: jest.fn() },
  resellerAuditLog: { create: jest.fn() },
};
jest.mock('@/lib/db/prisma', () => ({
  prisma: new Proxy({}, { get: (_t, key: string) => mockDb[key] }),
}));

import { NextRequest } from 'next/server';

import { POST as reportSoldPOST } from '@/app/api/admin/resellers/[id]/codes/report-sold/route';
import { GET as draftGET } from '@/app/api/admin/resellers/[id]/contracts/[contractId]/draft-docx/route';
import { AuthError } from '@/lib/auth/errors';
import { readZip } from '@/lib/reseller/agreement-docx';
import {
  DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION,
  computeScheduleASha256,
  type ScheduleATerms,
} from '@/lib/reseller/agreement-template';
import { scheduleATermsOf } from '@/lib/reseller/contract-ops';

const dec = (s: string) => ({
  toString: () => s,
  toFixed: (d: number) => Number(s).toFixed(d),
});

function contractRow(over: Record<string, unknown> = {}) {
  const row = {
    id: 'con-1',
    resellerId: 'res-1',
    contractNumber: 'DT-2027-001',
    status: 'DRAFT',
    agreementTemplateVersion: DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION,
    agreementLanguage: 'EN',
    startDate: new Date('2027-01-01T00:00:00.000Z'),
    endDate: new Date('2027-12-31T00:00:00.000Z'),
    wholesalePriceUsd: dec('8.00'),
    retailPriceUsd: dec('20.00'),
    codeDurationDays: 30,
    initialBatchSize: 10,
    maxUnpaidCodes: 10,
    pendingCodeTtlDays: 90,
    remittanceSlaHours: 48,
    viewBonusRatePer1kUsd: dec('1.50'),
    viewBonusCapUsd: dec('30.00'),
    viewBonusWindowDays: 30,
    minGeoSharePct: dec('50.00'),
    eligibleCountries: ['TH', 'MY'],
    allowedPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    bonusGeoMode: 'VIEWS_AND_GEO',
    bonusGeoPlatforms: ['INSTAGRAM_REELS', 'TIKTOK', 'YOUTUBE_SHORTS'],
    viewBonusGraceDays: null,
    maxBonusVideosPerContract: null,
    bonusPayoutTerms: 'PER_CLAIM_7BD',
    bonusEvidenceMode: 'IMAGE_SCREENSHOT',
    bonusMinPayoutUsd: dec('0.00'),
    governingJurisdiction: 'Wyoming, USA',
    localCourtVenue: 'Courts of Bangkok & Sons',
    scheduleASha256: '',
    ...over,
  };
  if (!over['scheduleASha256']) {
    row.scheduleASha256 = computeScheduleASha256(
      scheduleATermsOf(row as never) as ScheduleATerms
    );
  }
  return row;
}

const post = (body: unknown) =>
  reportSoldPOST(
    new NextRequest(
      'http://localhost/api/admin/resellers/res-1/codes/report-sold',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '9.9.9.9, 1.1.1.1',
        },
        body: JSON.stringify(body),
      }
    ),
    { params: Promise.resolve({ id: 'res-1' }) }
  );

const get = (id = 'res-1', contractId = 'con-1') =>
  draftGET(
    new NextRequest(
      `http://localhost/api/admin/resellers/${id}/contracts/${contractId}/draft-docx`
    ),
    { params: Promise.resolve({ id, contractId }) }
  );

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockDb['resellerAuditLog']!['create']!.mockResolvedValue({});
});
afterEach(() => jest.restoreAllMocks());

describe('POST /api/admin/resellers/[id]/codes/report-sold', () => {
  const reported = {
    reported: 2,
    soldReportedAt: '2026-12-17T09:00:00.000Z',
    sequenceLabels: ['TON-001', 'TON-002'],
  };

  it('marks the codes of the reseller in the path as sold, as ADMIN, and never caches', async () => {
    mockReportSold.mockResolvedValue(reported);

    const response = await post({
      codeIds: ['c1', 'c2'],
      soldAt: '2026-12-16T08:30:00.000Z',
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual(reported);
    expect(mockReportSold).toHaveBeenCalledWith({
      resellerId: 'res-1',
      codeIds: ['c1', 'c2'],
      soldAt: new Date('2026-12-16T08:30:00.000Z'),
      actorId: 'admin-1',
      actorRole: 'ADMIN',
      ipAddress: '9.9.9.9',
    });
  });

  it('refuses a non-admin before reading the body', async () => {
    mockRequireAdmin.mockRejectedValue(new AuthError('no', 'FORBIDDEN', 403));
    const response = await post({ codeIds: ['c1'] });
    expect(response.status).toBe(403);
    expect(mockReportSold).not.toHaveBeenCalled();
  });

  it.each([
    [{ codeIds: [] }],
    [{ codeIds: ['c1', 'c1'] }],
    [{ codeIds: ['c1'], resellerId: 'other' }],
    [{ codeIds: ['c1'], soldAt: 'garbage' }],
  ])('400s the body %j', async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(mockReportSold).not.toHaveBeenCalled();
  });

  it("answers 404 for a code that is not this reseller's and 409 for an already reported one", async () => {
    const { AdminApiError } = jest.requireActual('@/lib/reseller/admin-api');
    mockReportSold.mockRejectedValueOnce(
      new AdminApiError(404, 'NOT_FOUND', 'x')
    );
    expect((await post({ codeIds: ['c-other'] })).status).toBe(404);
    mockReportSold.mockRejectedValueOnce(
      new AdminApiError(409, 'ALREADY_REPORTED', 'x')
    );
    expect((await post({ codeIds: ['c1'] })).status).toBe(409);
  });
});

describe('GET /api/admin/resellers/[id]/contracts/[contractId]/draft-docx', () => {
  const DOCX =
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  it.each(['EN', 'TH'])(
    'returns the filled %s Draft with the .docx headers, the hash printed, and an audit row',
    async (language) => {
      const row = contractRow({ agreementLanguage: language });
      mockDb['resellerContract']!['findUnique']!.mockResolvedValue(row);

      const response = await get();

      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe(DOCX);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('content-disposition')).toBe(
        `attachment; filename="DavinTrade_Reseller_Agreement_DT-2027-001_${language}.docx"`
      );
      const bytes = Buffer.from(await response.arrayBuffer());
      expect(bytes.subarray(0, 2).toString()).toBe('PK');
      const xml = readZip(bytes)
        .find((e) => e.name === 'word/document.xml')!
        .data.toString('utf8');
      expect(xml).not.toMatch(/\{\{|\}\}/);
      expect(xml).toContain(row.scheduleASha256);
      expect(xml).toContain('DT-2027-001');
      expect(xml).toContain('Courts of Bangkok &amp; Sons');
      expect(mockDb['resellerAuditLog']!['create']).toHaveBeenCalledWith({
        data: expect.objectContaining({
          resellerId: 'res-1',
          actorId: 'admin-1',
          action: 'CONTRACT_DRAFT_DOWNLOADED',
          entityType: 'ResellerContract',
          entityId: 'con-1',
        }),
      });
    }
  );

  it('answers 404 when the contract belongs to another reseller or does not exist, and writes no audit row', async () => {
    mockDb['resellerContract']!['findUnique']!.mockResolvedValue(
      contractRow({ resellerId: 'someone-else' })
    );
    expect((await get()).status).toBe(404);
    mockDb['resellerContract']!['findUnique']!.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
    expect(mockDb['resellerAuditLog']!['create']).not.toHaveBeenCalled();
  });

  it('refuses (409) a contract whose stored hash no longer matches its figures', async () => {
    mockDb['resellerContract']!['findUnique']!.mockResolvedValue(
      contractRow({ scheduleASha256: 'a'.repeat(64) })
    );
    const response = await get();
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe('SCHEDULE_A_MISMATCH');
    expect(mockDb['resellerAuditLog']!['create']).not.toHaveBeenCalled();
  });

  it('refuses a non-admin before touching the database', async () => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('no', 'UNAUTHORIZED', 401)
    );
    expect((await get()).status).toBe(401);
    expect(mockDb['resellerContract']!['findUnique']).not.toHaveBeenCalled();
  });
});
