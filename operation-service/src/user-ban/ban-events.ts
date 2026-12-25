/**
 * The `ub:events` Redis channel (design v1.2 §14.2): published after an account's state has
 * committed, so a subscriber can act at once. Best effort only: the gate keys and the database are
 * the truth.
 */

export const USER_BAN_EVENTS_CHANNEL = 'ub:events';

export interface UserBanSignal {
  userId: string;
  accountStatus: 'ACTIVE' | 'BANNED' | 'TERMINATED';
}

/** The message, or null for anything that is not one. */
export function parseUserBanSignal(raw: string): UserBanSignal | null {
  try {
    const value: unknown = JSON.parse(raw);
    if (value === null || typeof value !== 'object') return null;
    const { userId, accountStatus } = value as Record<string, unknown>;
    if (typeof userId !== 'string' || userId === '') return null;
    if (
      accountStatus !== 'ACTIVE' &&
      accountStatus !== 'BANNED' &&
      accountStatus !== 'TERMINATED'
    ) {
      return null;
    }
    return { userId, accountStatus };
  } catch {
    return null;
  }
}
