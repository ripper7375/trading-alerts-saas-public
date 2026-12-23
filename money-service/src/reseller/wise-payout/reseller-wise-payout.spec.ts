/**
 * View Bonus v2 M4, without a database (reseller-wise-payout.pg.spec.ts holds the behaviour that
 * needs one): the payout calendar, the feature flag, what guards the endpoints, the 72-hour hold
 * on a changed recipient, which transfers the reducer takes, and the SLA of a batch.
 */

import { GUARDS_METADATA } from '@nestjs/common/constants';

import { AdminGuard } from '../../admin/admin.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_APPROVAL,
  PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT,
  STEP_UP_AUDIENCE_METADATA,
  StepUpGuard,
} from '../../auth/step-up.guard';

import { payoutDeadlineForPeriod, payoutPeriodFor } from './payout-period';
import { ResellerPayoutBatchesController } from './reseller-payout-batches.controller';
import { ResellerWisePayoutEnabledGuard } from './reseller-wise-payout.guard';
import { ResellerWiseRecipientController } from './reseller-wise-recipient.controller';
import { ResellerWiseRecipientService } from './reseller-wise-recipient.service';
import { ResellerWiseReducer } from './reseller-wise.reducer';

const previousFlag = process.env['RESELLER_WISE_PAYOUT_ENABLED'];
afterAll(() => {
  if (previousFlag === undefined) {
    delete process.env['RESELLER_WISE_PAYOUT_ENABLED'];
  } else {
    process.env['RESELLER_WISE_PAYOUT_ENABLED'] = previousFlag;
  }
});

describe('the payout calendar', () => {
  it('a run belongs to the month that just ended, across the year boundary', () => {
    expect(payoutPeriodFor(new Date('2027-01-05T02:00:00Z'))).toEqual({
      cutoff: new Date('2027-01-01T00:00:00Z'),
      periodKey: '2026-12',
    });
    expect(payoutPeriodFor(new Date('2027-03-31T23:59:59Z')).periodKey).toBe(
      '2027-02'
    );
  });

  it('a batch is due on the 10th of the following month', () => {
    expect(payoutDeadlineForPeriod('2026-12').toISOString()).toBe(
      '2027-01-10T23:59:59.000Z'
    );
  });
});

describe('the feature flag', () => {
  it.each([undefined, '', 'false', 'TRUE', '1'])(
    'is off for %p: every endpoint answers 404',
    (value) => {
      if (value === undefined) {
        delete process.env['RESELLER_WISE_PAYOUT_ENABLED'];
      } else {
        process.env['RESELLER_WISE_PAYOUT_ENABLED'] = value;
      }
      expect(() => new ResellerWisePayoutEnabledGuard().canActivate()).toThrow(
        'Not Found'
      );
    }
  );

  it('is on only for "true"', () => {
    process.env['RESELLER_WISE_PAYOUT_ENABLED'] = 'true';
    expect(new ResellerWisePayoutEnabledGuard().canActivate()).toBe(true);
  });
});

const guardsOf = (target: unknown): unknown[] =>
  (Reflect.getMetadata(GUARDS_METADATA, target as object) as unknown[]) ?? [];
const audienceOf = (target: unknown): unknown =>
  Reflect.getMetadata(STEP_UP_AUDIENCE_METADATA, target as object);

describe('what guards the endpoints', () => {
  const batches = ResellerPayoutBatchesController.prototype;

  it('the batch console is admin-only and behind the flag', () => {
    expect(guardsOf(ResellerPayoutBatchesController)).toEqual([
      JwtAuthGuard,
      AdminGuard,
      ResellerWisePayoutEnabledGuard,
    ]);
  });

  it.each([
    ['prepare', batches.prepare],
    ['complete', batches.complete],
    ['markFunded', batches.markFunded],
    ['cancel', batches.cancel],
  ])('%s needs a fresh approval Step-Up', (_name, handler) => {
    expect(guardsOf(handler)).toEqual([StepUpGuard]);
    expect(audienceOf(handler)).toBe(PAYOUT_STEP_UP_AUDIENCE_APPROVAL);
  });

  it('saving a recipient needs the recipient Step-Up (password, plus 2FA when on)', () => {
    const create = ResellerWiseRecipientController.prototype.create;
    expect(guardsOf(create)).toEqual([StepUpGuard]);
    expect(audienceOf(create)).toBe(PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT);
  });
});

