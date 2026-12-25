/**
 * The one writer of the gate keys (design v1.2 §9.2, order UB2-9).
 *
 * `sync` does not take an instruction ("ban", "unban"): it reads what the database says about the
 * account and makes Redis say the same. So it is safe to run twice, late or out of order, which an
 * outbox replay does. It holds the user's row lock while it writes, so a ban or unban cannot commit
 * between the read and the write and leave a stale tombstone behind.
 *
 * An ADMIN never gets a key: the gate has no role in it and would lock them out.
 */

import { Injectable } from '@nestjs/common';

import {
  BAN_KEY_PREFIX,
  forgetSessionState,
  isAccountBarred,
  LATCH_KEY_PREFIX,
} from '../auth/user-active.util';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

import { USER_BAN_EVENTS_CHANNEL, type UserBanSignal } from './ban-events';

/** The longest one Redis step may take while the row lock is held. */
export const GATE_SYNC_TIMEOUT_MS = 1_000;

function withinDeadline<T>(work: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new Error(`redis gave no answer within ${GATE_SYNC_TIMEOUT_MS} ms`)
        ),
      GATE_SYNC_TIMEOUT_MS
    );
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

@Injectable()
export class BanGateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  /**
   * Make the keys match the account. `clearLatch` also removes the 120 s latch of an account that
   * is not barred (an unban); a barred account's latch is always removed, the tombstone replaces it.
   * Throws when Redis cannot be written.
   */
  async sync(
    userId: string,
    options: { clearLatch?: boolean } = {}
  ): Promise<void> {
    let accountStatus: UserBanSignal['accountStatus'];
    try {
      accountStatus = await this.write(userId, options);
    } finally {
      // The caller has already committed, so this process must not keep what it knew before,
      // whether or not Redis could be written. Other processes expire within two seconds, or
      // within the 30 s snapshot while Redis is down.
      forgetSessionState(userId);
    }
    const signal: UserBanSignal = { userId, accountStatus };
    await withinDeadline(
      this.client().publish(USER_BAN_EVENTS_CHANNEL, JSON.stringify(signal))
    );
  }

  /** Read the account and write its keys, under the row lock. */
  private write(
    userId: string,
    options: { clearLatch?: boolean }
  ): Promise<UserBanSignal['accountStatus']> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { role: true, accountStatus: true },
      });
      const barred = user !== null && isAccountBarred(user);
      const banKey = `${BAN_KEY_PREFIX}${userId}`;
      const latchKey = `${LATCH_KEY_PREFIX}${userId}`;
      const client = this.client();
      if (barred) {
        await withinDeadline(
          Promise.all([client.set(banKey, '1'), client.del(latchKey)])
        );
      } else {
        await withinDeadline(
          options.clearLatch ? client.del(banKey, latchKey) : client.del(banKey)
        );
      }
      return barred ? user.accountStatus : 'ACTIVE';
    });
  }

  /** A client that lost its server would hold the command until it is back: do not wait. */
  private client() {
    const client = this.redis.getClient();
    const { status } = client;
    if (status === 'close' || status === 'reconnecting' || status === 'end') {
      throw new Error('redis is not connected');
    }
    return client;
  }
}
