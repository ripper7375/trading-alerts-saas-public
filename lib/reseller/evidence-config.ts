/**
 * The one place for the View Bonus screen-recording limits and review thresholds
 * (View Bonus v2 M2). Change a figure here; nothing else needs editing.
 *
 * The size and duration figures are TENTATIVE until the Pre-M2 benchmark on three real phones per
 * platform (R13) is done. They are pure constants: client components import this file, so it must
 * never read a secret or import a server module.
 */

/** Largest recording accepted (R13 tentative: 30 MB, may go up to 50 MB). */
export const MAX_EVIDENCE_VIDEO_BYTES = 30 * 1024 * 1024;

/** The clip length asked of the reseller. A recording outside it can never be GREEN. */
export const EVIDENCE_DURATION_TARGET_SECONDS = { min: 5, max: 15 } as const;

/** The browser refuses a clip outside this wider range (only when it can read the length). */
export const EVIDENCE_DURATION_TOLERANCE_SECONDS = { min: 3, max: 45 } as const;

export const EVIDENCE_VIDEO_CONTENT_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
] as const;
export type EvidenceVideoContentType =
  (typeof EVIDENCE_VIDEO_CONTENT_TYPES)[number];

/** How long the presigned PUT URL is valid. */
export const EVIDENCE_PUT_URL_TTL_SECONDS = 5 * 60;

/** How long an admin's playback URL is valid: seeking makes new range requests. */
export const EVIDENCE_VIEW_URL_TTL_SECONDS = 10 * 60;

/** An uploaded recording that no claim took is deleted after this. */
export const EVIDENCE_UPLOAD_PURGE_AFTER_MS = 24 * 60 * 60_000;

// ─── AI pre-screen ──────────────────────────────────────────────────────────────

/** Frames per second sampled from the recording (the provider default of 1 misses cuts). */
export const AI_REVIEW_VIDEO_FPS = 4;

/** `GREEN` needs at least this model confidence. */
export const AI_REVIEW_MIN_CONFIDENCE = 0.9;

/** The share of otherwise-GREEN claims sent to AMBER at random (audit sample). */
export const AI_REVIEW_AUDIT_SAMPLE_PCT = 10;

/**
 * A claim that would take the reseller's View Bonus for this calendar month (UTC) above this
 * figure is not GREEN.
 */
export const AI_REVIEW_MONTHLY_PAYOUT_REVIEW_USD = 100;

/** After this many failed attempts the claim goes to AMBER for manual review. */
export const AI_REVIEW_MAX_ATTEMPTS = 3;

/** A QUEUED or PROCESSING review untouched for this long is stuck. */
export const AI_REVIEW_STALE_AFTER_MS = 10 * 60_000;

// ─── YouTube API reconciliation (M3) ────────────────────────────────────────────

/** The recording's view count may differ from the API's organic views by this much. */
export const API_VIDEO_VIEWS_TOLERANCE_PCT = 5;

/**
 * A recording showing this much MORE than the API is RED, not merely AMBER. Deliberately wide: a
 * screen also shows views after the window end, which the API query never counts.
 */
export const API_VIDEO_VIEWS_RED_PCT = 50;

/** Most pending API checks one recovery run takes. */
export const API_RETRY_BATCH = 10;

/** Most claims one batch approval may carry (money-service enforces the same). */
export const BONUS_BATCH_APPROVE_MAX = 50;