describe('a changed Wise recipient (review R7)', () => {
  const payload = (account: string) => ({
    currency: 'THB',
    type: 'thailand',
    profile: 1,
    accountHolderName: 'Test Creator',
    details: { accountNumber: account },
  });

  function arrange(existing: Record<string, unknown> | null) {
    const upsert = jest.fn(
      async (args: { create: Record<string, unknown> }) => ({
        ...args.create,
        status: 'ACTIVE',
        updatedAt: new Date(),
      })
    );
    const tx = {
      resellerWiseRecipient: {
        findUnique: jest.fn().mockResolvedValue(existing),
        upsert,
      },
    };
    const prisma = {
      $transaction: jest.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    };
    const api = { request: jest.fn().mockResolvedValue({ id: 99 }) };
    const outbox = { recordInTransaction: jest.fn() };
    const service = new ResellerWiseRecipientService(
      prisma as never,
      api as never,
      outbox as never
    );
    return { service, upsert, outbox, api };
  }

  const save = (service: ResellerWiseRecipientService) =>
    service.createOrReplace({
      resellerId: 'res-1',
      userId: 'user-1',
      payload: payload('1234567890'),
      recipientCountry: 'TH',
      legalType: 'PRIVATE',
    });

  it('starts the hold, tells the owner, and stores only the last 4 digits and a hash', async () => {
    const { service, upsert, outbox, api } = arrange(null);

    const summary = await save(service);

    expect(summary.payoutHoldUntil).not.toBeNull();
    expect(summary.accountTail).toBe('7890');
    expect(api.request).toHaveBeenCalledWith(
      '/v1/accounts?refund=false',
      expect.objectContaining({ redactBodyFields: ['details'] })
    );
    expect(JSON.stringify(upsert.mock.calls)).not.toContain('1234567890');
    expect(outbox.recordInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        eventType: 'PAYOUT_DETAILS_CHANGED',
        aggregateId: 'user-1',
        payload: expect.objectContaining({ accountKind: 'RESELLER' }),
      })
    );
  });

  it('does not restart the hold when the same destination is saved again', async () => {
    const first = arrange(null);
    await save(first.service);
    const stored = first.upsert.mock.calls[0]![0].create;
    const again = arrange({ ...stored, status: 'ACTIVE' });

    await save(again.service);

    const update = (
      again.upsert.mock.calls[0]![0] as unknown as {
        update: Record<string, unknown>;
      }
    ).update;
    expect(update).not.toHaveProperty('detailsChangedAt');
    expect(again.outbox.recordInTransaction).not.toHaveBeenCalled();
  });
});

describe('which transfers the reseller reducer takes', () => {
  const event = (eventType: string, data: Record<string, unknown>) =>
    ({ id: 'evt-1', eventType, payload: { data } }) as never;
  const stateChange = event('transfers#state-change', {
    resource: { id: 42 },
    current_state: 'processing',
    occurred_at: '2027-01-06T00:00:00Z',
  });

  const reducerWith = (affiliate: unknown, reseller: unknown) => {
    const prisma = {
      wiseTransfer: { findUnique: jest.fn().mockResolvedValue(affiliate) },
      resellerWiseTransfer: {
        findUnique: jest.fn().mockResolvedValue(reseller),
      },
      $transaction: jest.fn(),
    };
    return {
      prisma,
      reducer: new ResellerWiseReducer(prisma as never, {} as never),
    };
  };

  it('leaves an Affiliate transfer alone without reading the reseller table', async () => {
    const { reducer, prisma } = reducerWith({ id: 'wt-1' }, { id: 'rwt-1' });
    await expect(reducer.handle(stateChange)).resolves.toBe(false);
    expect(prisma.resellerWiseTransfer.findUnique).not.toHaveBeenCalled();
  });

  it('leaves an unknown transfer to the Affiliate side, which marks it not found', async () => {
    const { reducer } = reducerWith(null, null);
    await expect(reducer.handle(stateChange)).resolves.toBe(false);
  });

  it.each([
    event('balances#update', {}),
    event('transfers#state-change', {}),
    event('transfers#payout-failure', {}),
  ])('leaves other and malformed events alone', async (other) => {
    const { reducer, prisma } = reducerWith(null, { id: 'rwt-1' });
    await expect(reducer.handle(other)).resolves.toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
