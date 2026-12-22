/**
 * View Bonus v2 contract terms and the pure rules that read them (Reseller View Bonus v2, M1).
 *
 * Pure module: no database, no environment, no `server-only`. The server writes the terms and the
 * admin console previews the same rules from the browser, so it imports only the constants module.
 *
 * Which terms a contract carries depends on its agreement template version:
 *  - v3.1 / v3.2: the terms those signed agreements state (`legacyBonusTerms()`), whatever the
 *    settings say today;
 *  - v3.3: the SystemConfig figures, plus the monthly payout and screen recording evidence the v3.3
 *    wording fixes.
 *
 * @module lib/reseller/bonus-terms
 */

import { PRIMARY_PLATFORMS } from './application-constants';

export type ResellerPlatform = (typeof PRIMARY_PLATFORMS)[number];

/** The three platforms of the v3.1 / v3.2 agreements (Clause 5.1). */
export const LEGACY_PLATFORMS = [
  'TIKTOK',
  'INSTAGRAM_REELS',
  'YOUTUBE_SHORTS',
] as const;

export const BONUS_GEO_MODES = ['VIEWS_ONLY', 'VIEWS_AND_GEO'] as const;
export type BonusGeoMode = (typeof BONUS_GEO_MODES)[number];

export const BONUS_PAYOUT_TERMS = [
  'PER_CLAIM_7BD',
  'MONTHLY_5TH_BY_10TH',
] as const;
export type BonusPayoutTerms = (typeof BONUS_PAYOUT_TERMS)[number];

export const BONUS_EVIDENCE_MODES = [
  'IMAGE_SCREENSHOT',
  'VIDEO_RECORDING',
] as const;
export type BonusEvidenceMode = (typeof BONUS_EVIDENCE_MODES)[number];

/** A rejected claim of a video can be corrected for this long, once. */
export const REJECT_GRACE_DAYS = 7;

const DAY_MS = 86_400_000;

/** The View Bonus v2 columns of a contract row. */
export interface ContractBonusTerms {
  allowedPlatforms: string[];
  bonusGeoMode: BonusGeoMode;
  bonusGeoPlatforms: string[];
  viewBonusGraceDays: number | null;
  maxBonusVideosPerContract: number | null;
  bonusPayoutTerms: BonusPayoutTerms;
  bonusEvidenceMode: BonusEvidenceMode;
  /** A decimal string with two places. */
  bonusMinPayoutUsd: string;
}

/** What the v3.1 / v3.2 agreements state. A fresh object each call: callers may sort its lists. */
export function legacyBonusTerms(): ContractBonusTerms {
  return {
    allowedPlatforms: [...LEGACY_PLATFORMS].sort(),
    bonusGeoMode: 'VIEWS_AND_GEO',
    bonusGeoPlatforms: [...LEGACY_PLATFORMS].sort(),
    viewBonusGraceDays: null,
    maxBonusVideosPerContract: null,
    bonusPayoutTerms: 'PER_CLAIM_7BD',
    bonusEvidenceMode: 'IMAGE_SCREENSHOT',
    bonusMinPayoutUsd: '0.00',
  };
}

/** A JSON column that should hold platform codes: anything else reads as an empty list. */
export function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

/**
 * The geo mode a claim is decided under: the contract asks for the target-country share only when
 * its mode is `VIEWS_AND_GEO` AND the video's platform is one it geo-checks. Stamped on the claim,
 * because money-service never sees the video.
 */
export function effectiveClaimGeoMode(
  contract: { bonusGeoMode: string; bonusGeoPlatforms: unknown },
  platform: string
): BonusGeoMode {
  return contract.bonusGeoMode === 'VIEWS_AND_GEO' &&
    stringList(contract.bonusGeoPlatforms).includes(platform)
    ? 'VIEWS_AND_GEO'
    : 'VIEWS_ONLY';
}

/** The earliest instant a claim can be filed: `publishedAt + viewBonusWindowDays`. */
export function claimOpensAt(publishedAt: Date, windowDays: number): Date {
  return new Date(publishedAt.getTime() + windowDays * DAY_MS);
}

export interface ClaimWindow {
  opensAt: Date;
  /** null = the contract sets no deadline. Includes the reject grace when it applies. */
  closesAt: Date | null;
}

/**
 * When a claim of one video may be filed. `claimClosesAt = claimOpensAt + viewBonusGraceDays`.
 * If the video has exactly one earlier claim and it was rejected, the reseller also has 7 days from
 * that rejection; a second rejection adds nothing, so rejections cannot be looped.
 */
export function claimWindow(input: {
  publishedAt: Date;
  windowDays: number;
  graceDays: number | null;
  /** Every earlier claim of this video. */
  priorClaims: ReadonlyArray<{ status: string; reviewedAt: Date | null }>;
}): ClaimWindow {
  const opensAt = claimOpensAt(input.publishedAt, input.windowDays);
  if (input.graceDays === null) return { opensAt, closesAt: null };

  let closes = opensAt.getTime() + input.graceDays * DAY_MS;
  const [only, ...others] = input.priorClaims;
  if (
    only !== undefined &&
    others.length === 0 &&
    only.status === 'REJECTED' &&
    only.reviewedAt !== null
  ) {
    closes = Math.max(
      closes,
      only.reviewedAt.getTime() + REJECT_GRACE_DAYS * DAY_MS
    );
  }
  return { opensAt, closesAt: new Date(closes) };
}
