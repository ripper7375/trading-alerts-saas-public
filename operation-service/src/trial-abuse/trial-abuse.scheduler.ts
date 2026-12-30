/**
 * Runs TrialAbuseWorker every hour (order T2a). Gated like the user-ban notice scheduler: every
 * process builds it, only main-worker.ts enables it, and a Redis lock keeps one run per interval.
 */

import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import { CronLockService } from '../alert-engine/cron-lock.service';

import { TrialAbuseWorker } from './trial-abuse.worker';

export const SAMPLE_REVIEW_INTERVAL_MS = 60 * 60_000;

@Injectable()
export class TrialAbuseScheduler {
  private readonly logger = new Logger(TrialAbuseScheduler.name);
  private active = false;
  private isRunning = false;

  constructor(
    private readonly worker: TrialAbuseWorker,
    private readonly cronLock: CronLockService
  ) {}

  /** Called once by main-worker.ts after bootstrap. */
  enable(): void {
    this.active = true;
    this.logger.log('free sample review enabled (every hour)');
  }

  @Interval(SAMPLE_REVIEW_INTERVAL_MS)
  async tick(): Promise<void> {
    if (!this.active || this.isRunning) return;
    const won = await this.cronLock.acquire(
      'sample-review',
      SAMPLE_REVIEW_INTERVAL_MS - 10_000
    );
    if (!won) return;

    this.isRunning = true;
    try {
      await this.worker.run();
    } catch (error) {
      // The kind only: a database error's message can quote the values of a query.
      this.logger.error('Free sample review failed', {
        kind: error instanceof Error ? error.name : 'unknown',
      });
    } finally {
      this.isRunning = false;
    }
  }
}
