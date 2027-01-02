/**
 * Crons Module (Session 4A-2, File 4/6)
 *
 * Wires the cron scheduler together with every service it (directly or
 * transitively) depends on from Files 2/6 and 3/6. `PrismaService` isn't
 * listed here — `PrismaModule` is `@Global()` (see prisma.module.ts), so
 * it's already available app-wide. `ScheduleModule.forRoot()` itself is
 * registered once in `AppModule`, not here, per Nest's own convention for
 * a whole-app-scoped scheduling registry.
 */

import { Module } from '@nestjs/common';

import { AffiliateConfigService } from '../affiliate/affiliate-config.service';
import { CodeGeneratorService } from '../affiliate/code-generator.service';
import { BatchManagerService } from '../disbursement/batch-manager.service';
import { CommissionAggregatorService } from '../disbursement/commission-aggregator.service';
import { DisbursementProcessorService } from '../disbursement/disbursement-processor.service';
import { DisbursementSettingsService } from '../disbursement/disbursement-settings.service';
import { PaymentOrchestratorService } from '../disbursement/payment-orchestrator.service';
import { RetryHandlerService } from '../disbursement/retry-handler.service';
import { TransactionLoggerService } from '../disbursement/transaction-logger.service';
import { TransactionService } from '../disbursement/transaction.service';
import { OutboxPublisherCron } from '../outbox/outbox-publisher.cron';
import { OutboxService } from '../outbox/outbox.service';
import { RemittanceConfigService } from '../remittance/remittance-config.service';

import { ResellerCompService } from '../reseller/reseller-comp.service';
import { ResellerCronService } from '../reseller/reseller-cron.service';
import { ProcessedWebhookEventService } from '../webhooks/processed-webhook-event.service';
import { WiseBatchGroupService } from '../wise/services/wise-batch-group.service';
import { WiseStateMapper } from '../wise/services/wise-state.mapper';
import { WiseTransferStateReducer } from '../wise/services/wise-transfer-state.reducer';
import { WiseApiClient } from '../wise/wise-api.client';
import { WiseConfig } from '../wise/wise.config';
import { WiseModule } from '../wise/wise.module';

import { AffiliateCronService } from './affiliate.service';
import { CronLockService } from './cron-lock.service';
import { CronSecretGuard } from './cron-secret.guard';
import { CronTriggerController } from './cron-trigger.controller';
import { CronsScheduler } from './crons.scheduler';
import { PaymentReminderService } from './payment-reminder.service';
import { SubscriptionCronService } from './subscription.service';
import { WiseReconciliationService } from './wise-reconciliation.service';

@Module({
  // Session 4A-W7: WiseModule already exports a fully DI-constructed
  // WisePaymentProvider (its 8 collaborators resolved by Nest, not
  // hand-wired) -- imported here rather than duplicating that whole
  // subtree the way WiseConfig/WiseApiClient/etc. are duplicated below,
  // since NestJS de-dupes a shared module import across the app (WiseModule
  // is already imported once in AppModule; this doesn't re-register its
  // BullMQ queue).
  imports: [WiseModule],
  controllers: [CronTriggerController],
  providers: [
    // File 2/6
    AffiliateConfigService,
    CodeGeneratorService,
    SubscriptionCronService,
    // WP-B4 -- trial and renewal reminders
    PaymentReminderService,
    // Remittance M2b -- the price and length a remittance reminder prints
    RemittanceConfigService,
    AffiliateCronService,
    // Session 4A-8, Step 2 (F14) -- SubscriptionCronService's downgrade
    // path now writes an OutboxEvent atomically with the tier change.
    OutboxService,
    // Session 4A-8, Step 3 (F14) -- gated OFF by default, see the file's
    // own header for why (Slice 5 / 4A-11-12 owns the real consumer).
    OutboxPublisherCron,
    // File 3/6
    TransactionLoggerService,
    TransactionService,
    RetryHandlerService,
    BatchManagerService,
    CommissionAggregatorService,
    PaymentOrchestratorService,
    DisbursementProcessorService,
    // DECISION-LOG F83 -- payout settings reader (E1-E4)
    DisbursementSettingsService,
    // Remediation Tier 2 6.9: one winner per cron firing across instances
    CronLockService,
    // Sibling fix: the scheduler purges ProcessedWebhookEvent rows after 90 days
    ProcessedWebhookEventService,
    // Reseller program (Milestone 3): contract + stale-code crons (design 5.3.D, B-10, B-11)
    ResellerCompService,
    ResellerCronService,
    // File 4/6
    CronsScheduler,
    // File 5/6
    CronSecretGuard,
    // Session 4A-W6, File 7/8 -- same house convention as the rest of this
    // module (own provider instances, not a cross-module import of
    // WiseModule, matching how TransactionService et al. are duplicated
    // here rather than imported).
    WiseConfig,
    WiseApiClient,
    WiseStateMapper,
    WiseTransferStateReducer,
    WiseBatchGroupService,
    WiseReconciliationService,
  ],
})
export class CronsModule {}
