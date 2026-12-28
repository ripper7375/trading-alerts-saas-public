/**
 * The kill switch of the automatic ban system (design v1.2 §8.7, §14.2; order UB-3, K6): the Redis
 * key `ub:kill`, which the detection units (UB-6) read. It does not stop a manual ban and lifts no
 * ban. Each change writes one audit row; with Redis unreachable nothing is changed and the state is
 * `unknown`, never assumed.
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';
import { getRedisClient } from '@/lib/redis/client';

import type { KillSwitchState } from './types';

export const UB_KILL_KEY = 'ub:kill';

/** The longest the page waits for Redis before it says the state is unknown. */
const READ_TIMEOUT_MS = 2_000;

export class KillSwitchUnavailableError extends Error {
  constructor(readonly reason: unknown) {
    super('Redis is not answering');
    this.name = 'KillSwitchUnavailableError';
  }
}

export async function readKillSwitch(): Promise<KillSwitchState> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const found = await Promise.race([
      getRedisClient().exists(UB_KILL_KEY),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('redis gave no answer in time')),
          READ_TIMEOUT_MS
        );
      }),
    ]);
    return found > 0 ? 'on' : 'off';
  } catch (error) {
    console.error('[user-ban] kill switch unreadable:', error);
    return 'unknown';
  } finally {
    clearTimeout(timer);
  }
}

async function writeKey(on: boolean): Promise<void> {
  const redis = getRedisClient();
  // A command given to a client that lost its server could still run after this call failed.
  if (['close', 'reconnecting', 'end'].includes(redis.status)) {
    throw new Error('not connected');
  }
  if (on) await redis.set(UB_KILL_KEY, '1');
  else await redis.del(UB_KILL_KEY);
}

/** The audit row is kept only if Redis took the change. */
export async function setKillSwitch(
  on: boolean,
  adminId: string
): Promise<void> {
  await prisma.$transaction(
    async (tx) => {
      await tx.userBanAuditLog.create({
        data: {
          actorType: 'ADMIN',
          actorId: adminId,
          action: on ? 'KILL_SWITCH_ON' : 'KILL_SWITCH_OFF',
          detail: { stepUp: true },
        },
      });
      try {
        await writeKey(on);
      } catch (error) {
        throw new KillSwitchUnavailableError(error);
      }
    },
    { timeout: 10_000 }
  );
}
