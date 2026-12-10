import { Module } from '@nestjs/common';

import { MarketingModule } from '../marketing/marketing.module';
import { OutboxConsumerController } from './outbox-consumer.controller';
import { OutboxConsumerService } from './outbox-consumer.service';

@Module({
  imports: [MarketingModule],
  controllers: [OutboxConsumerController],
  providers: [OutboxConsumerService],
})
export class OutboxModule {}
