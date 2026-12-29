/**
 * Runs BanBillingWorker every five minutes (order UB-3e). Gated like the account-deletion
 * scheduler: every process builds it, only main-worker.ts enables it, and a Redis lock keeps one
 * run per interval. The worker changes each case under its own lock, so an overlap is harmless.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import { CronLockService } from '../alert-engine/cron-lock.service';

import { BanBillingWorker } from './ban-billing.worker';

export const BILLING_WORKER_INTERVAL_MS = 5 * 60_000;

@Injectable()
export class BanBillingScheduler {
  private readonly logger = new Logger(BanBillingScheduler.name);
  private active = false;
  private isRunning = false;

  constructor(
    private readonly worker: BanBillingWorker,
    private readonly cronLock: CronLockService
  ) {}

  /** Called once by main-worker.ts after bootstrap. */
  enable(): void {
    this.active = true;
    this.logger.log('user-ban billing worker enabled (every 300 seconds)');
  }

  @Interval(BILLING_WORKER_INTERVAL_MS)
  async tick(): Promise<void> {
    if (!this.active || this.isRunning) return;
    const won = await this.cronLock.acquire(
      'user-ban-billing',
      BILLING_WORKER_INTERVAL_MS - 10_000
    );
    if (!won) return;

    this.isRunning = true;
    try {
      await this.worker.run();
    } catch (error) {
      this.logger.error('User-ban billing run failed', {
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      this.isRunning = false;
    }
  }
}
