/**
 * Remittance Agent module: onboarding, credit review and rail accounts, the wallet ledger, top-ups,
 * withdrawals and the treasury import (Milestone 3); the assignment queue, customer orders, the
 * agent desk and the expiry and reconciliation jobs (Milestone 4a); payment proofs on the signed
 * ticket of the web app (Milestone 4b); deciding a proof, with direct activation, and the admin
 * order lists (Milestone 4c). `PrismaModule` and `RedisModule` are @Global (StepUpGuard needs
 * RedisService).
 */

import { Module } from '@nestjs/common';

import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';
import { IdempotencyStore } from '../common/idempotency/idempotency.store';
import { CronLockService } from '../crons/cron-lock.service';
import { OutboxService } from '../outbox/outbox.service';

import { RemittanceAdminController } from './remittance-admin.controller';
import { RemittanceAdminOrdersService } from './remittance-admin-orders.service';
import { RemittanceAgentController } from './remittance-agent.controller';
import { RemittanceAgentDeskService } from './remittance-agent-desk.service';
import {
  RemittanceAgentGuard,
  RemittanceMfaGuard,
} from './remittance-agent.guard';
import { RemittanceAgentService } from './remittance-agent.service';
import { RemittanceConfigAdminService } from './remittance-config-admin.service';
import { RemittanceConfigService } from './remittance-config.service';
import { RemittanceCron } from './remittance.cron';
import { RemittanceFxService } from './remittance-fx.service';
import { RemittanceMaintenanceService } from './remittance-maintenance.service';
import { RemittanceOrderController } from './remittance-order.controller';
import { RemittanceOrderService } from './remittance-order.service';
import { RemittanceProofTicketGuard } from './remittance-proof-ticket.guard';
import { RemittanceProofService } from './remittance-proof.service';
import { RemittanceReviewService } from './remittance-review.service';
import { RemittanceTopupService } from './remittance-topup.service';
import { RemittanceTreasuryService } from './remittance-treasury.service';
import { RemittanceWithdrawalService } from './remittance-withdrawal.service';

@Module({
  controllers: [
    RemittanceAdminController,
    RemittanceAgentController,
    RemittanceOrderController,
  ],
  providers: [
    RemittanceAgentGuard,
    RemittanceMfaGuard,
    RemittanceAdminOrdersService,
    RemittanceReviewService,
    RemittanceAgentDeskService,
    RemittanceAgentService,
    RemittanceConfigAdminService,
    RemittanceConfigService,
    RemittanceFxService,
    RemittanceOrderService,
    RemittanceProofTicketGuard,
    RemittanceProofService,
    OutboxService,
    RemittanceTopupService,
    RemittanceTreasuryService,
    RemittanceWithdrawalService,
    // The expiry and reconciliation jobs; CronLockService keeps no state of its own.
    CronLockService,
    RemittanceMaintenanceService,
    RemittanceCron,
    IdempotencyStore,
    IdempotencyInterceptor,
  ],
})
export class RemittanceModule {}
