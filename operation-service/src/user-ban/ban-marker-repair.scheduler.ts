/**
 * The ban markers, made to agree with the database again (design §17.2, order UB-7a). A ban or an
 * unban that ran while Redis failed left the marker missing or behind; here it is found and given
 * to `BanGateService.sync`, which stays the one writer of the key. An account whose marker already
 * agrees is not touched, so nothing is published for it.
 *
 * Gated like the other worker jobs: every process builds it, only main-worker.ts enables it.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import { CronLockService } from '../alert-engine/cron-lock.service';
import { BAN_KEY_PREFIX, isAccountBarred } from '../auth/user-active.util';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

import { BanGateService } from './ban-gate.service';

const REPAIR_INTERVAL_MS = 5 * 60_000;
/** The most accounts one run repairs; the next run takes the rest. */
const REPAIR_LIMIT = 500;
const SCAN_COUNT = 500;

@Injectable()
export class BanMarkerRepairScheduler {
  private readonly logger = new Logger(BanMarkerRepairScheduler.name);
  private active = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly gate: BanGateService,
    private readonly cronLock: CronLockService
  ) {}

  /** Called once by main-worker.ts after bootstrap. */
  enable(): void {
    this.active = true;
    this.logger.log('ban marker repair enabled (every 5 minutes)');
  }

  @Interval(REPAIR_INTERVAL_MS)
  async tick(): Promise<void> {
    if (!this.active) return;
    if (
      !(await this.cronLock.acquire(
        'ub-ban-marker-repair',
        REPAIR_INTERVAL_MS - 5_000
      ))
    ) {
      return;
    }
    try {
      await this.run();
    } catch (error) {
      // The kind only: a database error's message can quote the values of a query.
      this.logger.error('Ban marker repair failed', { kind: kindOf(error) });
    }
  }

  async run(): Promise<void> {
    const marked = await this.markedUserIds();
    const accounts = await this.prisma.user.findMany({
      where: { accountStatus: { in: ['BANNED', 'TERMINATED'] } },
      select: { id: true, role: true, accountStatus: true },
    });
    const barred = new Set(
      accounts.filter(isAccountBarred).map((account) => account.id)
    );
    const missing = [...barred].filter((id) => !marked.has(id));
    const leftOver = [...marked].filter((id) => !barred.has(id));
    if (missing.length === 0 && leftOver.length === 0) return;

    this.logger.log(
      `ban markers out of step: ${missing.length} missing, ${leftOver.length} left over`
    );
    // Left-over first: such a marker refuses an account that may come in, while the database
    // still refuses a barred account whose marker is missing.
    await this.sync([...leftOver, ...missing].slice(0, REPAIR_LIMIT));
  }

  /** One account that cannot be repaired does not keep the others waiting. */
  private async sync(userIds: string[]): Promise<void> {
    let failed = 0;
    let kind = '';
    for (const userId of userIds) {
      try {
        await this.gate.sync(userId);
      } catch (error) {
        failed += 1;
        kind = kindOf(error);
      }
    }
    if (failed > 0) {
      this.logger.warn(`${failed} ban markers could not be repaired (${kind})`);
    }
  }

  /** `SCAN`, never `KEYS`: Redis keeps answering others while this walks the keys. */
  private async markedUserIds(): Promise<Set<string>> {
    const client = this.redis.getClient();
    const ids = new Set<string>();
    let cursor = '0';
    do {
      const [next, keys] = await client.scan(
        cursor,
        'MATCH',
        `${BAN_KEY_PREFIX}*`,
        'COUNT',
        SCAN_COUNT
      );
      for (const key of keys) ids.add(key.slice(BAN_KEY_PREFIX.length));
      cursor = next;
    } while (cursor !== '0');
    return ids;
  }
}

function kindOf(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown';
}
