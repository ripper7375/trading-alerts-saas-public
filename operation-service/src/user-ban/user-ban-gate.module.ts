/**
 * The two user-ban providers other modules need: the gate writer (outbox consumer) and the list of
 * barred accounts (alert engine, reminders). No controller, so the alert worker loads it too.
 * PrismaModule and RedisModule are @Global().
 */

import { Module } from '@nestjs/common';

import { BanGateService } from './ban-gate.service';
import { BarredAccountsService } from './barred-accounts.service';

@Module({
  providers: [BanGateService, BarredAccountsService],
  exports: [BanGateService, BarredAccountsService],
})
export class UserBanGateModule {}
