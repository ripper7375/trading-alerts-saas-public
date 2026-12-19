/**
 * @jest-environment node
 */

/**
 * The View Bonus request bodies (Reseller Milestone 4): the decision body the PATCH route validates
 * and forwards, and the multipart fields of a claim upload.
 */

jest.mock('server-only', () => ({}));

import {
  bonusDecisionSchema,
  revealAdCodeSchema,
  submitBonusClaimSchema,
  submitVideoSchema,
} from '@/lib/reseller/admin-schemas';

const approve = {
  action: 'APPROVE',
  verifiedOrganicViews: 25_000,
  targetGeoSharePct: 71.5,
  botCheckPassed: true,
};
const pay = {
  action: 'PAY',
  payoutMethod: 'WISE',
  payoutReference: 'WISE-123456',
  paidAt: '2026-12-16T10:00:00.000Z',
};

describe('bonusDecisionSchema', () => {
  it('accepts a complete body for each action', () => {
    for (const body of [
      { action: 'UNDER_REVIEW' },
      approve,
      pay,
      { action: 'REJECT', rejectReason: 'Views include paid promotion' },
    ]) {
      expect(bonusDecisionSchema.safeParse(body).success).toBe(true);
    }
  });

  it.each([
    ['an unknown key (an admin id)', { ...approve, adminId: 'evil' }],
    ['an unknown action', { action: 'REFUND' }],
    ['APPROVE without views', { ...approve, verifiedOrganicViews: undefined }],
    [
      'APPROVE without the bot check',
      { ...approve, botCheckPassed: undefined },
    ],
    ['fractional views', { ...approve, verifiedOrganicViews: 10.5 }],
    ['negative views', { ...approve, verifiedOrganicViews: -1 }],
    ['a share above 100', { ...approve, targetGeoSharePct: 100.5 }],
    ['a share with 3 decimals', { ...approve, targetGeoSharePct: 70.123 }],
    ['PAY by card', { ...pay, payoutMethod: 'STRIPE' }],
    ['PAY without a reference', { ...pay, payoutReference: undefined }],
    ['PAY with a short reference', { ...pay, payoutReference: 'ab' }],
    ['PAY without a date', { ...pay, paidAt: undefined }],
    ['PAY with a null date', { ...pay, paidAt: null }],
    ['PAY with an empty date', { ...pay, paidAt: '' }],
    ['REJECT without a reason', { action: 'REJECT' }],
    ['REJECT with a short reason', { action: 'REJECT', rejectReason: 'no' }],
  ])('refuses %s', (_name, body) => {
    expect(bonusDecisionSchema.safeParse(body).success).toBe(false);
  });

  it('turns paidAt into a Date that the route forwards as an ISO string', () => {
    const parsed = bonusDecisionSchema.parse(pay);
    expect(parsed.paidAt).toBeInstanceOf(Date);
    expect(JSON.parse(JSON.stringify(parsed)).paidAt).toBe(
      '2026-12-16T10:00:00.000Z'
    );
  });
});

describe('submitBonusClaimSchema', () => {
  it('reads the multipart text fields', () => {
    expect(
      submitBonusClaimSchema.parse({
        reportedOrganicViews: '12000',
        analyticsCapturedAt: '2026-12-16T00:00:00.000Z',
      })
    ).toEqual({
      reportedOrganicViews: 12_000,
      analyticsCapturedAt: new Date('2026-12-16T00:00:00.000Z'),
    });
  });
  it.each([
    [{ reportedOrganicViews: '', analyticsCapturedAt: '2026-12-16T00:00:00Z' }],
    [
      {
        reportedOrganicViews: '12.5',
        analyticsCapturedAt: '2026-12-16T00:00:00Z',
      },
    ],
    [
      {
        reportedOrganicViews: '-5',
        analyticsCapturedAt: '2026-12-16T00:00:00Z',
      },
    ],
    [{ reportedOrganicViews: '5', analyticsCapturedAt: '' }],
    [{ reportedOrganicViews: '5', analyticsCapturedAt: undefined }],
    [
      {
        reportedOrganicViews: undefined,
        analyticsCapturedAt: '2026-12-16T00:00:00Z',
      },
    ],
  ])('refuses %j', (body) => {
    expect(submitBonusClaimSchema.safeParse(body).success).toBe(false);
  });
});

describe('submitVideoSchema and revealAdCodeSchema', () => {
  it('needs an https draft link', () => {
    const ok = {
      platform: 'TIKTOK',
      title: 'Gold',
      draftUrl: 'https://example.com/d',
    };
    expect(submitVideoSchema.safeParse(ok).success).toBe(true);
    for (const draftUrl of ['http://example.com', 'javascript:alert(1)', '']) {
      expect(submitVideoSchema.safeParse({ ...ok, draftUrl }).success).toBe(
        false
      );
    }
    expect(
      submitVideoSchema.safeParse({ ...ok, platform: 'FACEBOOK' }).success
    ).toBe(false);
  });
  it('reveals one of two kinds only', () => {
    expect(revealAdCodeSchema.safeParse({ kind: 'SPARK' }).success).toBe(true);
    expect(
      revealAdCodeSchema.safeParse({ kind: 'META_PARTNERSHIP' }).success
    ).toBe(true);
    expect(revealAdCodeSchema.safeParse({ kind: 'ALL' }).success).toBe(false);
    expect(
      revealAdCodeSchema.safeParse({ kind: 'SPARK', extra: 1 }).success
    ).toBe(false);
  });
});
