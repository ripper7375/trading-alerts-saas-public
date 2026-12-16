/**
 * ResellerAdminController (Milestone 3): the guard stack on every route, and the body checks.
 * The metadata assertions are the "no route without a Step-Up" test: a new route added to this
 * controller without StepUpGuard + RequireStepUp fails here.
 */
import { BadRequestException } from '@nestjs/common';
import {
  GUARDS_METADATA,
  INTERCEPTORS_METADATA,
} from '@nestjs/common/constants';

import { AdminGuard } from '../admin/admin.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_APPROVAL,
  STEP_UP_AUDIENCE_METADATA,
  StepUpGuard,
} from '../auth/step-up.guard';
import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';

import {
  ResellerAdminController,
  confirmBodySchema,
  refundBodySchema,
  terminateBreachBodySchema,
} from './reseller-admin.controller';
import type { ResellerAdminService } from './reseller-admin.service';

const proto = ResellerAdminController.prototype;
const ROUTES = ['confirm', 'refund', 'terminateBreach', 'reveal'] as const;

describe('ResellerAdminController guards', () => {
  it('is JwtAuthGuard then AdminGuard at the class level', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, ResellerAdminController)
    ).toEqual([JwtAuthGuard, AdminGuard]);
  });

  it.each(ROUTES)(
    '%s requires StepUpGuard and the payout-approval audience',
    (route) => {
      expect(Reflect.getMetadata(GUARDS_METADATA, proto[route])).toEqual([
        StepUpGuard,
      ]);
      expect(Reflect.getMetadata(STEP_UP_AUDIENCE_METADATA, proto[route])).toBe(
        PAYOUT_STEP_UP_AUDIENCE_APPROVAL
      );
    }
  );

  it('exposes exactly four routes (a fifth must be added to this test on purpose)', () => {
    const routes = Object.getOwnPropertyNames(proto).filter(
      (n) => n !== 'constructor'
    );
    expect(routes.sort()).toEqual([...ROUTES].sort());
  });

  it('puts the idempotency interceptor on confirm only, never on the plaintext reveal', () => {
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, proto.confirm)).toEqual([
      IdempotencyInterceptor,
    ]);
    expect(
      Reflect.getMetadata(INTERCEPTORS_METADATA, proto.reveal)
    ).toBeUndefined();
  });

  it('declares the four Nest paths', () => {
    const paths = ROUTES.map((r) => Reflect.getMetadata('path', proto[r]));
    expect(paths).toEqual([
      'settlements/:settlementId/confirm',
      'settlements/:settlementId/refund',
      'contracts/:contractId/terminate-breach',
      'resellers/:id/payout-details/reveal',
    ]);
    expect(Reflect.getMetadata('path', ResellerAdminController)).toBe(
      'reseller'
    );
  });
});

describe('ResellerAdminController bodies', () => {
  const service = {
    confirmSettlement: jest.fn().mockResolvedValue({ ok: 1 }),
    refundSettlement: jest.fn().mockResolvedValue({ ok: 2 }),
    terminateForBreach: jest.fn().mockResolvedValue({ ok: 3 }),
    revealPayoutDetails: jest.fn().mockResolvedValue({ ok: 4 }),
  };
  const controller = new ResellerAdminController(
    service as unknown as ResellerAdminService
  );
  const req = { user: { id: 'admin-1' } } as never;
  const goodConfirm = {
    expectedUnitPriceUsd: 20,
    amountReceivedUsd: 100,
    paidAt: new Date(Date.now() - 1000).toISOString(),
    receivedCurrency: 'USD',
  };

  beforeEach(() => jest.clearAllMocks());

  it('passes a valid confirm to the service with the admin id from the token, never from the body', async () => {
    await controller.confirm('set-1', { ...goodConfirm }, req);
    expect(service.confirmSettlement).toHaveBeenCalledWith(
      expect.objectContaining({
        settlementId: 'set-1',
        adminId: 'admin-1',
        expectedUnitPriceUsd: 20,
        receivedCurrency: 'USD',
      })
    );
    expect(() =>
      controller.confirm('set-1', { ...goodConfirm, adminId: 'evil' }, req)
    ).toThrow(BadRequestException);
  });

  it.each([
    ['a missing field', { ...goodConfirm, amountReceivedUsd: undefined }],
    ['3 decimals', { ...goodConfirm, amountReceivedUsd: 100.005 }],
    ['a negative amount', { ...goodConfirm, amountReceivedUsd: -1 }],
    ['a lower-case currency', { ...goodConfirm, receivedCurrency: 'usd' }],
    ['a non-date paidAt', { ...goodConfirm, paidAt: 'yesterday-ish' }],
    ['a string amount', { ...goodConfirm, expectedUnitPriceUsd: '20' }],
  ])('rejects confirm with %s', (_n, body) => {
    expect(confirmBodySchema.safeParse(body).success).toBe(false);
  });

  it('refuses a paidAt in the future', () => {
    expect(() =>
      controller.confirm(
        'set-1',
        {
          ...goodConfirm,
          paidAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
        req
      )
    ).toThrow(BadRequestException);
  });

  it('accepts only the three refund reasons and a non-empty note', () => {
    for (const reason of ['TECHNICAL_DEFECT', 'FRAUD', 'ADMIN_ERROR']) {
      expect(
        refundBodySchema.safeParse({ reason, refundNotes: 'because' }).success
      ).toBe(true);
    }
    expect(
      refundBodySchema.safeParse({ reason: 'CHANGED_MIND', refundNotes: 'x' })
        .success
    ).toBe(false);
    expect(
      refundBodySchema.safeParse({ reason: 'FRAUD', refundNotes: '  ' }).success
    ).toBe(false);
  });

  it('needs a real reason for a breach and defaults the fraud override to false', () => {
    expect(
      terminateBreachBodySchema.safeParse({ reason: 'too short' }).success
    ).toBe(false);
    const parsed = terminateBreachBodySchema.parse({
      reason: 'Guaranteed profits in a video',
    });
    expect(parsed.revokeUnredeemedActive).toBe(false);
  });

  it('routes reveal with the id from the path', async () => {
    await controller.reveal('res-7', req);
    expect(service.revealPayoutDetails).toHaveBeenCalledWith({
      resellerId: 'res-7',
      adminId: 'admin-1',
    });
  });
});
