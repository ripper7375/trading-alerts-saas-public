import { Module } from '@nestjs/common';

import { MarketingDbService } from './marketing-db.service';
import { MetaSubscribeCapiService } from './meta-subscribe-capi.service';

/**
 * `<MARKETING_DB>` and the Meta Conversions API (order TA-T5). Imported by name
 * where it is used (OutboxModule, AccountDeletionModule) rather than @Global(),
 * so a missing import fails at start-up. Nest builds one instance for both.
 *
 * @module marketing/marketing.module
 */
@Module({
  providers: [MarketingDbService, MetaSubscribeCapiService],
  exports: [MarketingDbService, MetaSubscribeCapiService],
})
export class MarketingModule {}
