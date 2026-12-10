/**
 * The switch between the guided chat and live AI on `/terminal-ads` (plan TA-P4, §5.6, decision D3).
 *
 * `TERMINAL_ADS_LIVE_AI` is off by default and is not the capability itself: Stack D going live for
 * signed-in traders does not by itself give guests real answers. The flag counts only while the
 * analyst is `live` for everybody (`replyAvailability`), so it cannot be turned on ahead of Stack D.
 * Today `REPLY_ENABLED` is set nowhere, so the answer is always `false` and `/terminal-ads` runs the
 * guided chat.
 *
 * Pure read of the env object the caller passes (the page passes `process.env` at request time).
 * Server only: `lib/reply/server/flags` is `server-only`.
 *
 * @module lib/ads/live-ai-flag
 */

import 'server-only';

import { replyAvailability, type Env } from '@/lib/reply/server/flags';

export const TERMINAL_ADS_LIVE_AI_ENV = 'TERMINAL_ADS_LIVE_AI';

/** True only for the exact text `true` AND an analyst that is `live`; every other case is false. */
export function isTerminalAdsLiveAiEnabled(env: Env): boolean {
  return (
    env[TERMINAL_ADS_LIVE_AI_ENV] === 'true' &&
    replyAvailability(env) === 'live'
  );
}
