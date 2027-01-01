/**
 * UB-6a against a REAL PostgreSQL: the rows fit the real columns and enums, one signal is stored
 * once even when it races itself, the clean-up deletes what is past its date, and the query the
 * admin console uses reads the verdict back from the JSON column.
 *
 * SKIPPED unless both are set (the convention of `user-ban.pg.spec.ts`; the database holds the
 * monolith's migrations or this service's schema):
 *   CYCLE_PG_URL         postgres URL on localhost / 127.0.0.1, as a superuser
 *   CYCLE_PG_ALLOW_WIPE  "yes" (it inserts rows tagged with a random run id and deletes signals)
 *
 * Run: npx jest src/user-ban/detection/detection.pg.spec.ts --runInBand
 */

import { randomBytes } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { newUbSignalId } from '@trading-alerts/types/user-ban-server';

import { FakeDetectionRedis } from '../../../test/detection-fakes';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RedisService } from '../../redis/redis.service';
import type { CronLockService } from '../../alert-engine/cron-lock.service';
import { UserBanConfigService } from '../user-ban-config.service';

import { DetectionEngine } from './detection.engine';
import { DetectionRetentionScheduler } from './detection-retention.scheduler';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}

const run = randomBytes(4).toString('hex');
const MODE = 'user_ban.mode';

