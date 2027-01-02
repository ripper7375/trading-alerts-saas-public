/**
 * The scheduled remittance jobs. Like CronsScheduler, they run only with `CRON_ENABLED=true`, and
 * one instance wins each firing (CronLockService). The lock lives shorter than the gap between two
 * firings, so it must state its own time: the default of ten minutes would skip nine expiry runs
 * out of ten.
 *
 * @module remittance/remittance.cron
 */

import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { logger } from '../common/logger.util';
import { CronLockService } from '../crons/cron-lock.service';

import { RemittanceMaintenanceService } from './remittance-maintenance.service';

export const EXPIRY_JOB = 'remittance-expire-orders';
export const RECONCILE_JOB = 'remittance-reconcile-ledgers';
/** Under the one-minute cadence. */
export const EXPIRY_LOCK_TTL_MS = 45_000;

@Injectable()
export class RemittanceCron {
  constructor(
    private readonly lock: CronLockService,
    private readonly maintenance: RemittanceMaintenanceService
  ) {}

  @Cron('* * * * *')
  async scheduledExpireOrders(): Promise<void> {
    if (!(await this.mayRun(EXPIRY_JOB, EXPIRY_LOCK_TTL_MS))) return;
    const result = await this.maintenance.expireDueOrders();
    if (result.expired > 0 || result.failed > 0) {
      logger.info('[CRON] Remittance order expiry', { ...result });
    }
  }

  @Cron('20 3 * * *')
  async scheduledReconcileLedgers(): Promise<void> {
    if (!(await this.mayRun(RECONCILE_JOB))) return;
    const result = await this.maintenance.reconcileLedgers();
    logger.info('[CRON] Remittance ledger reconciliation', {
      checked: result.checked,
      drifted: result.drifted.length,
      failed: result.failed,
    });
  }

  private async mayRun(job: string, ttlMs?: number): Promise<boolean> {
    if (process.env['CRON_ENABLED'] !== 'true') return false;
    return this.lock.acquire(job, ttlMs);
  }
}
