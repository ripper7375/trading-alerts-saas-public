/**
 * UB-2b wiring. The alert engine and the outbox consumer take the user-ban services as optional
 * constructor arguments, so a module that forgot to import them would skip nobody, silently.
 * This compiles the real modules and checks that the services are there.
 */

import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { AlertEngineModule } from '../alert-engine/alert-engine.module';
import { AlertCheckerService } from '../alert-engine/alert-checker.service';
import { AlertWorkerService } from '../alert-engine/alert-worker.service';
import { DispatcherService } from '../alert-engine/dispatcher.service';
import { OutboxConsumerService } from '../outbox/outbox-consumer.service';
import { OutboxModule } from '../outbox/outbox.module';
import { PrismaService } from '../prisma/prisma.service';
import { RedisModule } from '../redis/redis.module';
import { RedisService } from '../redis/redis.service';

import { AppealController } from './appeal.controller';
import { AppealService } from './appeal.service';
import { BanGateService } from './ban-gate.service';
import { BanMarkerRepairScheduler } from './ban-marker-repair.scheduler';
import { BanNoticeScheduler } from './ban-notice.scheduler';
import { BarredAccountsService } from './barred-accounts.service';
import { DetectionConsumer } from './detection/detection.consumer';
import { DetectionRetentionScheduler } from './detection/detection-retention.scheduler';
import { UserBanController } from './user-ban.controller';
import { UserBanModule } from './user-ban.module';
import { UserBanService } from './user-ban.service';

@Global()
@Module({
  providers: [{ provide: PrismaService, useValue: {} }],
  exports: [PrismaService],
})
class PrismaStubModule {}

async function compile(module: unknown) {
  return Test.createTestingModule({
    imports: [PrismaStubModule, RedisModule, module as never],
  })
    .overrideProvider(RedisService)
    .useValue({ getClient: () => ({}) })
    .compile();
}

const injected = (service: object, field: string): unknown =>
  (service as unknown as Record<string, unknown>)[field];

describe('user-ban wiring', () => {
  it('gives the dispatcher, the checker and the worker the barred list', async () => {
    const moduleRef = await compile(AlertEngineModule);

    for (const type of [
      DispatcherService,
      AlertCheckerService,
      AlertWorkerService,
    ]) {
      expect(injected(moduleRef.get(type), 'barred')).toBeInstanceOf(
        BarredAccountsService
      );
    }
    await moduleRef.close();
  });

  it('gives the outbox consumer the gate and the barred list', async () => {
    const moduleRef = await compile(OutboxModule);
    const consumer = moduleRef.get(OutboxConsumerService);

    expect(injected(consumer, 'banGate')).toBeInstanceOf(BanGateService);
    expect(injected(consumer, 'barred')).toBeInstanceOf(BarredAccountsService);
    await moduleRef.close();
  });

  it('registers the services and both controllers', async () => {
    const moduleRef = await compile(UserBanModule);

    expect(moduleRef.get(UserBanService)).toBeInstanceOf(UserBanService);
    expect(moduleRef.get(BanMarkerRepairScheduler)).toBeInstanceOf(
      BanMarkerRepairScheduler
    );
    expect(moduleRef.get(UserBanController)).toBeInstanceOf(UserBanController);
    expect(moduleRef.get(AppealService)).toBeInstanceOf(AppealService);
    expect(moduleRef.get(DetectionConsumer)).toBeInstanceOf(DetectionConsumer);
    expect(moduleRef.get(DetectionRetentionScheduler)).toBeInstanceOf(
      DetectionRetentionScheduler
    );
    expect(moduleRef.get(AppealController)).toBeInstanceOf(AppealController);
    expect(moduleRef.get(BanNoticeScheduler)).toBeInstanceOf(
      BanNoticeScheduler
    );
    await moduleRef.close();
  });
});