(enabled ? describe : describe.skip)('Detection engine on PostgreSQL', () => {
  let prisma: PrismaClient;
  let engine: DetectionEngine;
  let db: PrismaService;
  let previousMode: { value: string } | null = null;
  const start = Date.now() - 600_000;

  const signal = (userId: string, route: string, at: number): string => {
    const ts = start + at * 1_000;
    return JSON.stringify({
      v: 1,
      id: newUbSignalId(ts),
      ts: new Date(ts).toISOString(),
      src: 'web-api',
      ruleId: 'UB-AUTHZ-001',
      userId,
      attributable: true,
      authKind: 'cookie',
      ctx: { method: 'GET', route, status: 403 },
      net: { ip: '203.0.113.9', ipSource: 'x-vercel-forwarded-for' },
    });
  };

  beforeAll(async () => {
    process.env['UB_KEYRING'] = JSON.stringify({
      active: 'k1',
      keys: { k1: Buffer.alloc(32, 3).toString('base64') },
    });
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: URL }),
    });
    await prisma.$connect();
    db = prisma as unknown as PrismaService;
    previousMode = await prisma.systemConfig.findUnique({
      where: { key: MODE },
      select: { value: true },
    });
    await prisma.systemConfig.upsert({
      where: { key: MODE },
      create: {
        key: MODE,
        value: 'shadow',
        valueType: 'string',
        category: 'user_ban',
        updatedBy: `pg-${run}`,
      },
      update: { value: 'shadow' },
    });
    const redis = new FakeDetectionRedis();
    engine = new DetectionEngine(db, {
      getClient: () => redis,
    } as unknown as RedisService);
  });

  afterAll(async () => {
    delete process.env['UB_KEYRING'];
    await prisma.securitySignal.deleteMany({
      where: { userId: { startsWith: `pg-${run}` } },
    });
    if (previousMode) {
      await prisma.systemConfig.update({
        where: { key: MODE },
        data: { value: previousMode.value },
      });
    } else {
      await prisma.systemConfig.delete({ where: { key: MODE } });
    }
    await prisma.$disconnect();
  });

  it('stores eight admin routes of one account and says would ban', async () => {
    const userId = `pg-${run}-probe`;
    for (let i = 0; i < 8; i += 1) {
      await expect(
        engine.process(signal(userId, `/api/admin/r${i}`, i))
      ).resolves.toBe('stored');
    }
    const rows = await prisma.securitySignal.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows).toHaveLength(8);
    expect(rows.map((r) => r.severity)).toContain('CRITICAL');
    expect(rows[0]!.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rows[0]!.caseId).toBeNull();
    await expect(prisma.userBanCase.count({ where: { userId } })).resolves.toBe(
      0
    );

    const flagged = await prisma.securitySignal.findMany({
      where: {
        userId,
        evidence: { path: ['verdict'], equals: 'would_ban' },
      },
    });
    expect(flagged).toHaveLength(1);
  });

  it('keeps an extract of matched input, which the console finds below the watch score', async () => {
    const userId = `pg-${run}-input`;
    const excerpt = `' UNION SELECT 1,"two",\\ -- ทอง 🚀`;
    const sent = (n: number): string => {
      const at = start + n * 1_000;
      return JSON.stringify({
        v: 1,
        id: newUbSignalId(at),
        ts: new Date(at).toISOString(),
        src: 'proxy',
        ruleId: 'UB-INJ-001',
        userId,
        attributable: true,
        authKind: 'cookie',
        ctx: { method: 'POST', route: '/api/alerts' },
        net: { ip: null, ipSource: null },
        evidence: {
          field: 'body.name',
          matchClass: 'sqli.union',
          excerpt,
          valueSha256: String(n).padStart(64, '0'),
        },
      });
    };
    // The filter the admin console lists matched input with.
    const matched = () =>
      prisma.securitySignal.findMany({
        where: {
          userId: { in: [userId, `pg-${run}-route`] },
          evidence: { path: ['matchClass'], string_contains: '.' },
        },
        orderBy: { createdAt: 'asc' },
      });

    await engine.process(sent(1));
    await engine.process(signal(`pg-${run}-route`, '/api/admin/users', 1));
    await expect(matched()).resolves.toMatchObject([
      {
        userId,
        severity: 'HIGH',
        status: null,
        src: 'proxy',
        evidence: { field: 'body.name', excerpt, verdict: 'none' },
      },
    ]);

    await engine.process(sent(2));
    await engine.process(sent(3));
    const rows = await matched();
    expect(rows.map((r) => r.severity)).toEqual(['HIGH', 'HIGH', 'CRITICAL']);
    expect(rows[2]!.evidence).toMatchObject({
      verdict: 'would_ban',
      distinctValues: 3,
    });
  });

  it('records tries only from the threshold, and once for each step in ten minutes', async () => {
    const userId = `pg-${run}-tries`;
    const tried = (at: number): string => {
      const ts = start + at * 1_000;
      return JSON.stringify({
        v: 1,
        id: newUbSignalId(ts),
        ts: new Date(ts).toISOString(),
        src: 'web-api',
        ruleId: 'UB-CODE-001',
        userId,
        attributable: true,
        authKind: 'cookie',
        ctx: { method: 'POST', route: '/api/reseller/redeem', status: 404 },
        net: { ip: null, ipSource: null },
      });
    };
    for (let i = 0; i < 24; i += 1) await engine.process(tried(i));
    await expect(
      prisma.securitySignal.count({ where: { userId } })
    ).resolves.toBe(0);

    for (let i = 24; i < 70; i += 1) await engine.process(tried(i));
    const rows = await prisma.securitySignal.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows.map((r) => r.severity)).toEqual(['MEDIUM', 'HIGH']);
    expect(rows.map((r) => r.points)).toEqual([15, 40]);

    // The filter the admin console lists repeated tries with.
    await expect(
      prisma.securitySignal.count({
        where: { userId, evidence: { path: ['attempts'], gt: 0 } },
      })
    ).resolves.toBe(2);
  });

  it('records refused objects only from the threshold, once for each kind', async () => {
    const userId = `pg-${run}-objects`;
    const refused = (n: number, at: number, kind: string): string => {
      const ts = start + at * 1_000;
      return JSON.stringify({
        v: 1,
        id: newUbSignalId(ts),
        ts: new Date(ts).toISOString(),
        src: 'web-api',
        ruleId: 'UB-AUTHZ-002',
        userId,
        attributable: true,
        authKind: 'cookie',
        ctx: { method: 'GET', route: '/api/alerts/[id]', status: 404 },
        net: { ip: null, ipSource: null },
        evidence: {
          field: kind,
          valueSha256: n.toString(16).padStart(64, '0'),
        },
      });
    };
    for (let i = 0; i < 14; i += 1) {
      await engine.process(refused(i, i, 'alert'));
    }
    await expect(
      prisma.securitySignal.count({ where: { userId } })
    ).resolves.toBe(0);

    for (let i = 14; i < 45; i += 1) {
      await engine.process(refused(i, i, 'alert'));
    }
    for (let i = 0; i < 20; i += 1) {
      await engine.process(refused(i, 45 + i, 'drawing'));
    }
    const rows = await prisma.securitySignal.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    expect(
      rows.map((r) => [
        (r.evidence as { field?: string }).field,
        r.severity,
        r.points,
      ])
    ).toEqual([
      ['alert', 'HIGH', 40],
      ['alert', 'CRITICAL', 100],
      ['drawing', 'HIGH', 40],
    ]);
  });

  it('stores one signal once, even when it races itself', async () => {
    const userId = `pg-${run}-race`;
    const raw = signal(userId, '/api/admin/users', 1);
    const results = await Promise.all([
      engine.process(raw),
      engine.process(raw),
    ]);
    expect(results.sort()).toEqual(['duplicate', 'stored']);
    await expect(
      prisma.securitySignal.count({ where: { userId } })
    ).resolves.toBe(1);
  });

  it('deletes rows past their date and keeps the others', async () => {
    const userId = `pg-${run}-old`;
    await engine.process(signal(userId, '/api/admin/users', 1));
    await engine.process(signal(userId, '/api/admin/resources', 2));
    const [first] = await prisma.securitySignal.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    await prisma.securitySignal.update({
      where: { id: first!.id },
      data: { retainUntil: new Date(Date.now() - 1_000) },
    });

    const scheduler = new DetectionRetentionScheduler(
      db,
      new UserBanConfigService(db),
      {} as CronLockService,
      {
        getClient: () => ({ xtrim: async () => 0 }),
      } as unknown as RedisService
    );
    await scheduler.run();

    const left = await prisma.securitySignal.findMany({ where: { userId } });
    expect(left.map((r) => r.route)).toEqual(['/api/admin/resources']);
    expect(left[0]!.ip).toBe('203.0.113.9');

    await scheduler.run(new Date(Date.now() + 89 * 86_400_000));
    await expect(
      prisma.securitySignal.count({ where: { userId } })
    ).resolves.toBe(1);
  });
});
