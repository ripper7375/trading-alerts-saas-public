/**
 * The ban service, the appeals and their endpoints (design v1.2 §7.3: ban writes live here only).
 */

import { Module } from '@nestjs/common';

import { CronLockService } from '../alert-engine/cron-lock.service';

import { AppealTicketGuard } from './appeal-ticket.guard';
import { AppealController } from './appeal.controller';
import { AppealService } from './appeal.service';
import { BanBillingScheduler } from './ban-billing.scheduler';
import { BanMarkerRepairScheduler } from './ban-marker-repair.scheduler';
import { BanBillingService } from './ban-billing.service';
import { BanBillingStripe } from './ban-billing.stripe';
import { BanBillingWorker } from './ban-billing.worker';
import { BanNoticeScheduler } from './ban-notice.scheduler';
import { BanNoticeWorker } from './ban-notice.worker';
import { DetectionConsumer } from './detection/detection.consumer';
import { DetectionEngine } from './detection/detection.engine';
import { DetectionRetentionScheduler } from './detection/detection-retention.scheduler';
import { ResellerProfileStore } from './reseller-profile.store';
import { SignalReviewService } from './signal-review.service';
import { UserBanConfigService } from './user-ban-config.service';
import { UserBanGateModule } from './user-ban-gate.module';
import { UserBanController } from './user-ban.controller';
import { UserBanService } from './user-ban.service';

@Module({
  imports: [UserBanGateModule],
  controllers: [UserBanController, AppealController],
  providers: [
    UserBanService,
    SignalReviewService,
    AppealService,
    AppealTicketGuard,
    UserBanConfigService,
    ResellerProfileStore,
    BanBillingService,
    BanBillingStripe,
    BanBillingWorker,
    // Enabled only by main-worker.ts. Its own instance of the Unit 2.9 lock.
    BanBillingScheduler,
    BanNoticeWorker,
    BanNoticeScheduler,
    CronLockService,
    // UB-6a. Both started only by main-worker.ts.
    DetectionEngine,
    DetectionConsumer,
    DetectionRetentionScheduler,
    // UB-7a. Started only by main-worker.ts.
    BanMarkerRepairScheduler,
  ],
  exports: [
    UserBanService,
    BanBillingScheduler,
    BanNoticeScheduler,
    DetectionConsumer,
    DetectionRetentionScheduler,
    BanMarkerRepairScheduler,
  ],
})
export class UserBanModule {}
