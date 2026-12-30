/**
 * Order T2a: the real module compiles with its services, and the app imports it. Without that,
 * main-worker.ts could not ask for the scheduler.
 */

import { readFileSync } from 'fs';
import { join } from 'path';

import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { PrismaService } from '../prisma/prisma.service';
import { RedisModule } from '../redis/redis.module';
import { RedisService } from '../redis/redis.service';

import { UserBanService } from '../user-ban/user-ban.service';

import { SampleActionExecutor } from './sample-action.executor';
import { TrialAbuseModule } from './trial-abuse.module';
import { TrialAbuseScheduler } from './trial-abuse.scheduler';

@Global()
@Module({
  providers: [{ provide: PrismaService, useValue: {} }],
  exports: [PrismaService],
})
class PrismaStubModule {}

describe('free sample review wiring', () => {
  it('builds the scheduler with its worker', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaStubModule, RedisModule, TrialAbuseModule],
    })
      .overrideProvider(RedisService)
      .useValue({ getClient: () => ({}) })
      .compile();

    expect(moduleRef.get(TrialAbuseScheduler)).toBeInstanceOf(
      TrialAbuseScheduler
    );
    const executor = moduleRef.get(SampleActionExecutor) as unknown as Record<
      string,
      unknown
    >;
    expect(executor['bans']).toBeInstanceOf(UserBanService);
    await moduleRef.close();
  });

  it('is part of the application', () => {
    const app = readFileSync(join(__dirname, '..', 'app.module.ts'), 'utf8');

    expect(app).toMatch(/imports:\s*\[[\s\S]*TrialAbuseModule/);
  });
});
