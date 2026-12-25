import { Module } from '@nestjs/common';

import { MarketingModule } from '../marketing/marketing.module';
import { UserBanGateModule } from '../user-ban/user-ban-gate.module';
import { OutboxConsumerController } from './outbox-consumer.controller';
import { OutboxConsumerService } from './outbox-consumer.service';

@Module({
  imports: [MarketingModule, UserBanGateModule],
  controllers: [OutboxConsumerController],
  providers: [OutboxConsumerService],
})
export class OutboxModule {}
