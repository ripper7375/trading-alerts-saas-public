/**
 * Runs BanNoticeWorker every five minutes (order UB-4, section 5.4). Gated like the billing
 * scheduler: every process builds it, only main-worker.ts enables it, and a Redis lock keeps one
 * run per interval. The worker checks each case again under its own lock.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import { CronLockService } from '../alert-engine/cron-lock.service';

import { BanNoticeWorker } from './ban-notice.worker';

export const NOTICE_WORKER_INTERVAL_MS = 5 * 60_000;

@Injectable()
export class BanNoticeScheduler {
  private readonly logger = new Logger(BanNoticeScheduler.name);
  private active = false;
  private isRunning = false;

  constructor(
    private readonly worker: BanNoticeWorker,
    private readonly cronLock: CronLockService
  ) {}

  /** Called once by main-worker.ts after bootstrap. */
  enable(): void {
    this.active = true;
    this.logger.log('user-ban notice worker enabled (every 300 seconds)');
  }

  @Interval(NOTICE_WORKER_INTERVAL_MS)
  async tick(): Promise<void> {
    if (!this.active || this.isRunning) return;
    const won = await this.cronLock.acquire(
      'user-ban-notice',
      NOTICE_WORKER_INTERVAL_MS - 10_000
    );
    if (!won) return;

    this.isRunning = true;
    try {
      await this.worker.run();
    } catch (error) {
      this.logger.error('User-ban notice run failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      this.isRunning = false;
    }
  }
}
