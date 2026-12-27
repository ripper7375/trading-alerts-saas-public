/**
 * The cancel release against a REAL PostgreSQL: `commissionId` is unique and
 * `WiseTransfer` restricts deletes, so only a database shows that a released
 * commission can enter another batch while the old rows stay. Wise is a
 * stand-in.
 *
 * SKIPPED unless both are set:
 *   CYCLE_PG_URL         postgres URL on localhost / 127.0.0.1 of a database
 *                        holding the whole migration history
 *   CYCLE_PG_ALLOW_WIPE  "yes" (it only INSERTS rows tagged with a random id)
 *
 * Run: npx jest --runInBand --testRegex 'wise-batch-cancel-release.pg.spec.ts$'
 */
import { randomBytes } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

import { CommissionAggregatorService } from '../../disbursement/commission-aggregator.service';
import { TransactionService } from '../../disbursement/transaction.service';
import type { PrismaService } from '../../prisma/prisma.service';
import { WiseBatchGroupService } from '../services/wise-batch-group.service';
import type { WiseApiClient } from '../wise-api.client';
import type { WiseConfig } from '../wise.config';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const suite = enabled ? describe : describe.skip;

suite('Wise batch cancel release (real PostgreSQL)', () => {
  const RUN = randomBytes(4).toString('hex');
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: URL }),
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('frees the commission for a new batch and keeps the old payout rows', async () => {
    const db = prisma as unknown as PrismaService;
    const user = await prisma.user.create({
      data: { email: `${RUN}@example.test` },
    });
    const affiliate = await prisma.affiliateProfile.create({
      data: {
        userId: user.id,
        fullName: 'Test Affiliate',
        country: 'TH',
        paymentMethod: 'WISE',
        paymentDetails: {},
        status: 'ACTIVE',
      },
    });
    const code = await prisma.affiliateCode.create({
      data: {
        code: `C-${RUN}`,
        affiliateProfileId: affiliate.id,
        discountPercent: 10,
        commissionPercent: 20,
        expiresAt: new Date('2030-01-01T00:00:00Z'),
      },
    });
    const commission = await prisma.commission.create({
      data: {
        affiliateProfileId: affiliate.id,
        affiliateCodeId: code.id,
        userId: user.id,
        grossRevenue: 100,
        discountAmount: 0,
        netRevenue: 100,
        commissionAmount: 100,
        status: 'APPROVED',
      },
    });
    const firstBatch = await prisma.paymentBatch.create({
      data: {
        batchNumber: `B1-${RUN}`,
        provider: 'WISE',
        status: 'PROCESSING',
      },
    });
    const transactions = new TransactionService(db);
    await transactions.createTransactionsForCommissions(
      firstBatch.id,
      [commission.id],
      'WISE'
    );
    const oldRow = await prisma.disbursementTransaction.findUniqueOrThrow({
      where: { commissionId: commission.id },
    });
    const group = await prisma.wiseBatchGroup.create({
      data: {
        paymentBatchId: firstBatch.id,
        wiseBatchGroupId: `wise-${RUN}`,
        wiseProfileId: '1',
        wiseVersion: 1,
        wiseName: firstBatch.batchNumber,
        sourceCurrency: 'USD',
        status: 'AWAITING_MANUAL_FUNDING',
      },
    });
    await prisma.wiseTransfer.create({
      data: {
        disbursementTransactionId: oldRow.id,
        wiseBatchGroupId: group.id,
        wiseTransferId: `t-${RUN}`,
        wiseQuoteId: 'quote',
        customerTransactionId: `ct-${RUN}`,
        sourceCurrency: 'USD',
        sourceValue: 100,
        targetCurrency: 'USD',
        targetValue: 100,
        rate: 1,
        feeBearer: 'SOURCE',
        currentState: 'incoming_payment_waiting',
      },
    });
    const wise = {
      request: async (_path: string, options: { method?: string } = {}) => ({
        id: group.wiseBatchGroupId,
        version: 2,
        status: options.method === 'PATCH' ? 'CANCELLED' : 'COMPLETED',
      }),
    } as unknown as WiseApiClient;
    const payable = async () =>
      (
        await new CommissionAggregatorService(
          db,
          {} as never
        ).getAggregatesByAffiliate(affiliate.id, 50)
      ).commissionIds;
    expect(await payable()).toEqual([]);

    await new WiseBatchGroupService(db, wise, {
      profileId: '1',
    } as WiseConfig).cancelBatch(group.id);

    expect(await payable()).toEqual([commission.id]);
    const secondBatch = await prisma.paymentBatch.create({
      data: { batchNumber: `B2-${RUN}`, provider: 'WISE' },
    });
    expect(
      await transactions.createTransactionsForCommissions(
        secondBatch.id,
        [commission.id],
        'WISE'
      )
    ).toBe(1);
    expect(
      await prisma.disbursementTransaction.findUniqueOrThrow({
        where: { id: oldRow.id },
      })
    ).toMatchObject({
      commissionId: null,
      releasedCommissionId: commission.id,
      status: 'CANCELLED',
    });
    expect(
      await prisma.wiseTransfer.count({
        where: { disbursementTransactionId: oldRow.id },
      })
    ).toBe(1);
  });
});
