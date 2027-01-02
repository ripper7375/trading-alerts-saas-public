/**
 * @jest-environment node
 */

/**
 * The proof-retention query against a REAL PostgreSQL (Remittance Agent, Milestone 4c): which
 * stored proofs are old enough, decided and free of an open dispute. Only the object store is
 * replaced.
 *
 * SKIPPED unless both are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows (ids carry a random run id) and sets the
 *                        retention setting
 * Run like remittance-migration.pg.spec.ts beside it.
 */

import { randomBytes, randomUUID } from 'crypto';

jest.mock('server-only', () => ({}));
const mockDelete = jest.fn();
jest.mock('@/lib/storage/r2', () => ({
  deleteObject: (...a: unknown[]) => mockDelete(...a),
  remittanceStorageConfigured: () => true,
}));

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const suite = enabled ? describe : describe.skip;

const RUN = randomBytes(4).toString('hex');
const DAY_MS = 86_400_000;
const NOW = new Date();
const ago = (days: number): Date => new Date(NOW.getTime() - days * DAY_MS);

jest.setTimeout(60_000);

suite('proof retention on a real PostgreSQL', () => {
  type Web = typeof import('@/lib/db/prisma');
  type Job = typeof import('@/lib/remittance/proof-retention');
  let prisma: Web['prisma'];
  let job: Job;
  const country = `Q${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[randomBytes(1)[0]! % 26]}`;
  const keys: Record<string, string> = {};

  beforeAll(async () => {
    process.env['DATABASE_URL'] = `${URL}?sslmode=disable`;
    ({ prisma } = await import('@/lib/db/prisma'));
    job = await import('@/lib/remittance/proof-retention');

    await prisma.systemConfig.upsert({
      where: { key: 'remittance_proof_retention_days' },
      create: {
        key: 'remittance_proof_retention_days',
        value: '90',
        category: 'remittance',
      },
      update: { value: '90' },
    });
    await prisma.remittanceCountryConfig.upsert({
      where: { countryCode: country },
      update: {},
      create: {
        countryCode: country,
        enabled: false,
        currencyCode: 'PHP',
        fxRiskTier: 'TIER_1',
        fxBufferPct: '0',
        allowedSettlementRails: ['USDT'],
        maxDeficitCapUsd: '100',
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
    const agent = await prisma.remittanceAgent.create({
      data: {
        userId: `ret-agent-${RUN}`,
        agentHandle: `ret-${RUN}`,
        countryCode: country,
        legalName: 'Retention Agent',
        creditTier: 'A',
        staticScore: 90,
        dynamicScore: 90,
        timezone: 'UTC',
        operatingHoursJson: {},
        holidaysJson: [],
        maxConcurrentTickets: 10,
        hardCapPendingUsdt: '1000',
        replenishThresholdUsdt: '0',
        fairnessDeficitUsd: '0',
        completedVolumeUsd30d: '0',
        clawbackHoldDays: 14,
        agreementTemplateVersion: 'v1',
        agreementLang: 'en',
        railAccounts: {
          create: {
            countryCode: country,
            railCode: 'GCASH',
            bankOrWalletName: 'Wallet',
            holderNameLegal: 'Holder',
            accountIdentifierEncrypted: 'not-read',
            displayLabelMasked: '••••0000',
            usedTodayLocal: 0,
            usedMonthLocal: 0,
          },
        },
      },
      include: { railAccounts: true },
    });

    /** One order with a proof, moved to `outcome` as decided `days` ago. */
    const order = async (
      name: string,
      outcome: 'CONFIRMED' | 'REJECTED' | 'DISPUTED',
      days: number,
      openAppeal = false
    ) => {
      const row = await prisma.remittanceOrder.create({
        data: {
          reference: `RMT-${country}-${RUN}-${name}`,
          userId: `ret-${name}-${RUN}`,
          countryCode: country,
          entrySource: 'WEB',
          planType: 'MONTHLY',
          subscriptionDurationDays: 30,
          retailPriceUsd: '20',
          remittanceFeePctSnapshot: '15',
          agentSettlementDebitUsdt: '17',
          localCurrency: 'PHP',
          localAmountQuoted: '1130',
          fxRate: '56.5',
          fxAsOf: NOW,
          fxBufferPctSnapshot: '0',
          assignedAgentId: agent.id,
          assignedRailAccountId: agent.railAccounts[0]!.id,
          queueShareSnapshotJson: {},
          status: 'WAITING_PAYMENT',
          reserveState: 'HELD',
          paymentExpiresAt: ago(days),
          idempotencyKey: randomUUID(),
        },
      });
      keys[name] = `remittance-proofs/${RUN}/${name}.png`;
      await prisma.remittancePaymentProof.create({
        data: {
          orderId: row.id,
          uploaderUserId: row.userId,
          r2Key: keys[name],
          mimeType: 'image/png',
          byteSize: 1,
          sha256Hash: randomBytes(32).toString('hex'),
          countryCode: country,
          railCode: 'GCASH',
          referenceIdRaw: `${name}${RUN}`,
          referenceIdNormalized: `${name}${RUN}`.toUpperCase(),
          declaredPaidAt: ago(days),
          consentAt: ago(days),
        },
      });
      const move = (data: object) =>
        prisma.remittanceOrder.update({ where: { id: row.id }, data });
      await move({ status: 'UNDER_REVIEW' });
      if (outcome === 'CONFIRMED') {
        await move({
          status: 'CONFIRMED',
          reserveState: 'SETTLED',
          confirmedByType: 'AGENT',
          confirmedById: agent.userId,
          confirmedAt: ago(days),
        });
      } else {
        await move({ status: 'DISPUTED' });
        if (outcome === 'REJECTED') {
          await move({ status: 'REJECTED', reserveState: 'RELEASED' });
        }
      }
      await prisma.$executeRaw`
        UPDATE "RemittanceOrder" SET "updatedAt" = ${ago(days)} WHERE "id" = ${row.id}`;
      if (openAppeal) {
        await prisma.remittanceDisputeAppeal.create({
          data: {
            orderId: row.id,
            agentId: agent.id,
            raisedByRole: 'AGENT',
            kind: 'BANK_LIEN_CLAIM',
            reasonCode: 'OTHER',
          },
        });
      }
    };

    await order('OLDPAID', 'CONFIRMED', 100);
    await order('NEWPAID', 'CONFIRMED', 10);
    await order('APPEAL', 'CONFIRMED', 100, true);
    await order('OLDREJECT', 'REJECTED', 100);
    await order('OLDOPEN', 'DISPUTED', 100);
  });

  afterAll(async () => {
    await prisma?.systemConfig.deleteMany({
      where: { key: 'remittance_proof_retention_days' },
    });
    await prisma?.$disconnect();
  });

  it('deletes only old, decided proofs with nothing open, and keeps their rows', async () => {
    const result = await job.runProofRetention(NOW);

    expect(result).toMatchObject({ status: 'DONE', failed: 0 });
    const deleted = mockDelete.mock.calls
      .map((call) => call[0] as string)
      .filter((key) => key.includes(RUN))
      .sort();
    expect(deleted).toEqual([keys['OLDPAID'], keys['OLDREJECT']].sort());

    const rows = await prisma.remittancePaymentProof.findMany({
      where: { countryCode: country, referenceIdRaw: { endsWith: RUN } },
      select: { referenceIdRaw: true, r2Key: true, sha256Hash: true },
    });
    expect(rows).toHaveLength(5);
    const cleared = rows
      .filter((row) => row.r2Key === null)
      .map((row) => row.referenceIdRaw)
      .sort();
    expect(cleared).toEqual([`OLDPAID${RUN}`, `OLDREJECT${RUN}`]);
  });
});
