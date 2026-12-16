/**
 * Reseller module (Milestones 3 and 4): the Step-Up admin endpoints (incl. the View Bonus decision). The two contract crons live in
 * `CronsModule` (`ResellerCronService`), like every other scheduled job of this service.
 * `PrismaModule` and `RedisModule` are @Global (StepUpGuard needs RedisService).
 */

import { Module } from '@nestjs/common';

import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';
import { IdempotencyStore } from '../common/idempotency/idempotency.store';
import { OutboxService } from '../outbox/outbox.service';

import { ResellerAdminController } from './reseller-admin.controller';
import { ResellerAdminService } from './reseller-admin.service';
import { ResellerBonusService } from './reseller-bonus.service';
import { ResellerCompService } from './reseller-comp.service';

@Module({
  controllers: [ResellerAdminController],
  providers: [
    ResellerAdminService,
    ResellerBonusService,
    ResellerCompService,
    OutboxService,
    IdempotencyStore,
    IdempotencyInterceptor,
  ],
})
export class ResellerModule {}
