/**
 * The real module resolves every provider and guard: a missing one would only show when the
 * service boots. The database and Redis are stand-ins.
 */

import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

import { RemittanceAdminController } from './remittance-admin.controller';
import { RemittanceAgentController } from './remittance-agent.controller';
import { RemittanceModule } from './remittance.module';

/** What the @Global PrismaModule and RedisModule provide in the app. */
@Global()
@Module({
  providers: [
    { provide: PrismaService, useValue: {} },
    { provide: RedisService, useValue: { getClient: () => ({}) } },
  ],
  exports: [PrismaService, RedisService],
})
class Stores {}

describe('RemittanceModule', () => {
  it('compiles with its controllers', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [Stores, RemittanceModule],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });

    await app.init();

    expect(moduleRef.get(RemittanceAdminController)).toBeDefined();
    expect(moduleRef.get(RemittanceAgentController)).toBeDefined();
    await app.close();
  });
});
