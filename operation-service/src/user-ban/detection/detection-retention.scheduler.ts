/**
 * The daily clean-up of stored signals (design v1.2 §17.2, order UB-6a): rows past `retainUntil`
 * are deleted, a raw address older than its period is removed from the rows that stay, and unread
 * entries of the stream older than that period, which hold raw identifiers, are removed too. Device
 * and sign-up rows past their age are deleted by `identity-retention.ts` (order UB-7a).
 *
 * Gated like the other worker jobs: every process builds it, only main-worker.ts enables it. It
 * looks every hour and a lock that lasts almost a day lets one run through, so restarts neither
 * repeat the run nor put it off.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { UB_SIGNAL_STREAM } from '@trading-alerts/types/user-ban';

import { CronLockService } from '../../alert-engine/cron-lock.service';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import {
  deleteOldDeviceLinks,
  deleteOldDeviceRecords,
  deleteOldSignupEvents,
} from '../identity-retention';
import { UserBanConfigService } from '../user-ban-config.service';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** `months` before `now`; a day that month does not have becomes its last day. */
function monthsBefore(now: Date, months: number): Date {
  const date = new Date(now);
  date.setUTCMonth(date.getUTCMonth() - months);
  if (date.getUTCDate() !== now.getUTCDate()) date.setUTCDate(0);
  return date;
}

@Injectable()
export class DetectionRetentionScheduler {
  private readonly logger = new Logger(DetectionRetentionScheduler.name);
  private active = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: UserBanConfigService,
    private readonly cronLock: CronLockService,
    private readonly redis: RedisService
  ) {}

  /** Called once by main-worker.ts after bootstrap. */
  enable(): void {
    this.active = true;
    this.logger.log('stored signal clean-up enabled (daily)');
  }

  @Interval(HOUR_MS)
  async tick(): Promise<void> {
    if (!this.active) return;
    if (
      !(await this.cronLock.acquire('ub-signal-retention', DAY_MS - 60_000))
    ) {
      return;
    }
    try {
      await this.run();
    } catch (error) {
      // The kind only: a database error's message can quote the values of a query.
      this.logger.error('Stored signal clean-up failed', {
        kind: error instanceof Error ? error.name : 'unknown',
      });
    }
  }

  async run(now = new Date()): Promise<void> {
    const rawIpDays = await this.config.rawIpDays();
    const rawBefore = new Date(now.getTime() - rawIpDays * DAY_MS);
    const { count } = await this.prisma.securitySignal.deleteMany({
      where: { retainUntil: { lt: now } },
    });
    await this.prisma.securitySignal.updateMany({
      where: { createdAt: { lt: rawBefore }, ip: { not: null } },
      data: { ip: null },
    });
    if (count > 0) this.logger.log(`${count} expired signals deleted`);
    await this.trimStream(rawBefore);
    // Last, so that a failure here holds up none of the steps above.
    await this.deleteOldRows(now);
  }

  private async deleteOldRows(now: Date): Promise<void> {
    const deviceBefore = monthsBefore(now, await this.config.deviceMonths());
    const eventBefore = monthsBefore(
      now,
      await this.config.signupEventMonths()
    );
    // Links before records: a record goes once no link is left on it.
    const links = await deleteOldDeviceLinks(this.prisma, deviceBefore);
    const records = await deleteOldDeviceRecords(this.prisma, deviceBefore);
    const events = await deleteOldSignupEvents(this.prisma, eventBefore);
    if (links + records + events > 0) {
      this.logger.log(
        `old rows deleted: ${links} device links, ${records} device records, ${events} sign-up events`
      );
    }
  }

  /**
   * Entry ids start with their time in milliseconds. An exact trim: an approximate one (`~`)
   * leaves a short stream untouched.
   */
  private async trimStream(before: Date): Promise<void> {
    try {
      await this.redis
        .getClient()
        .xtrim(UB_SIGNAL_STREAM, 'MINID', before.getTime());
    } catch (error) {
      this.logger.warn(
        `the signal stream is not trimmed: ${(error as Error).name}`
      );
    }
  }
}
