/**
 * The switches of View Bonus v2 M2. Both are OFF unless the env value is exactly `true`, so the
 * deploy of this code changes nothing until Davin turns them on (after the Pre-M2 gates: phone
 * benchmark, dedicated R2 evidence bucket with CORS, paid-tier Gemini key).
 *
 * Server only.
 */

import 'server-only';

import { evidenceStorageConfigured } from '@/lib/storage/r2';

/** Screen-recording upload for `VIDEO_RECORDING` contracts. */
export function isVideoEvidenceEnabled(): boolean {
  return (
    process.env['RESELLER_VIDEO_EVIDENCE_ENABLED'] === 'true' &&
    evidenceStorageConfigured()
  );
}

/**
 * Sending recordings to Google. Set the flag only when `GEMINI_API_KEY` belongs to a PAID-tier
 * project: free-tier content is used to improve Google's products.
 */
export function isAiVideoReviewEnabled(): boolean {
  return (
    process.env['RESELLER_AI_REVIEW_ENABLED'] === 'true' &&
    Boolean(process.env['GEMINI_API_KEY'])
  );
}
