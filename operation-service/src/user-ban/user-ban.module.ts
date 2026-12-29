/** The ban service and its internal endpoints (design v1.2 §7.3: ban writes live here only). */

import { Module } from '@nestjs/common';

import { CronLockService } from '../alert-engine/cron-lock.service';

import { BanBillingScheduler } from './ban-billing.scheduler';
import { BanBillingService } from './ban-billing.service';
import { BanBillingStripe } from './ban-billing.stripe';
import { BanBillingWorker } from './ban-billing.worker';
import { ResellerProfileStore } from './reseller-profile.store';
import { UserBanConfigService } from './user-ban-config.service';
import { UserBanGateModule } from './user-ban-gate.module';
import { UserBanController } from './user-ban.controller';
import { UserBanService } from './user-ban.service';

@Module({
  imports: [UserBanGateModule],
  controllers: [UserBanController],
  providers: [
    UserBanService,
    UserBanConfigService,
    ResellerProfileStore,
    BanBillingService,
    BanBillingStripe,
    BanBillingWorker,
    // Enabled only by main-worker.ts. Its own instance of the Unit 2.9 lock.
    BanBillingScheduler,
    CronLockService,
  ],
  exports: [UserBanService, BanBillingScheduler],
})
export class UserBanModule {}
