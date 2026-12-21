import type { PublisherLike } from '../alert-engine/notify-bridge.service';

/**
 * The "re-read your PRO time now" signal of the PRO countdown meter (Phase 3).
 *
 * The outbox consumer publishes `{ userId }` on a Redis channel when a code is
 * redeemed or a plan is withdrawn; the realtime gateway relays it to the
 * user's room as `pro_time_changed`, with no data. The browser then re-reads
 * the snapshot API, so the policy stays in one place.
 *
 * @module realtime/pro-time-signal
 */

/** Redis channel, internal to the server side. */
export const PRO_TIME_CHANGED_CHANNEL = 'pro-time:changed';

/** Socket.IO event sent to the room `user:{id}`; it carries no arguments. */
export const PRO_TIME_CHANGED_EVENT = 'pro_time_changed';

export interface ProTimeChangedMessage {
  userId: string;
}

/** The message, or null for anything that is not a usable `{ userId }`. */
export function parseProTimeChanged(raw: string): ProTimeChangedMessage | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    const userId = (value as { userId?: unknown }).userId;
    return typeof userId === 'string' && userId !== '' ? { userId } : null;
  } catch {
    return null;
  }
}

export function publishProTimeChanged(
  redis: PublisherLike,
  userId: string
): Promise<unknown> {
  const message: ProTimeChangedMessage = { userId };
  return redis.publish(PRO_TIME_CHANGED_CHANNEL, JSON.stringify(message));
}
