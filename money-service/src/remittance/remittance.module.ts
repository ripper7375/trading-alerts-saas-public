/**
 * Remittance Agent module (Milestone 3): onboarding, credit review and rail accounts, the wallet
 * ledger, top-ups, withdrawals and the treasury import. Orders and the queue are a later
 * milestone. `PrismaModule` and `RedisModule` are @Global (StepUpGuard needs RedisService).
 */

import { Module } from '@nestjs/common';

import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';
import { IdempotencyStore } from '../common/idempotency/idempotency.store';

import { RemittanceAdminController } from './remittance-admin.controller';
import { RemittanceAgentController } from './remittance-agent.controller';
import { RemittanceAgentGuard } from './remittance-agent.guard';
import { RemittanceAgentService } from './remittance-agent.service';
import { RemittanceConfigAdminService } from './remittance-config-admin.service';
import { RemittanceConfigService } from './remittance-config.service';
import { RemittanceTopupService } from './remittance-topup.service';
import { RemittanceTreasuryService } from './remittance-treasury.service';
import { RemittanceWithdrawalService } from './remittance-withdrawal.service';

@Module({
  controllers: [RemittanceAdminController, RemittanceAgentController],
  providers: [
    RemittanceAgentGuard,
    RemittanceAgentService,
    RemittanceConfigAdminService,
    RemittanceConfigService,
    RemittanceTopupService,
    RemittanceTreasuryService,
    RemittanceWithdrawalService,
    IdempotencyStore,
    IdempotencyInterceptor,
  ],
})
export class RemittanceModule {}
