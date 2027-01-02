/**
 * Remittance Agent, Milestones 4a and 4b, against a REAL PostgreSQL: the real order, queue,
 * proof, release and maintenance services, connected as the least-privilege `money_svc` role, with every table, CHECK,
 * index and trigger of the migrations. The first concurrency spec of this service.
 *
 * What it proves that the unit specs cannot:
 *  - 20 orders at once across 3 agents share the volume equally, with no deadlock and no retry;
 *  - orders run beside M3's ledger postings, withdrawals and admin changes without a deadlock (the
 *    FK share lock of M1a);
 *  - an expired order gives back exactly the APPLIED (clamped) queue change;
 *  - one held order per customer, distinct IDR amounts, a restart on a collision, and a real
 *    deadlock classified and retried;
 *  - a proof moves only a waiting (or just expired) order, a reference claimed by two orders is
 *    stored as one original and one suspect, and the expiry job and a proof never both win;
 *  - (M4c) two confirms at once settle once; a confirm beside a reseller-code redemption keeps
 *    both periods; a dead card id is cleared; a HIGH-risk proof blocks the agent; an admin's
 *    rejection gives the float and the queue charge back exactly.
 *
 * SKIPPED unless both are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows tagged with a random run id and sets the
 *                        remittance_* settings
 *   CYCLE_PG_MONEY_URL   (optional) the money_svc URL; defaults to the same host with that user
 *
 * To run it on a throwaway database: start a scratch PostgreSQL 18, `CREATE ROLE money_svc LOGIN
 * PASSWORD 'm3test'`, create an empty database, apply the whole history with
 * `prisma migrate deploy` (the role must exist first), then:
 *   npx jest src/remittance/remittance-orders.pg.spec.ts --runInBand
 * The grants money_svc holds in production on "User", "Subscription" and "SystemConfig" are not in
 * any migration, so the spec gives them itself (the lines of prisma/roles/roles.sql).
 */

import { createHash, randomBytes, randomInt, randomUUID } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import { Client } from 'pg';

import { currentExpiryOf, stackedExpiry } from '../dlocal/stacked-expiry';
import { OutboxService } from '../outbox/outbox.service';
import { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { RemittanceAdminOrdersService } from './remittance-admin-orders.service';
import { RemittanceAgentDeskService } from './remittance-agent-desk.service';
import { RemittanceConfigService } from './remittance-config.service';
import { encryptRemittanceDetails } from './remittance-details-crypto';
import type { RemittanceFxService } from './remittance-fx.service';
import { ledgerDrift, postLedger } from './remittance-ledger';
import { RemittanceMaintenanceService } from './remittance-maintenance.service';
import { RemittanceOrderService } from './remittance-order.service';
import type { ProofTicketClaims } from './remittance-proof-contract';
import { RemittanceProofService } from './remittance-proof.service';
import { RemittanceReviewService } from './remittance-review.service';
import {
  expireOrderInTx,
  releaseUnpaidRemittanceOrders,
} from './remittance-release';
import {
  lockAgents,
  REMITTANCE_TX_OPTIONS,
  runRemittanceTx,
} from './remittance-tx';
import { RemittanceWithdrawalService } from './remittance-withdrawal.service';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const MONEY_URL =
  process.env['CYCLE_PG_MONEY_URL'] ??
  URL.replace(/^(postgres(?:ql)?:\/\/)[^@]*@/, '$1money_svc:m3test@');
const suite = enabled ? describe : describe.skip;

const RUN = randomBytes(4).toString('hex');
const FEE_PCT = '15';
/** The settlement debit of a sale at the seeded price and this fee. */
const DEBIT = 17;
const PHP_RATE = 56.5;
const IDR_RATE = 16_000;

interface Agent {
  id: string;
  userId: string;
  railAccountId: string;
}

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest();

/** A random address with a right checksum; no real wallet. */
function tronAddress(): string {
  const body = Buffer.concat([Buffer.from([0x41]), randomBytes(20)]);
  const full = Buffer.concat([body, sha256(sha256(body)).subarray(0, 4)]);
  let value = BigInt(`0x${full.toString('hex')}`);
  let out = '';
  while (value > 0n) {
    out = ALPHABET[Number(value % 58n)] + out;
    value /= 58n;
  }
  return out;
}

const codeOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
    return 'ok';
  } catch (error) {
    const response = (
      error as { getResponse?: () => { code?: string } }
    ).getResponse?.();
    return response?.code ?? (error as Error).message;
  }
};

const fakeRedis = (): RedisService => {
  const counters = new Map<string, number>();
  const client = {
    incr: async (key: string) => {
      const next = (counters.get(key) ?? 0) + 1;
      counters.set(key, next);
      return next;
    },
    ttl: async () => 3600,
    expire: async () => 1,
  };
  return { getClient: () => client } as unknown as RedisService;
};

const fakeFx = {
  table: async () => {
    const at = new Date().toISOString();
    return {
      source: 'live' as const,
      provider: 'currencybeacon' as const,
      fetchedAt: at,
      rateUpdatedAt: at,
      rates: { PHP: PHP_RATE, IDR: IDR_RATE },
    };
  },
} as unknown as RemittanceFxService;

jest.setTimeout(120_000);

