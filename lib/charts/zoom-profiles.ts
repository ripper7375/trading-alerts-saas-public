/**
 * The ZOOM (bird's-eye view) timeframe profiles of the stacked charts on
 * `/terminal` and `/free`: which timeframe each pane shows.
 *
 * One list read by the sidebar's Zoom menu, the chart toolbar and both panes,
 * so a profile is described in this file and nowhere else.
 *
 * `H1` and `H4` are DERIVED DISPLAY timeframes: only the chart draws them. They
 * are not part of the canonical `TIMEFRAMES` of `@trading-alerts/types`, which
 * `/api/drawings` and the line alerts accept, so a pair holding one of them is
 * view-only (davintrade-zoom-bird-eye-view-only/, architecture 2 and 3.3).
 *
 * @module lib/charts/zoom-profiles
 */

export type ZoomProfileId = 'M15_M5' | 'H1_M15' | 'H4_H1';

export interface ZoomProfile {
  id: ZoomProfileId;
  /** Timeframe of the upper pane. */
  upper: string;
  /** Timeframe of the lower pane. */
  lower: string;
}

export const ZOOM_PROFILES: readonly ZoomProfile[] = [
  { id: 'M15_M5', upper: 'M15', lower: 'M5' },
  { id: 'H1_M15', upper: 'H1', lower: 'M15' },
  { id: 'H4_H1', upper: 'H4', lower: 'H1' },
];

export const DEFAULT_ZOOM_PROFILE_ID: ZoomProfileId = 'M15_M5';

const DERIVED_TIMEFRAMES: ReadonlySet<string> = new Set(['H1', 'H4']);

export function getZoomProfile(id: ZoomProfileId): ZoomProfile {
  const profile = ZOOM_PROFILES.find((item) => item.id === id);
  if (!profile) throw new Error(`Unknown zoom profile: ${id}`);
  return profile;
}

/** `M15 - M5`: timeframe codes, the same in every language. */
export function timeframePairLabel(upper: string, lower: string): string {
  return `${upper} - ${lower}`;
}

/**
 * Whether a pair of panes is view-only: no drawing tools, no line alerts, no M5
 * overlay and no Market Context badge on either pane. One derived timeframe is
 * enough, so the `M15` pane of `H1 - M15` is view-only too.
 */
export function isViewOnlyPair(upper: string, lower: string): boolean {
  return (
    DERIVED_TIMEFRAMES.has(upper.toUpperCase()) ||
    DERIVED_TIMEFRAMES.has(lower.toUpperCase())
  );
}
