import { describe, expect, it, jest } from '@jest/globals';

import { isChartZoomEnabled } from '@/lib/charts/zoom-flag';
import {
  DEFAULT_ZOOM_PROFILE_ID,
  ZOOM_PROFILES,
  getZoomProfile,
  isViewOnlyPair,
  timeframePairLabel,
} from '@/lib/charts/zoom-profiles';

jest.mock('server-only', () => ({}));

describe('zoom profiles', () => {
  it('offers M15 - M5, H1 - M15 and H4 - H1, in that order', () => {
    expect(
      ZOOM_PROFILES.map((p) => timeframePairLabel(p.upper, p.lower))
    ).toEqual(['M15 - M5', 'H1 - M15', 'H4 - H1']);
  });

  it('opens on M15 - M5', () => {
    expect(getZoomProfile(DEFAULT_ZOOM_PROFILE_ID)).toMatchObject({
      upper: 'M15',
      lower: 'M5',
    });
  });

  it('keeps only M15 - M5 interactive', () => {
    expect(ZOOM_PROFILES.map((p) => isViewOnlyPair(p.upper, p.lower))).toEqual([
      false,
      true,
      true,
    ]);
    expect(isViewOnlyPair('h4', 'm15')).toBe(true);
    expect(isViewOnlyPair('M1', 'M5')).toBe(false);
  });
});

describe('isChartZoomEnabled', () => {
  it.each([
    ['true', true],
    [undefined, false],
    ['', false],
    ['TRUE', false],
    ['1', false],
  ])('CHART_ZOOM_ENABLED=%j gives %s', (value, expected) => {
    expect(isChartZoomEnabled({ CHART_ZOOM_ENABLED: value })).toBe(expected);
  });
});
