/**
 * Reseller module (Milestone 3): the Step-Up admin endpoints. The two contract crons live in
 * `CronsModule` (`ResellerCronService`), like every other scheduled job of this service.
 * `PrismaModule` and `RedisModule` are @Global (StepUpGuard needs RedisService).
 */

import { Module } from '@nestjs/common';

import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';
import { IdempotencyStore } from '../common/idempotency/idempotency.store';
import { OutboxService } from '../outbox/outbox.service';

import { ResellerAdminController } from './reseller-admin.controller';
import { ResellerAdminService } from './reseller-admin.service';
import { ResellerCompService } from './reseller-comp.service';

@Module({
  controllers: [ResellerAdminController],
  providers: [
    ResellerAdminService,
    ResellerCompService,
    OutboxService,
    IdempotencyStore,
    IdempotencyInterceptor,
  ],
})
export class ResellerModule {}
