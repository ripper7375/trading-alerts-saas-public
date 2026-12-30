/**
 * The free sample review (order T2a). It has no endpoint: its findings are fraud alerts.
 */

import { Module } from '@nestjs/common';

import { CronLockService } from '../alert-engine/cron-lock.service';
import { ResellerProfileStore } from '../user-ban/reseller-profile.store';
import { UserBanConfigService } from '../user-ban/user-ban-config.service';

import { TrialAbuseScheduler } from './trial-abuse.scheduler';
import { TrialAbuseWorker } from './trial-abuse.worker';

@Module({
  providers: [
    TrialAbuseWorker,
    // Enabled only by main-worker.ts.
    TrialAbuseScheduler,
    UserBanConfigService,
    ResellerProfileStore,
    CronLockService,
  ],
  exports: [TrialAbuseScheduler],
})
export class TrialAbuseModule {}
