/**
 * The free sample review (orders T2a and T2c). It has no endpoint: its findings are fraud alerts.
 * An automatic ban goes through `UserBanService`, the only implementation of a ban.
 */

import { Module } from '@nestjs/common';

import { CronLockService } from '../alert-engine/cron-lock.service';
import { ResellerProfileStore } from '../user-ban/reseller-profile.store';
import { UserBanConfigService } from '../user-ban/user-ban-config.service';
import { UserBanModule } from '../user-ban/user-ban.module';

import { SampleActionExecutor } from './sample-action.executor';
import { SampleActionStore } from './sample-action.store';
import { TrialAbuseScheduler } from './trial-abuse.scheduler';
import { TrialAbuseWorker } from './trial-abuse.worker';

@Module({
  imports: [UserBanModule],
  providers: [
    TrialAbuseWorker,
    SampleActionExecutor,
    SampleActionStore,
    // Enabled only by main-worker.ts.
    TrialAbuseScheduler,
    UserBanConfigService,
    ResellerProfileStore,
    CronLockService,
  ],
  exports: [TrialAbuseScheduler],
})
export class TrialAbuseModule {}
