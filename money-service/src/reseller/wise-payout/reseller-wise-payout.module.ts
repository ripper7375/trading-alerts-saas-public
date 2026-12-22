/**
 * View Bonus v2 M4: the reseller's Wise recipient and the admin's monthly payout batches. The Wise
 * core (API client, quotes, requirements) comes from `WiseModule`; the webhook reducer lives there
 * too, and the monthly cron in `CronsModule` (`ResellerCronService`).
 */

import { Module } from '@nestjs/common';

import { DisbursementSettingsService } from '../../disbursement/disbursement-settings.service';
import { OutboxService } from '../../outbox/outbox.service';
import { WiseModule } from '../../wise/wise.module';

import { ResellerPayoutBatchesController } from './reseller-payout-batches.controller';
import { ResellerPayoutPlannerService } from './reseller-payout-planner.service';
import { ResellerWiseBatchService } from './reseller-wise-batch.service';
import { ResellerWisePayoutEnabledGuard } from './reseller-wise-payout.guard';
import { ResellerWiseRecipientController } from './reseller-wise-recipient.controller';
import { ResellerWiseRecipientService } from './reseller-wise-recipient.service';
import { ResellerWiseTransferService } from './reseller-wise-transfer.service';

@Module({
  imports: [WiseModule],
  controllers: [
    ResellerWiseRecipientController,
    ResellerPayoutBatchesController,
  ],
  providers: [
    DisbursementSettingsService,
    OutboxService,
    ResellerPayoutPlannerService,
    ResellerWiseBatchService,
    ResellerWisePayoutEnabledGuard,
    ResellerWiseRecipientService,
    ResellerWiseTransferService,
  ],
})
export class ResellerWisePayoutModule {}
