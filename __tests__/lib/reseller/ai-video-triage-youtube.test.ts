/**
 * @jest-environment node
 */

/**
 * View Bonus v2 M3: how the YouTube API figures change the triage of a `YOUTUBE_SHORTS` claim. The
 * API is authoritative; the recording must agree with it. Pure: no I/O.
 */

import {
  triageReview,
  type ApiEvidence,
  type TriageContext,
  type VideoAnalysis,
} from '@/lib/reseller/ai-video-triage';

const PUBLISHED = new Date('2026-11-01T18:00:00.000Z');

const analysis = (over: Partial<VideoAnalysis> = {}): VideoAnalysis => ({
  platformShown: 'YOUTUBE_SHORTS',
  interfaceShown: 'DESKTOP_BROWSER',
  accountHandle: '@creator',
  matchesSubmittedPost: 'YES',
  reloadObserved: true,
  organicViews: 1000,
  countryShares: [{ countryCode: 'TH', percent: 80 }],
  paidOrAdViewsDetected: false,
  tamperSignals: [],
  instructionLikeTextSeen: false,
  postPublishedDate: '2026-11-01',
  recordingDate: '2026-12-05',
  durationSeconds: 10,
  confidence: 0.97,
  notes: '',
  ...over,
});

const api = (over: Partial<ApiEvidence> = {}): ApiEvidence => ({
  status: 'VERIFIED',
  errorCode: null,
  publishedAt: PUBLISHED,
  organicViews: 1000,
  targetGeoSharePct: 80,
  paidViewsDetected: false,
  ...over,
});

const context = (over: Partial<TriageContext> = {}): TriageContext => ({
  platform: 'YOUTUBE_SHORTS',
  bonusGeoMode: 'VIEWS_AND_GEO',
  eligibleCountries: ['TH'],
  minGeoSharePct: 70,
  publishedAt: PUBLISHED,
  uploadedAt: new Date('2026-12-05T00:00:00.000Z'),
  rateCents: 100,
  capCents: 2000,
  monthlyBonusCents: 0,
  random: 0.99,
  api: api(),
  ...over,
});

const triage = (
  a: Partial<VideoAnalysis> = {},
  c: Partial<TriageContext> = {}
) => triageReview(analysis(a), context(c));

describe('API-verified YouTube Shorts', () => {
  it('lifts the phone-app-only rule: a clean desktop Studio recording is GREEN', () => {
    expect(triage()).toMatchObject({ lane: 'GREEN', reasons: [] });
  });

  it('lifts it for a mobile browser too, but not for an unreadable interface', () => {
    expect(triage({ interfaceShown: 'MOBILE_BROWSER' }).lane).toBe('GREEN');
    expect(triage({ interfaceShown: 'UNKNOWN' }).reasons).toContain(
      'NOT_MOBILE_APP'
    );
  });

  it.each([
    ['tamper signals', { tamperSignals: ['cut at 3s'] }, {}, 'TAMPER_SIGNALS'],
    [
      'a post that is not matched',
      { matchesSubmittedPost: 'UNCERTAIN' as const },
      {},
      'NOT_MOBILE_APP',
    ],
    [
      'a publish date that differs from the typed one',
      {},
      { api: api({ publishedAt: new Date('2026-10-20T00:00:00.000Z') }) },
      'API_PUBLISH_DATE_MISMATCH',
    ],
    [
      'ad traffic',
      {},
      { api: api({ paidViewsDetected: true }) },
      'API_AD_TRAFFIC',
    ],
  ])('keeps a desktop recording out of GREEN on %s', (_n, a, c, reason) => {
    const verdict = triage(a, c);
    expect(verdict.lane).not.toBe('GREEN');
    expect(verdict.reasons).toContain(reason);
    expect(verdict.reasons).toContain('NOT_MOBILE_APP');
  });

  it.each([
    [1050, 'GREEN'],
    [950, 'GREEN'],
    [1060, 'AMBER'],
    [900, 'AMBER'],
    [1600, 'RED'],
  ])(
    'compares the recording (%i views) with the API (1000) at 5 %%: %s',
    (organicViews, lane) => {
      const verdict = triage({ organicViews });
      expect(verdict.lane).toBe(lane);
      expect(verdict.reasons.includes('API_VIEWS_MISMATCH')).toBe(
        lane !== 'GREEN'
      );
    }
  );

  it('takes the target share from the API, not from the screen', () => {
    expect(
      triage({ countryShares: [{ countryCode: 'TH', percent: 40 }] }).lane
    ).toBe('GREEN');
    expect(
      triage({}, { api: api({ targetGeoSharePct: 69.99 }) })
    ).toMatchObject({ lane: 'RED', reasons: ['GEO_BELOW_MINIMUM'] });
  });

  it('is AMBER when a geo share is required and the API has none', () => {
    expect(
      triage({}, { api: api({ targetGeoSharePct: null }) }).reasons
    ).toEqual(['API_GEO_UNAVAILABLE']);
    expect(
      triage(
        {},
        {
          bonusGeoMode: 'VIEWS_ONLY',
          api: api({ targetGeoSharePct: null }),
        }
      ).lane
    ).toBe('GREEN');
  });

  it('judges the monthly review figure on the API views', () => {
    const verdict = triage(
      {},
      { monthlyBonusCents: 9_950, rateCents: 100, capCents: 100_000 }
    );
    expect(verdict.reasons).toContain('MONTHLY_PAYOUT_THRESHOLD');
  });

  it('is still subject to the random audit sample', () => {
    expect(triage({}, { random: 0.01 })).toMatchObject({
      lane: 'AMBER',
      auditSampled: true,
    });
  });
});

describe('YouTube Shorts without a verified API answer', () => {
  it('is never GREEN while the data is pending, phone app or not', () => {
    const verdict = triage(
      { interfaceShown: 'MOBILE_APP' },
      { api: api({ status: 'PENDING_DATA', organicViews: null }) }
    );
    expect(verdict).toMatchObject({
      lane: 'AMBER',
      reasons: ['API_PENDING_DATA'],
    });
  });

  it.each([
    ['OWNERSHIP_MISMATCH', 'RED', 'API_OWNERSHIP_MISMATCH'],
    ['VIDEO_NOT_FOUND', 'RED', 'API_VIDEO_NOT_FOUND'],
    ['VIEWS_ABOVE_PUBLIC_COUNT', 'AMBER', 'API_UNVERIFIED'],
  ])('a FAILED check with %s is %s', (errorCode, lane, reason) => {
    const verdict = triage(
      { interfaceShown: 'MOBILE_APP' },
      { api: api({ status: 'FAILED', errorCode, organicViews: null }) }
    );
    expect(verdict.lane).toBe(lane);
    expect(verdict.reasons).toContain(reason);
  });

  it('follows the M2 rules when the channel is not connected', () => {
    const skipped = api({ status: 'SKIPPED', errorCode: 'NOT_CONNECTED' });
    expect(triage({}, { api: skipped }).reasons).toEqual(['NOT_MOBILE_APP']);
    expect(
      triage({ interfaceShown: 'MOBILE_APP' }, { api: skipped }).lane
    ).toBe('GREEN');
  });

  it('ignores API figures on any other platform', () => {
    const verdict = triage({ platformShown: 'TIKTOK' }, { platform: 'TIKTOK' });
    expect(verdict.reasons).toEqual(['NOT_MOBILE_APP']);
  });
});