suite('Remittance orders on a real PostgreSQL, as money_svc', () => {
  let db: Client;
  let prisma: PrismaClient;
  let service: PrismaService;
  let orders: RemittanceOrderService;
  let proofs: RemittanceProofService;
  let desk: RemittanceAgentDeskService;
  let maintenance: RemittanceMaintenanceService;
  let withdrawals: RemittanceWithdrawalService;
  let reviews: RemittanceReviewService;
  const usedCodes = new Set<string>(['TH']);

  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
    await db.query(
      `GRANT SELECT, UPDATE ON TABLE "User" TO money_svc;
       GRANT ALL ON TABLE "Subscription", "Payment", "SystemConfig", "SystemConfigHistory", "OutboxEvent" TO money_svc;`
    );
    for (const [key, value] of [
      ['remittance_program_enabled', 'true'],
      ['remittance_fee_pct', FEE_PCT],
    ]) {
      await db.query(
        `INSERT INTO "SystemConfig" ("id", "key", "value", "category", "updatedAt")
         VALUES ($1, $2, $3, 'remittance', now())
         ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value"`,
        [randomUUID(), key, value]
      );
    }
    const taken = await db.query(
      `SELECT "countryCode" FROM "RemittanceCountryConfig"`
    );
    for (const row of taken.rows) usedCodes.add(row.countryCode as string);

    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: MONEY_URL, max: 20 }),
    });
    service = prisma as unknown as PrismaService;
    orders = new RemittanceOrderService(
      service,
      new RemittanceConfigService(service),
      fakeRedis(),
      fakeFx
    );
    proofs = new RemittanceProofService(service, new OutboxService(), orders);
    desk = new RemittanceAgentDeskService(
      service,
      new RemittanceConfigService(service)
    );
    reviews = new RemittanceReviewService(service, new OutboxService());
    maintenance = new RemittanceMaintenanceService(service);
    withdrawals = new RemittanceWithdrawalService(service);
  });

  afterAll(async () => {
    await db?.query(
      `DELETE FROM "SystemConfig" WHERE "key" IN ('remittance_program_enabled', 'remittance_fee_pct')`
    );
    await prisma?.$disconnect();
    await db?.end();
  });

  // ─── Fixtures ──────────────────────────────────────────────────────────────

  async function makeUser(prefix: string): Promise<string> {
    const id = `${prefix}-${RUN}-${randomBytes(4).toString('hex')}`;
    await db.query(
      `INSERT INTO "User" ("id", "email", "updatedAt") VALUES ($1, $2, now())`,
      [id, `${id}@example.com`]
    );
    return id;
  }

  function newCountryCode(): string {
    for (;;) {
      const letter = () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[randomInt(26)];
      const code = `${letter()}${letter()}`;
      if (!usedCodes.has(code)) {
        usedCodes.add(code);
        return code;
      }
    }
  }

  async function makeAgent(
    countryCode: string,
    options: { float?: number; dailyLimit?: number } = {}
  ): Promise<Agent> {
    const userId = await makeUser('agent');
    const agent = await prisma.remittanceAgent.create({
      data: {
        userId,
        agentHandle: `a-${randomBytes(6).toString('hex')}`,
        countryCode,
        legalName: 'Test Agent',
        status: 'ACTIVE',
        creditTier: 'A',
        staticScore: 90,
        dynamicScore: 90,
        isOnline: true,
        acceptsOffHours: true,
        timezone: 'Asia/Bangkok',
        operatingHoursJson: {},
        holidaysJson: [],
        maxConcurrentTickets: 100,
        hardCapPendingUsdt: '100000',
        replenishThresholdUsdt: '10',
        fairnessDeficitUsd: '0',
        completedVolumeUsd30d: '0',
        clawbackHoldDays: 14,
        agreementTemplateVersion: 'v1',
        agreementLang: 'en',
        wallet: {
          create: {
            lockedDepositUsdt: '0',
            availableFloatUsdt: '0',
            pendingReservedUsdt: '0',
            unpaidCommissionMemoUsd: '0',
          },
        },
      },
    });
    await credit(agent.id, options.float ?? 10_000);
    const rail = await prisma.remittanceAgentRailAccount.create({
      data: {
        agentId: agent.id,
        countryCode,
        railCode: 'GCASH',
        bankOrWalletName: 'Test Wallet',
        holderNameLegal: 'Test Holder',
        accountIdentifierEncrypted: encryptRemittanceDetails(
          `09${randomInt(100_000_000, 999_999_999)}`
        ),
        displayLabelMasked: '••••0000',
        dailyReceiveLimitLocal: options.dailyLimit,
        usedTodayLocal: 0,
        usedMonthLocal: 0,
        status: 'ACTIVE',
      },
    });
    return { id: agent.id, userId, railAccountId: rail.id };
  }

  async function credit(agentId: string, amount: number): Promise<void> {
    await runRemittanceTx(service, (tx) =>
      postLedger(tx, {
        agentId,
        entryType: 'TOPUP_CREDIT',
        entityId: randomUUID(),
        actorType: 'ADMIN',
        lines: [{ bucket: 'FLOAT', delta: new Prisma.Decimal(amount) }],
      })
    );
  }

  async function makeCountry(
    options: {
      currency?: string;
      cap?: number;
      agents?: number;
      code?: string;
      routing?: string;
    } = {}
  ): Promise<{ code: string; agents: Agent[] }> {
    const code = options.code ?? newCountryCode();
    await prisma.remittanceCountryConfig.create({
      data: {
        countryCode: code,
        enabled: true,
        currencyCode: options.currency ?? 'PHP',
        fxRiskTier: 'TIER_1',
        fxBufferPct: '0',
        allowedSettlementRails: ['USDT'],
        thailandRoutingMode: options.routing,
        maxDeficitCapUsd: options.cap ?? 1000,
        minTopupBatchUsd: '100',
        paymentTtlMinutes: 30,
        slaOperatingSeconds: 10_800,
        urgentGraceSeconds: 3600,
        appealWindowBusDays: 5,
        newPayeeAffinityDays: 0,
        railRulesJson: {},
        updatedBy: 'spec',
      },
    });
    await prisma.remittanceCountryQueue.create({
      data: {
        countryCode: code,
        minHealthyAgents: 2,
        totalConfirmedVolumeUsd: '0',
      },
    });
    const agents: Agent[] = [];
    for (let i = 0; i < (options.agents ?? 3); i += 1) {
      agents.push(await makeAgent(code));
    }
    return { code, agents };
  }

  const order = (userId: string, countryCode: string) =>
    orders.create(userId, { countryCode, entrySource: 'WEB' });

  // One at a time: they share one pg connection.
  const buyers = async (count: number): Promise<string[]> => {
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) ids.push(await makeUser('buyer'));
    return ids;
  };

  const agentRows = async (agents: Agent[]) => {
    const rows = await prisma.remittanceAgent.findMany({
      where: { id: { in: agents.map((a) => a.id) } },
    });
    return agents.map((a) => rows.find((row) => row.id === a.id)!);
  };

  const deficits = async (agents: Agent[]): Promise<number[]> =>
    (await agentRows(agents)).map((row) => Number(row.fairnessDeficitUsd));

  const wallet = async (agent: Agent) => {
    const row = await prisma.remittanceAgentWallet.findUniqueOrThrow({
      where: { agentId: agent.id },
    });
    return {
      float: Number(row.availableFloatUsdt),
      pending: Number(row.pendingReservedUsdt),
    };
  };

  const assertBooksBalance = async (agents: Agent[]) => {
    for (const agent of agents) {
      expect(await ledgerDrift(prisma, agent.id)).toEqual([]);
    }
  };

  const ordersOf = (countryCode: string) =>
    prisma.remittanceOrder.findMany({
      where: { countryCode },
      orderBy: { createdAt: 'asc' },
    });

  const orderByReference = (reference: string) =>
    prisma.remittanceOrder.findUniqueOrThrow({ where: { reference } });

  /** Ends what an earlier run left due, so that a count speaks of this test only. */
  const drainDueOrders = () => maintenance.expireDueOrders();

  const deadlockCount = async (): Promise<number> => {
    // The server reports a detected deadlock shortly after the transaction ends.
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await db.query('SELECT pg_stat_clear_snapshot()');
    const { rows } = await db.query(
      `SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()`
    );
    return rows[0].n as number;
  };

  /** A client that counts how many transactions were started. */
  const counting = () => {
    const state = { started: 0 };
    const client = new Proxy(prisma, {
      get(target, property) {
        if (property === '$transaction') {
          return (work: never, options: never) => {
            state.started += 1;
            return target.$transaction(work, options);
          };
        }
        return Reflect.get(target, property) as unknown;
      },
    }) as unknown as PrismaService;
    return { state, client };
  };

  // ─── Concurrency ───────────────────────────────────────────────────────────

  it('shares 20 orders placed at once equally across 3 agents, with no deadlock and no retry', async () => {
    const { code, agents } = await makeCountry();
    const customers = await buyers(20);
    const before = await deadlockCount();
    const { state, client } = counting();
    const counted = new RemittanceOrderService(
      client,
      new RemittanceConfigService(client),
      fakeRedis(),
      fakeFx
    );

    const results = await Promise.all(
      customers.map((userId) =>
        counted.create(userId, { countryCode: code, entrySource: 'FB' })
      )
    );

    expect(results.map((r) => r.status)).toEqual(
      Array(20).fill('WAITING_PAYMENT')
    );
    // One transaction per order: nothing ran twice.
    expect(state.started).toBe(20);
    expect(await deadlockCount()).toBe(before);

    const rows = await ordersOf(code);
    expect(rows).toHaveLength(20);
    expect(new Set(rows.map((r) => r.reference)).size).toBe(20);
    for (const row of rows) {
      expect(row.reference).toMatch(/^RMT-[A-Z]{2}-\d{8}-[A-Z0-9]{4,16}$/);
      expect(row.reserveState).toBe('HELD');
      expect(Number(row.agentSettlementDebitUsdt)).toBe(DEBIT);
      expect(Number(row.localAmountQuoted)).toBe(20 * PHP_RATE);
    }
    const share = agents
      .map((a) => rows.filter((r) => r.assignedAgentId === a.id).length)
      .sort();
    expect(share).toEqual([6, 7, 7]);

    for (const agent of agents) {
      const count = rows.filter((r) => r.assignedAgentId === agent.id).length;
      expect(await wallet(agent)).toEqual({
        float: 10_000 - count * DEBIT,
        pending: count * DEBIT,
      });
    }
    await assertBooksBalance(agents);
    const queue = await prisma.remittanceCountryQueue.findUniqueOrThrow({
      where: { countryCode: code },
    });
    expect(queue.totalAssignedCount).toBe(20n);
    // Every deficit stays inside the cap, and the queue sums to about zero (cent rounding).
    const values = await deficits(agents);
    expect(Math.abs(values.reduce((a, b) => a + b, 0))).toBeLessThan(0.5);

    const reserved = await prisma.remittanceLedgerEntry.groupBy({
      by: ['orderId'],
      where: {
        entryType: 'ORDER_RESERVE',
        orderId: { in: rows.map((r) => r.id) },
      },
      _count: { _all: true },
    });
    expect(reserved).toHaveLength(20);
    expect(reserved.every((r) => r._count._all === 2)).toBe(true);
  });

  it('runs beside credits, withdrawals, availability changes and reconciliation without a deadlock', async () => {
    const { code, agents } = await makeCountry();
    const customers = await buyers(12);
    const before = await deadlockCount();

    const work: Array<Promise<unknown>> = customers.map((userId) =>
      order(userId, code)
    );
    for (const agent of agents) {
      // Each of these locks a wallet or an agent row and inserts rows that reference the agent.
      work.push(credit(agent.id, 5), credit(agent.id, 7));
      work.push(
        withdrawals.request(
          { id: agent.id, userId: agent.userId },
          {
            amountUsdt: '3',
            rail: 'USDT',
            network: 'TRC20',
            destination: tronAddress(),
          }
        )
      );
      work.push(
        desk.updateAvailability(
          { id: agent.id, userId: agent.userId },
          { acceptsOffHours: true }
        )
      );
    }
    work.push(maintenance.reconcileLedgers());

    await Promise.all(work);

    expect(await deadlockCount()).toBe(before);
    expect(await ordersOf(code)).toHaveLength(12);
    await assertBooksBalance(agents);
  });

  it('gives back exactly the applied, clamped queue change when an order expires', async () => {
    // A cap below the debit: every change of the first order is clipped.
    await drainDueOrders();
    const { code, agents } = await makeCountry({ cap: 5 });
    const [first, second] = await buyers(2);

    const one = await order(first!, code);
    const afterOne = await deficits(agents);
    expect([...afterOne].sort((a, b) => a - b)).toEqual([-5, 5, 5]);

    const snapshot = (await orderByReference(one.reference))
      .queueShareSnapshotJson as {
      capUsed: string;
      deltas: Array<{ appliedDeltaUsd: string }>;
    };
    expect(snapshot.capUsed).toBe('5');
    expect(
      snapshot.deltas
        .map((d) => Number(d.appliedDeltaUsd))
        .sort((a, b) => a - b)
    ).toEqual([-5, 5, 5]);

    const two = await order(second!, code);
    const afterTwo = await deficits(agents);
    expect(afterTwo).not.toEqual(afterOne);

    // Taking back the second order restores the queue as the first left it, although the second's
    // changes were clipped as well.
    await db.query(
      `UPDATE "RemittanceOrder" SET "paymentExpiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 minute'
        WHERE "reference" = $1`,
      [two.reference]
    );
    expect(await maintenance.expireDueOrders()).toEqual({
      expired: 1,
      failed: 0,
    });
    expect(await deficits(agents)).toEqual(afterOne);

    await db.query(
      `UPDATE "RemittanceOrder" SET "paymentExpiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 minute'
        WHERE "reference" = $1`,
      [one.reference]
    );
    expect(await maintenance.expireDueOrders()).toEqual({
      expired: 1,
      failed: 0,
    });
    expect(await deficits(agents)).toEqual([0, 0, 0]);
    for (const agent of agents) {
      expect(await wallet(agent)).toEqual({ float: 10_000, pending: 0 });
    }
    await assertBooksBalance(agents);
    const ended = await ordersOf(code);
    expect(ended.map((r) => [r.status, r.reserveState])).toEqual([
      ['EXPIRED', 'RELEASED'],
      ['EXPIRED', 'RELEASED'],
    ]);
  });

  // ─── Eligibility ───────────────────────────────────────────────────────────

  it('passes over a banned agent, and drops the saved turn of an offline one', async () => {
    const { code, agents } = await makeCountry();
    const [banned, offline, working] = agents as [Agent, Agent, Agent];
    await db.query(
      `UPDATE "User" SET "accountStatus" = 'BANNED' WHERE "id" = $1`,
      [banned.userId]
    );
    await db.query(
      `UPDATE "RemittanceAgent" SET "isOnline" = false, "fairnessDeficitUsd" = 9
        WHERE "id" = $1`,
      [offline.id]
    );
    await db.query(
      `UPDATE "RemittanceAgent" SET "fairnessDeficitUsd" = 6 WHERE "id" = $1`,
      [banned.id]
    );
    const customers = await buyers(4);

    await Promise.all(customers.map((userId) => order(userId, code)));

    const rows = await ordersOf(code);
    expect(new Set(rows.map((r) => r.assignedAgentId))).toEqual(
      new Set([working.id])
    );
    // Banned is not "away": its place is left as it was. Offline loses its saved turn.
    const [bannedDeficit, offlineDeficit] = await deficits(agents);
    expect(bannedDeficit).toBe(6);
    expect(offlineDeficit).toBe(0);

    await desk.updateAvailability(
      { id: offline.id, userId: offline.userId },
      { isOnline: true }
    );
    expect((await deficits(agents))[1]).toBe(0);
  });

  it('sends the next order elsewhere when an account has no room left today', async () => {
    const { code } = await makeCountry({ agents: 0 });
    const small = await makeAgent(code, { dailyLimit: 20 * PHP_RATE });
    const other = await makeAgent(code);
    await db.query(
      `UPDATE "RemittanceAgent" SET "fairnessDeficitUsd" = 100 WHERE "id" = $1`,
      [small.id]
    );
    const [first, second] = await buyers(2);

    await order(first!, code);
    await order(second!, code);

    const rows = await ordersOf(code);
    expect(rows.map((r) => r.assignedAgentId)).toEqual([small.id, other.id]);
  });

  it('answers 503 when nobody can take the order, and reserves nothing', async () => {
    const { code } = await makeCountry({ agents: 0 });
    const poor = await makeAgent(code, { float: DEBIT - 1 });
    const [buyer] = await buyers(1);

    expect(await codeOf(order(buyer!, code))).toBe(
      'REMITTANCE_NO_AGENT_AVAILABLE'
    );
    expect(await ordersOf(code)).toEqual([]);
    expect(await wallet(poor)).toEqual({ float: DEBIT - 1, pending: 0 });
  });

  it('sells nothing in a country whose queue row is missing: a lock on no row locks nothing', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    await db.query(
      `DELETE FROM "RemittanceCountryQueue" WHERE "countryCode" = $1`,
      [code]
    );
    const [buyer] = await buyers(1);

    expect(await codeOf(order(buyer!, code))).toBe('QUEUE_NOT_CONFIGURED');
    expect(await ordersOf(code)).toEqual([]);
    expect(await wallet(agents[0]!)).toEqual({ float: 10_000, pending: 0 });
  });

  // ─── One held order, IDR amounts, retries ──────────────────────────────────

  it('gives one customer one held order however many requests race, and the database refuses a second', async () => {
    const { code, agents } = await makeCountry();
    const [buyer] = await buyers(1);

    const results = await Promise.all(
      Array.from({ length: 5 }, () => order(buyer!, code))
    );

    expect(new Set(results.map((r) => r.reference)).size).toBe(1);
    const rows = await ordersOf(code);
    expect(rows).toHaveLength(1);
    await assertBooksBalance(agents);

    // The partial unique index is the last line: a second held row is refused by itself.
    await expect(
      db.query(
        `INSERT INTO "RemittanceOrder"
           ("id","reference","userId","countryCode","entrySource","planType",
            "subscriptionDurationDays","retailPriceUsd","remittanceFeePctSnapshot",
            "agentSettlementDebitUsdt","localCurrency","localAmountQuoted","fxRate","fxAsOf",
            "fxBufferPctSnapshot","assignedAgentId","assignedRailAccountId",
            "queueShareSnapshotJson","status","reserveState","paymentExpiresAt",
            "idempotencyKey","updatedAt")
         SELECT $1, $2, "userId","countryCode","entrySource","planType",
            "subscriptionDurationDays","retailPriceUsd","remittanceFeePctSnapshot",
            "agentSettlementDebitUsdt","localCurrency","localAmountQuoted","fxRate","fxAsOf",
            "fxBufferPctSnapshot","assignedAgentId","assignedRailAccountId",
            "queueShareSnapshotJson","status","reserveState","paymentExpiresAt",
            $3, now()
           FROM "RemittanceOrder" WHERE "id" = $4`,
        [randomUUID(), `RMT-XX-20270101-${RUN}`, randomUUID(), rows[0]!.id]
      )
    ).rejects.toThrow(/remittance_order_one_held_per_user_idx/);

    // Another country is refused while that order is open.
    const other = await makeCountry();
    expect(await codeOf(order(buyer!, other.code))).toBe('ORDER_IN_REVIEW');
  });

  it('gives IDR orders distinct amounts, and restarts cleanly when a code collides', async () => {
    const { code, agents } = await makeCountry({
      currency: 'IDR',
      agents: 1,
    });
    const customers = await buyers(4);

    const together = await Promise.all(
      customers.slice(0, 3).map((userId) => order(userId, code))
    );

    const base = 20 * IDR_RATE;
    expect(together.map((r) => Number(r.localAmount)).sort()).toEqual([
      base + 1,
      base + 2,
      base + 3,
    ]);
    expect(together.map((r) => r.uniqueCode).sort()).toEqual([1, 2, 3]);

    // A code already taken: the unique index refuses it, and the whole reservation starts again.
    const freeCode = jest
      .spyOn(
        orders as unknown as { freeCode: () => Promise<number> },
        'freeCode'
      )
      .mockResolvedValueOnce(1);
    const fourth = await order(customers[3]!, code);

    expect(freeCode).toHaveBeenCalledTimes(2);
    freeCode.mockRestore();
    expect(Number(fourth.localAmount)).toBe(base + 4);
    expect(await ordersOf(code)).toHaveLength(4);
    await assertBooksBalance(agents);
    expect(await wallet(agents[0]!)).toEqual({
      float: 10_000 - 4 * DEBIT,
      pending: 4 * DEBIT,
    });
  });

  it('classifies and retries a real deadlock', async () => {
    const { agents } = await makeCountry({ agents: 2 });
    const [a, b] = agents as [Agent, Agent];
    const before = await deadlockCount();
    let attempts = 0;
    let waiting = 0;
    let release: () => void = () => undefined;
    const bothHold = new Promise<void>((resolve) => {
      release = resolve;
    });

    const crossed = (first: string, second: string) => {
      let tries = 0;
      return runRemittanceTx(service, async (tx) => {
        attempts += 1;
        tries += 1;
        await lockAgents(tx, [first]);
        if (tries === 1) {
          waiting += 1;
          if (waiting === 2) release();
          await bothHold;
        }
        await lockAgents(tx, [second]);
        return 'done';
      });
    };

    await expect(
      Promise.all([crossed(a.id, b.id), crossed(b.id, a.id)])
    ).resolves.toEqual(['done', 'done']);

    expect(attempts).toBe(3);
    expect(await deadlockCount()).toBeGreaterThan(before);
    expect(REMITTANCE_TX_OPTIONS).toEqual({ maxWait: 5_000, timeout: 20_000 });
  });

  // ─── Ending an order ───────────────────────────────────────────────────────

  it('ends an unpaid order once, whatever ends it, and gives the float back', async () => {
    await drainDueOrders();
    const { code, agents } = await makeCountry({ agents: 1 });
    const agent = agents[0]!;
    const [card, ttl] = await buyers(2);
    const checkout = await order(card!, code);
    const timed = await order(ttl!, code);

    // Not due yet: the payment time has not run out.
    expect(await maintenance.expireDueOrders()).toEqual({
      expired: 0,
      failed: 0,
    });

    expect(
      await releaseUnpaidRemittanceOrders(service, card!, 'CARD_CHECKOUT')
    ).toBe(1);
    expect(
      await releaseUnpaidRemittanceOrders(service, card!, 'CARD_CHECKOUT')
    ).toBe(0);

    await db.query(
      `UPDATE "RemittanceOrder" SET "paymentExpiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 minute'
        WHERE "reference" = $1`,
      [timed.reference]
    );
    const [x, y] = await Promise.all([
      maintenance.expireDueOrders(),
      maintenance.expireDueOrders(),
    ]);
    expect(x.expired + y.expired).toBe(1);
    expect(x.failed + y.failed).toBe(0);

    expect(await wallet(agent)).toEqual({ float: 10_000, pending: 0 });
    await assertBooksBalance(agents);
    for (const reference of [checkout.reference, timed.reference]) {
      const row = await orderByReference(reference);
      expect([row.status, row.reserveState]).toEqual(['EXPIRED', 'RELEASED']);
      const releases = await prisma.remittanceLedgerEntry.findMany({
        where: { orderId: row.id, entryType: 'ORDER_RELEASE_TTL' },
      });
      expect(releases).toHaveLength(2);
    }
    expect(await deficits(agents)).toEqual([0]);
  });

  it('ends a stale open order before selling a new one', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const [buyer] = await buyers(1);
    const first = await order(buyer!, code);
    await db.query(
      `UPDATE "RemittanceOrder" SET "paymentExpiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 minute'
        WHERE "reference" = $1`,
      [first.reference]
    );

    const second = await order(buyer!, code);

    expect(second.reference).not.toBe(first.reference);
    expect((await orderByReference(first.reference)).status).toBe('EXPIRED');
    expect(await wallet(agents[0]!)).toEqual({
      float: 10_000 - DEBIT,
      pending: DEBIT,
    });
    await assertBooksBalance(agents);
  });

  // ─── Refusals and the owner's view ─────────────────────────────────────────

  it('refuses a live card, a barred customer, an inactive account and direct-only Thailand', async () => {
    const { code } = await makeCountry({ agents: 1 });
    const [card, inactive] = await buyers(2);
    await db.query(
      `INSERT INTO "Subscription"
         ("id","userId","amountUsd","status","stripeSubscriptionId","updatedAt")
       VALUES ($1, $2, 20, 'ACTIVE', $3, now())`,
      [randomUUID(), card, `sub_${RUN}`]
    );
    await db.query(`UPDATE "User" SET "isActive" = false WHERE "id" = $1`, [
      inactive,
    ]);

    expect(await codeOf(order(card!, code))).toBe('LIVE_CARD_SUBSCRIPTION');
    expect(await codeOf(order(inactive!, code))).toBe('ACCOUNT_INACTIVE');

    const existing = await prisma.remittanceCountryConfig.findUnique({
      where: { countryCode: 'TH' },
    });
    if (!existing) {
      await makeCountry({ code: 'TH', currency: 'THB', agents: 0 });
    }
    const [thai] = await buyers(1);
    expect(await codeOf(order(thai!, 'TH'))).toBe(
      'REMITTANCE_COUNTRY_DIRECT_ONLY'
    );
    // A code no country was ever made with.
    expect(await codeOf(order(thai!, newCountryCode()))).toBe(
      'REMITTANCE_UNAVAILABLE'
    );
    expect(await ordersOf(code)).toEqual([]);
  });

  it('opens at most five tickets an hour for an account', async () => {
    const { code } = await makeCountry({ agents: 0 });
    const [buyer] = await buyers(1);

    for (let i = 0; i < 5; i += 1) {
      expect(await codeOf(order(buyer!, code))).toBe(
        'REMITTANCE_NO_AGENT_AVAILABLE'
      );
    }
    expect(await codeOf(order(buyer!, code))).toBe(
      'REMITTANCE_ORDER_RATE_LIMITED'
    );
  });

  it('shows the account to the owner only, and only while it may be paid', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const agent = agents[0]!;
    const [owner, stranger] = await buyers(2);
    const opened = await order(owner!, code);

    expect(opened.payment).toMatchObject({
      railCode: 'GCASH',
      holderName: 'Test Holder',
    });
    expect(opened.payment!.accountIdentifier).toMatch(/^09\d{9}$/);
    expect(opened).not.toHaveProperty('agentSettlementDebitUsdt');
    expect(await codeOf(orders.getForOwner(stranger!, opened.reference))).toBe(
      'REMITTANCE_ORDER_NOT_FOUND'
    );

    await db.query(
      `UPDATE "RemittanceAgentRailAccount" SET "status" = 'FROZEN' WHERE "id" = $1`,
      [agent.railAccountId]
    );
    expect(await orders.getForOwner(owner!, opened.reference)).toMatchObject({
      payment: null,
      paymentBlocked: true,
    });

    await db.query(
      `UPDATE "RemittanceAgentRailAccount" SET "status" = 'ACTIVE' WHERE "id" = $1`,
      [agent.railAccountId]
    );
    await db.query(
      `UPDATE "RemittanceOrder" SET "paymentExpiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 minute'
        WHERE "reference" = $1`,
      [opened.reference]
    );
    expect(await orders.getForOwner(owner!, opened.reference)).toMatchObject({
      status: 'EXPIRED',
      payment: null,
    });
  });

  it("answers the agent's own open tickets and wallet, with no customer identity", async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const agent = agents[0]!;
    const [buyer] = await buyers(1);
    const opened = await order(buyer!, code);

    const view = await desk.queue(agent.id);

    expect(view.tickets).toHaveLength(1);
    expect(view.tickets[0]).toMatchObject({
      reference: opened.reference,
      status: 'WAITING_PAYMENT',
      settlementDebitUsdt: String(DEBIT),
    });
    expect(JSON.stringify(view)).not.toContain(buyer!);
    expect(view.wallet).toMatchObject({
      availableFloatUsdt: String(10_000 - DEBIT),
      pendingReservedUsdt: String(DEBIT),
      belowReplenishThreshold: false,
    });
  });

  it('pauses an agent whose wallet differs from the ledger', async () => {
    const { agents } = await makeCountry({ agents: 1 });
    const agent = agents[0]!;
    await db.query(
      `UPDATE "RemittanceAgentWallet" SET "availableFloatUsdt" = "availableFloatUsdt" + 1
        WHERE "agentId" = $1`,
      [agent.id]
    );

    const result = await maintenance.reconcileLedgers();

    expect(result.drifted).toContain(agent.id);
    const [row] = await agentRows(agents);
    expect(row!.adminPaused).toBe(true);
    const audit = await prisma.remittanceAuditLog.findMany({
      where: { entityId: agent.id, action: 'LEDGER_DRIFT_PAUSED' },
    });
    expect(audit).toHaveLength(1);
    await db.query(
      `UPDATE "RemittanceAgentWallet" SET "availableFloatUsdt" = "availableFloatUsdt" - 1
        WHERE "agentId" = $1`,
      [agent.id]
    );
  });

  // ─── Payment proofs (Milestone 4b) ───────────────────────────────────────────

  const HOUR_MS = 3_600_000;

  /** The intent the web app would have made, and the ticket it would have signed. */
  async function upload(
    userId: string,
    reference: string,
    over: Partial<ProofTicketClaims> = {}
  ): Promise<ProofTicketClaims> {
    const row = await prisma.remittanceOrder.findUniqueOrThrow({
      where: { reference },
    });
    const purpose = over.purpose ?? 'CUSTOMER_PROOF';
    const intent = await prisma.remittanceProofUploadIntent.create({
      data: {
        id: randomUUID(),
        orderId: row.id,
        uploaderUserId: userId,
        purpose,
        objectKey: `remittance-staging/${randomUUID()}`,
        contentType: 'image/png',
        declaredBytes: 100,
        expiresAt: new Date(Date.now() + 600_000),
      },
    });
    const bankReference = `R${randomBytes(8).toString('hex').toUpperCase()}`;
    return {
      orderId: row.id,
      userId,
      intentId: intent.id,
      objectKey: `remittance-proofs/2027-01/${row.id}/${randomUUID()}.png`,
      mimeType: 'image/png',
      byteSize: 100,
      sha256Hash: randomBytes(32).toString('hex'),
      metadataFlags: {
        softwareTag: null,
        producer: null,
        creator: null,
        editorTag: false,
        declaredBeforeOrder: false,
      },
      referenceIdRaw: bankReference,
      referenceIdNormalized: bankReference,
      declaredPaidAt: new Date().toISOString(),
      consentAt: new Date().toISOString(),
      ...over,
      purpose,
    };
  }

  const orderRow = (reference: string) =>
    prisma.remittanceOrder.findUniqueOrThrow({
      where: { reference },
      include: { proofs: true },
    });

  /** Ends an order as the cron would, half an hour from now. */
  const expire = async (reference: string): Promise<boolean> => {
    const row = await prisma.remittanceOrder.findUniqueOrThrow({
      where: { reference },
    });
    return runRemittanceTx(service, (tx) =>
      expireOrderInTx(tx, row, {
        cause: 'PAYMENT_TTL',
        now: new Date(Date.now() + 31 * 60_000),
      })
    );
  };

  const newProofEvents = async (reference: string) =>
    (
      await db.query(
        `SELECT "aggregateId", "payload" FROM "OutboxEvent"
          WHERE "eventType" = 'REMITTANCE_AGENT_NEW_PROOF' AND "payload"->>'reference' = $1`,
        [reference]
      )
    ).rows as Array<{
      aggregateId: string;
      payload: { reference: string; slaDeadlineAt: string };
    }>;

  it('puts a proved order under review, starts the clock and tells the agent', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const [buyer] = await buyers(1);
    const { reference } = await order(buyer!, code);
    const claims = await upload(buyer!, reference);
    const now = new Date();

    const view = await proofs.attach(buyer!, reference, claims, now);

    expect(view).toMatchObject({ status: 'UNDER_REVIEW', payment: null });
    const row = await orderRow(reference);
    expect(row).toMatchObject({
      status: 'UNDER_REVIEW',
      reserveState: 'HELD',
      proofUploadedAt: now,
      // This agent takes orders at any hour: three hours of wall clock.
      slaDeadlineAt: new Date(now.getTime() + 3 * HOUR_MS),
    });
    expect(row.proofs).toEqual([
      expect.objectContaining({
        r2Key: claims.objectKey,
        railCode: 'GCASH',
        referenceIdNormalized: claims.referenceIdNormalized,
        isDuplicateSuspect: false,
        isLateProof: false,
        riskTier: null,
        verifiedStatus: 'PENDING',
      }),
    ]);
    const intent = await prisma.remittanceProofUploadIntent.findUniqueOrThrow({
      where: { id: claims.intentId },
    });
    expect(intent.consumedAt).toEqual(now);
    expect(await newProofEvents(reference)).toEqual([
      {
        aggregateId: agents[0]!.userId,
        payload: {
          reference,
          slaDeadlineAt: new Date(now.getTime() + 3 * HOUR_MS).toISOString(),
        },
      },
    ]);
    // The expiry job can no longer end it.
    expect(await expire(reference)).toBe(false);
    await assertBooksBalance(agents);
  });

  it("refuses another customer's order, another order's ticket and a second proof", async () => {
    const { code } = await makeCountry({ agents: 1 });
    const [first, second] = await buyers(2);
    const mine = await order(first!, code);
    const theirs = await order(second!, code);
    const claims = await upload(first!, mine.reference);

    expect(await codeOf(proofs.attach(second!, mine.reference, claims))).toBe(
      'REMITTANCE_ORDER_NOT_FOUND'
    );
    expect(await codeOf(proofs.attach(second!, theirs.reference, claims))).toBe(
      'REMITTANCE_PROOF_TICKET_INVALID'
    );
    // The intent of one order presented for another.
    const foreign = await upload(second!, theirs.reference);
    expect(
      await codeOf(
        proofs.attach(first!, mine.reference, {
          ...claims,
          intentId: foreign.intentId,
        })
      )
    ).toBe('REMITTANCE_PROOF_TICKET_INVALID');

    await proofs.attach(first!, mine.reference, claims);
    expect(await codeOf(proofs.attach(first!, mine.reference, claims))).toBe(
      'REMITTANCE_PROOF_ALREADY_SUBMITTED'
    );
    const another = await upload(first!, mine.reference);
    expect(await codeOf(proofs.attach(first!, mine.reference, another))).toBe(
      'REMITTANCE_PROOF_NOT_ACCEPTED'
    );
    expect((await orderRow(mine.reference)).proofs).toHaveLength(1);
  });

  it('takes a late proof for a day as a dispute, and never takes the float again', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const [buyer, tooLate] = await buyers(2);
    const { reference } = await order(buyer!, code);
    expect(await expire(reference)).toBe(true);
    const claims = await upload(buyer!, reference, { purpose: 'LATE_PROOF' });

    await proofs.attach(buyer!, reference, claims);

    const row = await orderRow(reference);
    expect(row).toMatchObject({
      status: 'DISPUTED',
      reserveState: 'RELEASED',
      slaDeadlineAt: null,
    });
    expect(row.proofs[0]).toMatchObject({ isLateProof: true });
    expect(await newProofEvents(reference)).toEqual([]);
    await assertBooksBalance(agents);

    const stale = await order(tooLate!, code);
    await expire(stale.reference);
    const ticket = await upload(tooLate!, stale.reference, {
      purpose: 'LATE_PROOF',
    });
    const dayLater = new Date(Date.now() + 25 * HOUR_MS);
    expect(
      await codeOf(proofs.attach(tooLate!, stale.reference, ticket, dayLater))
    ).toBe('REMITTANCE_PROOF_NOT_ACCEPTED');
  });

  it('stores a reference or a file seen before as a flagged duplicate', async () => {
    const { code } = await makeCountry({ agents: 2 });
    const [first, second, third] = await buyers(3);
    const orderA = await order(first!, code);
    const orderB = await order(second!, code);
    const orderC = await order(third!, code);
    const shared = {
      referenceIdRaw: 'SAME1',
      referenceIdNormalized: `SAME${RUN}`,
    };
    const a = await upload(first!, orderA.reference, shared);
    const b = await upload(second!, orderB.reference, shared);

    await Promise.all([
      proofs.attach(first!, orderA.reference, a),
      proofs.attach(second!, orderB.reference, b),
    ]);

    const stored = [
      (await orderRow(orderA.reference)).proofs[0]!,
      (await orderRow(orderB.reference)).proofs[0]!,
    ];
    const original = stored.find((proof) => !proof.isDuplicateSuspect)!;
    const suspect = stored.find((proof) => proof.isDuplicateSuspect)!;
    expect(original.riskTier).toBeNull();
    expect(suspect).toMatchObject({
      riskTier: 'HIGH',
      matchedDuplicateProofId: original.id,
    });

    const c = await upload(third!, orderC.reference, {
      sha256Hash: a.sha256Hash,
    });
    await proofs.attach(third!, orderC.reference, c);
    expect((await orderRow(orderC.reference)).proofs[0]).toMatchObject({
      isDuplicateSuspect: true,
      riskTier: 'HIGH',
    });
  });

  it('restarts cleanly when the unique index refuses a reference claimed meanwhile', async () => {
    const { code } = await makeCountry({ agents: 2 });
    const [first, second] = await buyers(2);
    const mine = await order(first!, code);
    const other = await order(second!, code);
    const claims = await upload(first!, mine.reference);
    const otherRow = await orderRow(other.reference);
    const rivalId = randomUUID();

    // A rival that holds the reference in a transaction of its own, outside the queue lock: the
    // check inside `attach` cannot see it, and the insert waits on the index.
    const rival = new Client({ connectionString: URL });
    await rival.connect();
    await rival.query('BEGIN');
    await rival.query(
      `INSERT INTO "RemittancePaymentProof" ("id", "orderId", "uploaderUserId", "mimeType",
         "byteSize", "sha256Hash", "countryCode", "railCode", "referenceIdRaw",
         "referenceIdNormalized", "declaredPaidAt", "consentAt", "updatedAt")
       VALUES ($1, $2, $3, 'image/png', 1, $4, $5, 'GCASH', 'X', $6, now(), now(), now())`,
      [
        rivalId,
        otherRow.id,
        second,
        randomBytes(32).toString('hex'),
        code,
        claims.referenceIdNormalized,
      ]
    );
    const attaching = proofs.attach(first!, mine.reference, claims);
    await new Promise((resolve) => setTimeout(resolve, 750));
    await rival.query('COMMIT');
    await rival.end();
    await attaching;

    expect((await orderRow(mine.reference)).proofs).toEqual([
      expect.objectContaining({
        isDuplicateSuspect: true,
        riskTier: 'HIGH',
        matchedDuplicateProofId: rivalId,
      }),
    ]);
  });

  it('lets the expiry job or the proof win, never both', async () => {
    const { code, agents } = await makeCountry({ agents: 2 });
    const customers = await buyers(8);
    const outcomes: string[] = [];
    for (const customer of customers) {
      const { reference } = await order(customer, code);
      const claims = await upload(customer, reference);
      const [, expired] = await Promise.all([
        proofs.attach(customer, reference, claims),
        expire(reference),
      ]);
      const row = await orderRow(reference);
      outcomes.push(`${row.status}/${row.reserveState}`);
      expect(row.proofs).toHaveLength(1);
      // Either the proof was first and the order kept its float, or the job was and it is late.
      expect(`${row.status}/${row.reserveState}/${expired}`).toMatch(
        /^(UNDER_REVIEW\/HELD\/false|DISPUTED\/RELEASED\/true)$/
      );
    }
    expect(outcomes).toHaveLength(customers.length);
    await assertBooksBalance(agents);
  });

  // ─── Deciding a proved order (M4c) ─────────────────────────────────────────

  const DAY_MS = 24 * HOUR_MS;

  /** An order with its proof in, and the agent it went to. */
  const proved = async (
    code: string,
    agents: Agent[],
    options: {
      buyer?: string;
      over?: Partial<ProofTicketClaims>;
    } = {}
  ) => {
    const buyer = options.buyer ?? (await makeUser('buyer'));
    const { reference } = await order(buyer, code);
    const claims = await upload(buyer, reference, options.over);
    await proofs.attach(buyer, reference, claims);
    const row = await orderByReference(reference);
    const agent = agents.find((a) => a.id === row.assignedAgentId)!;
    return { buyer, reference, agent, row };
  };

  const asAgent = (agent: Agent) => ({ id: agent.id, userId: agent.userId });

  const hold = (
    userId: string,
    data: Prisma.SubscriptionUncheckedCreateInput
  ) => prisma.subscription.create({ data: { ...data, userId } });

  const subscriptionOf = (userId: string) =>
    prisma.subscription.findUnique({ where: { userId } });

  const ledgerCount = (orderId: string, entryType: string) =>
    prisma.remittanceLedgerEntry.count({ where: { orderId, entryType } });

  it('confirms once: the float settles, PRO starts after the trial and the books balance', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const buyer = await makeUser('buyer');
    const trialEnd = new Date(Date.now() + 5 * DAY_MS);
    await db.query(
      `UPDATE "User" SET "trialStatus" = 'ACTIVE', "trialEndDate" = $2 WHERE "id" = $1`,
      [buyer, trialEnd]
    );
    // A card subscription that died: left on the row it would hide the pass from the downgrade job.
    await hold(buyer, {
      userId: buyer,
      status: 'CANCELED',
      amountUsd: 29,
      stripeSubscriptionId: `sub_dead_${RUN}`,
      stripePriceId: 'price_old',
      stripeCurrentPeriodEnd: new Date(Date.now() + 90 * DAY_MS),
      cancelAtPeriodEnd: true,
    });
    const { reference, agent, row } = await proved(code, agents, { buyer });

    const ticket = (await desk.queue(agent.id)).tickets.find(
      (t) => t.reference === reference
    );
    expect(ticket).toMatchObject({
      status: 'UNDER_REVIEW',
      reserveState: 'HELD',
      proof: { riskTier: null, isLateProof: false, hasFile: true },
    });

    const result = await reviews.confirm(asAgent(agent), reference);

    const expiresAt = new Date(trialEnd.getTime() + 30 * DAY_MS);
    expect(result).toEqual({
      reference,
      status: 'CONFIRMED',
      expiresAt: expiresAt.toISOString(),
    });
    expect(await orderByReference(reference)).toMatchObject({
      status: 'CONFIRMED',
      reserveState: 'SETTLED',
      confirmedByType: 'AGENT',
      confirmedById: agent.userId,
      subscriptionPrevExpiresAt: null,
      subscriptionGrantedExpiresAt: expiresAt,
    });
    expect(await wallet(agent)).toEqual({
      float: 10_000 - DEBIT,
      pending: 0,
    });
    expect(await ledgerCount(row.id, 'ORDER_SETTLE_DEBIT')).toBe(1);

    const sub = await subscriptionOf(buyer);
    expect(sub).toMatchObject({
      status: 'ACTIVE',
      planType: 'MONTHLY',
      amountUsd: 20,
      billingProvider: 'REMITTANCE_AGENT',
      prepaidReference: reference,
      expiresAt,
      stripeSubscriptionId: null,
      stripePriceId: null,
      stripeCurrentPeriodEnd: null,
      cancelAtPeriodEnd: false,
    });
    const payments = await prisma.payment.findMany({
      where: { userId: buyer },
    });
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      provider: 'REMITTANCE_AGENT',
      providerPaymentId: reference,
      status: 'COMPLETED',
      subscriptionId: sub!.id,
      country: code,
      currency: 'PHP',
    });
    expect(Number(payments[0]!.amountUSD)).toBe(20);
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: buyer },
      select: { tier: true, hasUsedFreeTrial: true, trialStatus: true },
    });
    expect(user).toEqual({
      tier: 'PRO',
      hasUsedFreeTrial: true,
      trialStatus: 'CONVERTED',
    });
    const events = await db.query(
      `SELECT "aggregateId", "payload" FROM "OutboxEvent"
        WHERE "eventType" = 'REMITTANCE_ORDER_CONFIRMED' AND "payload"->>'reference' = $1`,
      [reference]
    );
    // The retail price only: no fee, no settlement figure, no agent.
    expect(events.rows).toEqual([
      {
        aggregateId: buyer,
        payload: {
          reference,
          priceUsd: 20,
          durationDays: 30,
          expiresAt: expiresAt.toISOString(),
        },
      },
    ]);
    const prints = await prisma.remittanceSlipFingerprint.findMany({
      where: { orderId: row.id },
    });
    expect(prints.map((p) => p.verdictLabel)).toEqual(['CONFIRMED_GENUINE']);
    const queue = await prisma.remittanceCountryQueue.findUniqueOrThrow({
      where: { countryCode: code },
    });
    expect(Number(queue.totalConfirmedVolumeUsd)).toBe(20);
    const [agentRow] = await agentRows([agent]);
    expect(Number(agentRow!.completedVolumeUsd30d)).toBe(20);
    await assertBooksBalance(agents);
  });

  it('settles exactly once when the confirm arrives twice at the same moment', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    for (let round = 0; round < 5; round += 1) {
      const { buyer, reference, agent, row } = await proved(code, agents);
      const before = Date.now();

      const outcomes = await Promise.all([
        codeOf(reviews.confirm(asAgent(agent), reference)),
        codeOf(reviews.confirm(asAgent(agent), reference)),
      ]);

      expect(outcomes.sort()).toEqual(['REMITTANCE_ALREADY_SETTLED', 'ok']);
      expect(await ledgerCount(row.id, 'ORDER_SETTLE_DEBIT')).toBe(1);
      expect(await prisma.payment.count({ where: { userId: buyer } })).toBe(1);
      // One pass, not two.
      const sub = await subscriptionOf(buyer);
      const days = (sub!.expiresAt!.getTime() - before) / DAY_MS;
      expect(days).toBeGreaterThan(29.9);
      expect(days).toBeLessThan(30.1);
    }
    await assertBooksBalance(agents);
  });

  it('keeps both periods when a reseller code is redeemed at the same moment', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    // The order of lib/reseller/redeem.ts: lock the user, read the plan, refuse a running
    // remittance pass (it is another prepaid plan), else stack the code's days.
    const redeem = (userId: string) =>
      service.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
        const sub = await tx.subscription.findUnique({ where: { userId } });
        if (sub?.billingProvider === 'REMITTANCE_AGENT') return 'refused';
        // Between its read and its write, so that the confirm arrives in the middle.
        await new Promise((resolve) => setTimeout(resolve, 300));
        await tx.subscription.update({
          where: { userId },
          data: {
            billingProvider: 'RESELLER_CODE',
            expiresAt: stackedExpiry(currentExpiryOf(sub), 30, Date.now()),
          },
        });
        return 'redeemed';
      });

    const deadlocksBefore = await deadlockCount();
    const { state, client } = counting();
    const counted = new RemittanceReviewService(client, new OutboxService());

    for (let round = 0; round < 6; round += 1) {
      const buyer = await makeUser('buyer');
      const resellerEnd = new Date(Date.now() + 20 * DAY_MS);
      await hold(buyer, {
        userId: buyer,
        status: 'ACTIVE',
        amountUsd: 20,
        billingProvider: 'RESELLER_CODE',
        expiresAt: resellerEnd,
      });
      // A running reseller pass does not refuse an order: the pass stacks on it.
      const { reference, agent } = await proved(code, agents, { buyer });

      // Even rounds the redemption starts first, odd rounds the confirm does.
      const after = <T>(ms: number, work: () => Promise<T>): Promise<T> =>
        new Promise((resolve) => setTimeout(resolve, ms)).then(work);
      const [, redeemed] = await Promise.all([
        after(round % 2 === 0 ? 50 : 0, () =>
          counted.confirm(asAgent(agent), reference)
        ),
        after(round % 2 === 0 ? 0 : 50, () => redeem(buyer)),
      ]);

      const sub = await subscriptionOf(buyer);
      const kept = redeemed === 'redeemed' ? 60 : 30;
      expect(sub!.billingProvider).toBe('REMITTANCE_AGENT');
      expect(sub!.expiresAt!.getTime()).toBe(
        resellerEnd.getTime() + kept * DAY_MS
      );
    }
    // The confirm waits for the customer's lock instead of colliding with the redemption: one
    // transaction each, no retry and no deadlock.
    expect(state.started).toBe(6);
    expect(await deadlockCount()).toBe(deadlocksBefore);
    await assertBooksBalance(agents);
  });

  it('turns a confirm into a dispute when a card plan appeared while the ticket was open', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const { buyer, reference, agent, row } = await proved(code, agents);
    await hold(buyer, {
      userId: buyer,
      status: 'ACTIVE',
      amountUsd: 29,
      stripeSubscriptionId: `sub_live_${RUN}_${reference}`,
    });

    await expect(
      reviews.confirm(asAgent(agent), reference)
    ).resolves.toMatchObject({ status: 'DISPUTED', diverted: true });

    expect(await orderByReference(reference)).toMatchObject({
      status: 'DISPUTED',
      reserveState: 'HELD',
    });
    expect(await ledgerCount(row.id, 'ORDER_SETTLE_DEBIT')).toBe(0);
    expect(await prisma.payment.count({ where: { userId: buyer } })).toBe(0);
    await expect(subscriptionOf(buyer)).resolves.toMatchObject({
      billingProvider: null,
      expiresAt: null,
    });
    const admin = await makeUser('admin');
    const decision = { action: 'confirm' as const, reason: 'checked' };
    await expect(
      codeOf(reviews.adminConfirm(admin, reference, decision))
    ).resolves.toBe('REMITTANCE_OTHER_PLAN_ACTIVE');
  });

  it('blocks the agent on a HIGH-risk proof and lets an administrator decide', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const flags = {
      softwareTag: null,
      producer: null,
      creator: null,
      editorTag: false,
      declaredBeforeOrder: false,
    };
    const edited = await proved(code, agents, {
      over: { metadataFlags: { ...flags, editorTag: true } },
    });
    const early = await proved(code, agents, {
      over: { metadataFlags: { ...flags, declaredBeforeOrder: true } },
    });
    for (const { reference } of [edited, early]) {
      const row = await orderRow(reference);
      expect(row.proofs[0]!.riskTier).toBe('HIGH');
    }

    await expect(
      codeOf(reviews.confirm(asAgent(edited.agent), edited.reference))
    ).resolves.toBe('REMITTANCE_HIGH_RISK');
    await expect(orderByReference(edited.reference)).resolves.toMatchObject({
      status: 'UNDER_REVIEW',
      reserveState: 'HELD',
    });

    const decision = { action: 'confirm' as const, reason: 'bank proof seen' };
    await expect(
      codeOf(
        reviews.adminConfirm(edited.agent.userId, edited.reference, decision)
      )
    ).resolves.toBe('REMITTANCE_SELF_APPROVAL');
    const admin = await makeUser('admin');
    await expect(
      reviews.adminConfirm(admin, edited.reference, decision)
    ).resolves.toMatchObject({ status: 'CONFIRMED' });
    await expect(orderByReference(edited.reference)).resolves.toMatchObject({
      confirmedByType: 'ADMIN_CONFIRM',
      confirmedById: admin,
    });
    await assertBooksBalance(agents);
  });

  it("gives back the float and exactly the order's queue change when an admin rejects", async () => {
    const { code, agents } = await makeCountry();
    // A queue that is not empty, so that a reversal to zero would not pass.
    await proved(code, agents);
    const walletsBefore = await Promise.all(agents.map(wallet));
    const deficitsBefore = await deficits(agents);
    const { buyer, reference, agent, row } = await proved(code, agents);
    expect(await deficits(agents)).not.toEqual(deficitsBefore);

    await expect(
      reviews.reject(asAgent(agent), reference, {
        reasonCode: 'NOT_RECEIVED',
      })
    ).resolves.toMatchObject({ status: 'DISPUTED' });
    await expect(orderByReference(reference)).resolves.toMatchObject({
      status: 'DISPUTED',
      reserveState: 'HELD',
    });
    // The agent cannot let their own float go.
    await expect(
      codeOf(reviews.confirm(asAgent(agent), reference))
    ).resolves.toBe('REMITTANCE_ORDER_STATUS_CONFLICT');

    const admin = await makeUser('admin');
    await reviews.adminReject(admin, reference, {
      action: 'reject',
      reason: 'no such transfer',
      fraud: true,
    });

    await expect(orderByReference(reference)).resolves.toMatchObject({
      status: 'REJECTED',
      reserveState: 'RELEASED',
    });
    expect(await Promise.all(agents.map(wallet))).toEqual(walletsBefore);
    expect(await deficits(agents)).toEqual(deficitsBefore);
    expect(await ledgerCount(row.id, 'ORDER_RELEASE_TTL')).toBe(2);
    const [dispute] = await prisma.remittanceDisputeAppeal.findMany({
      where: { orderId: row.id },
    });
    expect(dispute).toMatchObject({
      status: 'APPROVED',
      resolvedByAdminId: admin,
    });
    const [print] = await prisma.remittanceSlipFingerprint.findMany({
      where: { orderId: row.id },
    });
    expect(print!.verdictLabel).toBe('CONFIRMED_FAKE');
    expect(await prisma.payment.count({ where: { userId: buyer } })).toBe(0);
    await assertBooksBalance(agents);
  });

  it('lets an admin only reject a late proof, and moves no money', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const [buyer] = await buyers(1);
    const { reference } = await order(buyer!, code);
    const row = await orderByReference(reference);
    const claims = await upload(buyer!, reference, { purpose: 'LATE_PROOF' });
    await expire(reference);
    await proofs.attach(
      buyer!,
      reference,
      claims,
      new Date(row.paymentExpiresAt.getTime() + HOUR_MS)
    );
    const before = await wallet(agents[0]!);
    const admin = await makeUser('admin');

    await expect(
      codeOf(reviews.confirm(asAgent(agents[0]!), reference))
    ).resolves.toBe('REMITTANCE_ORDER_STATUS_CONFLICT');
    await expect(
      codeOf(
        reviews.adminConfirm(admin, reference, {
          action: 'confirm',
          reason: 'x',
        })
      )
    ).resolves.toBe('REMITTANCE_ORDER_STATUS_CONFLICT');
    await expect(
      reviews.adminReject(admin, reference, {
        action: 'reject',
        reason: 'not received',
      })
    ).resolves.toMatchObject({ status: 'REJECTED' });

    expect(await wallet(agents[0]!)).toEqual(before);
    await assertBooksBalance(agents);
  });

  it('holds the float while a slow transfer clears, and disputes a wrong amount', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const slow = await proved(code, agents);
    const other = (await makeCountry({ agents: 1 })).agents[0]!;
    await expect(
      codeOf(reviews.confirm(asAgent(other), slow.reference))
    ).resolves.toBe('NOT_FOUND');

    await reviews.pendingClearing(asAgent(slow.agent), slow.reference, {
      hours: 48,
    });
    await expect(orderByReference(slow.reference)).resolves.toMatchObject({
      status: 'PENDING_CLEARING',
      reserveState: 'HELD',
    });
    await expect(
      codeOf(
        reviews.pendingClearing(asAgent(slow.agent), slow.reference, {
          hours: 24,
        })
      )
    ).resolves.toBe('REMITTANCE_ORDER_STATUS_CONFLICT');
    await expect(
      reviews.confirm(asAgent(slow.agent), slow.reference)
    ).resolves.toMatchObject({ status: 'CONFIRMED' });

    const short = await proved(code, agents);
    await expect(
      codeOf(
        reviews.amountMismatch(asAgent(short.agent), short.reference, {
          actualReceivedLocal: short.row.localAmountQuoted.toString(),
        })
      )
    ).resolves.toBe('REMITTANCE_AMOUNT_MATCHES');
    await reviews.amountMismatch(asAgent(short.agent), short.reference, {
      actualReceivedLocal: '1000.00',
    });
    await expect(orderByReference(short.reference)).resolves.toMatchObject({
      status: 'DISPUTED',
      reserveState: 'HELD',
      actualReceivedLocal: new Prisma.Decimal('1000'),
    });
    // The admin accepts it: the customer's payment is recorded as what really arrived.
    await reviews.adminConfirm(await makeUser('admin'), short.reference, {
      action: 'confirm',
      reason: 'top-up received separately',
    });
    const payment = await prisma.payment.findUniqueOrThrow({
      where: { providerPaymentId: short.reference },
    });
    expect(Number(payment.amount)).toBe(1000);
    await assertBooksBalance(agents);
  });

  it('lists what waits for an administrator, and answers the desk reads', async () => {
    const { code, agents } = await makeCountry({ agents: 1 });
    const adminOrders = new RemittanceAdminOrdersService(service);
    const { buyer, reference, agent } = await proved(code, agents);
    const quiet = await proved(code, agents);
    await reviews.reject(asAgent(agent), reference, {
      reasonCode: 'SUSPECTED_FAKE',
      notes: 'wrong layout',
    });

    const waiting = (await adminOrders.list('attention')).orders.filter(
      (o) => o.countryCode === code
    );
    // An order the agent can still answer is not the administrator's yet.
    expect(waiting.map((o) => o.reference)).toEqual([reference]);
    expect(waiting[0]).toMatchObject({
      status: 'DISPUTED',
      customerEmail: `${buyer}@example.com`,
      agent: { id: agent.id },
      proof: { hasFile: true, riskTier: null },
    });
    // Newest first; the open view is the oldest 200.
    const open = (await adminOrders.list('all')).orders.map((o) => o.reference);
    expect(open).toEqual(expect.arrayContaining([reference, quiet.reference]));
    expect(await adminOrders.detail(reference)).toMatchObject({
      disputes: [
        {
          kind: 'PAYMENT_DISPUTE',
          reasonCode: 'SUSPECTED_FAKE',
          notes: 'wrong layout',
          status: 'OPEN',
        },
      ],
      history: [{ action: 'ORDER_DISPUTED', actorRole: 'AGENT' }],
    });

    expect(await desk.railAccounts(agent.id)).toMatchObject({
      accounts: [{ displayLabelMasked: '••••0000', status: 'ACTIVE' }],
      railCodes: [],
    });
    expect(await desk.funding(agent.id)).toEqual({
      rails: ['USDT'],
      minTopupUsd: '100',
      // No treasury address is set on this database.
      tronAddress: null,
      wiseInstructions: null,
      topups: [],
      withdrawals: [],
    });
  });
});
