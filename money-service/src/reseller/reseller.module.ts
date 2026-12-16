/**
 * Reseller module (Milestones 3, 4 and 5): the Step-Up admin endpoints (incl. the View Bonus decision)
 * and the reseller's card-only Stripe Checkout endpoint (Milestone 5; `StripeService` is declared
 * here the way every module of this service declares what it needs). The two contract crons live in
 * `CronsModule` (`ResellerCronService`), like every other scheduled job of this service.
 * `PrismaModule` and `RedisModule` are @Global (StepUpGuard needs RedisService).
 */

import { Module } from '@nestjs/common';

import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';
import { IdempotencyStore } from '../common/idempotency/idempotency.store';
import { OutboxService } from '../outbox/outbox.service';
import { StripeService } from '../stripe/stripe.service';

import { ResellerAdminController } from './reseller-admin.controller';
import { ResellerAdminService } from './reseller-admin.service';
import { ResellerBonusService } from './reseller-bonus.service';
import { ResellerCheckoutController } from './reseller-checkout.controller';
import { ResellerCheckoutService } from './reseller-checkout.service';
import { ResellerCompService } from './reseller-comp.service';

@Module({
  controllers: [ResellerAdminController, ResellerCheckoutController],
  providers: [
    ResellerAdminService,
    ResellerBonusService,
    ResellerCompService,
    ResellerCheckoutService,
    StripeService,
    OutboxService,
    IdempotencyStore,
    IdempotencyInterceptor,
  ],
})
export class ResellerModule {}
