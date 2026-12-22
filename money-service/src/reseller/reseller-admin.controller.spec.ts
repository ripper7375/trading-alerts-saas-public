/**
 * ResellerAdminController (Milestones 3 and 4): the guard stack on every route, and the body checks.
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
  bonusBatchDecisionBodySchema,
  bonusDecisionBodySchema,
  confirmBodySchema,
  payoutWalletBodySchema,
  refundBodySchema,
  terminateBreachBodySchema,
} from './reseller-admin.controller';
import type { ResellerAdminService } from './reseller-admin.service';
import type { ResellerBonusService } from './reseller-bonus.service';

const proto = ResellerAdminController.prototype;
const ROUTES = [
  'confirm',
  'refund',
  'terminateBreach',
  'reveal',
  'setPayoutWallet',
  'decideBonusClaim',
  'batchDecideBonusClaims',
] as const;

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

  it('exposes exactly seven routes (an eighth must be added to this test on purpose)', () => {
    const routes = Object.getOwnPropertyNames(proto).filter(
      (n) => n !== 'constructor'
    );
    expect(routes.sort()).toEqual([...ROUTES].sort());
  });

  it('puts the idempotency interceptor on confirm and the bonus decision, never on the plaintext reveal or the wallet change', () => {
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, proto.confirm)).toEqual([
      IdempotencyInterceptor,
    ]);
    expect(
      Reflect.getMetadata(INTERCEPTORS_METADATA, proto.decideBonusClaim)
    ).toEqual([IdempotencyInterceptor]);
    expect(
      Reflect.getMetadata(INTERCEPTORS_METADATA, proto.batchDecideBonusClaims)
    ).toEqual([IdempotencyInterceptor]);
    expect(
      Reflect.getMetadata(INTERCEPTORS_METADATA, proto.reveal)
    ).toBeUndefined();
    expect(
      Reflect.getMetadata(INTERCEPTORS_METADATA, proto.setPayoutWallet)
    ).toBeUndefined();
  });

  it('declares the seven Nest paths', () => {
    const paths = ROUTES.map((r) => Reflect.getMetadata('path', proto[r]));
    expect(paths).toEqual([
      'settlements/:settlementId/confirm',
      'settlements/:settlementId/refund',
      'contracts/:contractId/terminate-breach',
      'resellers/:id/payout-details/reveal',
      'resellers/:id/payout-wallet',
      'bonus-claims/:claimId/decide',
      'bonus-claims/batch-decide',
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
    setPayoutWallet: jest.fn().mockResolvedValue({ ok: 6 }),
  };
  const bonus = {
    decideBonusClaim: jest.fn().mockResolvedValue({ ok: 5 }),
  };
  const controller = new ResellerAdminController(
    service as unknown as ResellerAdminService,
    bonus as unknown as ResellerBonusService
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

describe('the payout-wallet body (hardening 2026-12-21)', () => {
  const service = {
    setPayoutWallet: jest.fn().mockResolvedValue({ changed: true }),
  };
  const controller = new ResellerAdminController(
    service as unknown as ResellerAdminService,
    {} as unknown as ResellerBonusService
  );
  const req = { user: { id: 'admin-1' } } as never;
  const VALID = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
  const TYPO = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u';

  beforeEach(() => jest.clearAllMocks());

  it('passes a valid wallet to the service with the admin id from the token and the id from the path', () => {
    controller.setPayoutWallet('res-7', { payoutWalletTrc20: VALID }, req);
    expect(service.setPayoutWallet).toHaveBeenCalledWith({
      resellerId: 'res-7',
      adminId: 'admin-1',
      payoutWalletTrc20: VALID,
    });
  });

  it('trims the address, and reads an empty string or null as "clear the wallet"', () => {
    controller.setPayoutWallet('r', { payoutWalletTrc20: `  ${VALID} ` }, req);
    expect(service.setPayoutWallet).toHaveBeenLastCalledWith(
      expect.objectContaining({ payoutWalletTrc20: VALID })
    );
    controller.setPayoutWallet('r', { payoutWalletTrc20: '' }, req);
    expect(service.setPayoutWallet).toHaveBeenLastCalledWith(
      expect.objectContaining({ payoutWalletTrc20: null })
    );
    controller.setPayoutWallet('r', { payoutWalletTrc20: null }, req);
    expect(service.setPayoutWallet).toHaveBeenLastCalledWith(
      expect.objectContaining({ payoutWalletTrc20: null })
    );
  });

  it.each([
    [
      'a one-character typo (shape is fine, checksum is not)',
      { payoutWalletTrc20: TYPO },
    ],
    ['a shape-only string', { payoutWalletTrc20: `T${'a'.repeat(33)}` }],
    ['a missing key (an empty body must never clear the wallet)', {}],
    [
      'an unknown key',
      { payoutWalletTrc20: VALID, registeredTronWallet: VALID },
    ],
    ['a number', { payoutWalletTrc20: 5 }],
  ])('refuses %s and calls nothing', (_name, body) => {
    expect(payoutWalletBodySchema.safeParse(body).success).toBe(false);
    expect(() => controller.setPayoutWallet('r', body, req)).toThrow(
      BadRequestException
    );
    expect(() => controller.setPayoutWallet('r', undefined, req)).toThrow(
      BadRequestException
    );
    expect(service.setPayoutWallet).not.toHaveBeenCalled();
  });
});

describe('Milestone 6a bodies', () => {
  const pay = {
    action: 'PAY',
    payoutMethod: 'USDT_TRC20',
    paidAt: '2026-12-20T00:00:00.000Z',
  };

  it('takes a USDT payout only with a TXID, and lower-cases it', () => {
    const parsed = bonusDecisionBodySchema.safeParse({
      ...pay,
      payoutReference: 'AB'.repeat(32),
    });
    expect(parsed.success && parsed.data.payoutReference).toBe('ab'.repeat(32));
    expect(
      bonusDecisionBodySchema.safeParse({ ...pay, payoutReference: 'WISE-1' })
        .success
    ).toBe(false);
  });

  it('takes an optional positive THB value on confirm', () => {
    const body = {
      expectedUnitPriceUsd: 8,
      amountReceivedUsd: 24,
      paidAt: '2026-12-20T00:00:00.000Z',
      receivedCurrency: 'USD',
    };
    expect(
      confirmBodySchema.safeParse({ ...body, valueThb: 812.45 }).success
    ).toBe(true);
    expect(confirmBodySchema.safeParse({ ...body, valueThb: -1 }).success).toBe(
      false
    );
  });
});

describe('bonusDecisionBodySchema (Milestone 4)', () => {
  const approve = {
    action: 'APPROVE',
    verifiedOrganicViews: 25_000,
    targetGeoSharePct: 71.5,
    botCheckPassed: true,
  };
  const pay = {
    action: 'PAY',
    payoutMethod: 'WISE',
    payoutReference: 'WISE-123456',
    paidAt: new Date(Date.now() - 1000).toISOString(),
  };

  it('accepts a complete body for each of the four actions', () => {
    expect(bonusDecisionBodySchema.safeParse(approve).success).toBe(true);
    expect(bonusDecisionBodySchema.safeParse(pay).success).toBe(true);
    expect(
      bonusDecisionBodySchema.safeParse({ action: 'UNDER_REVIEW' }).success
    ).toBe(true);
    expect(
      bonusDecisionBodySchema.safeParse({
        action: 'REJECT',
        rejectReason: 'Screenshot shows paid views',
      }).success
    ).toBe(true);
  });

  it('lets APPROVE omit the geo share: the service requires it from the claim geo mode', () => {
    expect(
      bonusDecisionBodySchema.safeParse({
        ...approve,
        targetGeoSharePct: undefined,
      }).success
    ).toBe(true);
  });

  it.each([
    ['an unknown key', { ...approve, adminId: 'evil' }],
    ['an unknown action', { action: 'REFUND' }],
    ['APPROVE without views', { ...approve, verifiedOrganicViews: undefined }],
    [
      'APPROVE without the bot check',
      { ...approve, botCheckPassed: undefined },
    ],
    ['fractional views', { ...approve, verifiedOrganicViews: 1000.5 }],
    ['negative views', { ...approve, verifiedOrganicViews: -1 }],
    ['a geo share above 100', { ...approve, targetGeoSharePct: 100.01 }],
    ['a geo share with 3 decimals', { ...approve, targetGeoSharePct: 70.123 }],
    ['PAY without a method', { ...pay, payoutMethod: undefined }],
    ['PAY with a card method', { ...pay, payoutMethod: 'STRIPE' }],
    ['PAY without a reference', { ...pay, payoutReference: undefined }],
    ['PAY with a 2-character reference', { ...pay, payoutReference: 'ab' }],
    ['PAY without a date', { ...pay, paidAt: undefined }],
    ['PAY with a non-date', { ...pay, paidAt: 'yesterday-ish' }],
    ['REJECT without a reason', { action: 'REJECT' }],
    ['REJECT with a short reason', { action: 'REJECT', rejectReason: 'no' }],
  ])('rejects %s', (_name, body) => {
    expect(bonusDecisionBodySchema.safeParse(body).success).toBe(false);
  });
});

describe('ResellerAdminController.decideBonusClaim', () => {
  const bonus = {
    decideBonusClaim: jest.fn().mockResolvedValue({ ok: 5 }),
  };
  const controller = new ResellerAdminController(
    {} as unknown as ResellerAdminService,
    bonus as unknown as ResellerBonusService
  );
  const req = { user: { id: 'admin-1' } } as never;

  beforeEach(() => jest.clearAllMocks());

  it('takes the admin id from the token and the claim id from the path', async () => {
    await controller.decideBonusClaim(
      'claim-1',
      {
        action: 'APPROVE',
        verifiedOrganicViews: 12_000,
        targetGeoSharePct: 80,
        botCheckPassed: true,
      },
      req
    );
    expect(bonus.decideBonusClaim).toHaveBeenCalledWith({
      claimId: 'claim-1',
      adminId: 'admin-1',
      action: 'APPROVE',
      verifiedOrganicViews: 12_000,
      targetGeoSharePct: 80,
      botCheckPassed: true,
    });
  });

  it('refuses a body that names an admin, and a paidAt in the future', () => {
    expect(() =>
      controller.decideBonusClaim(
        'claim-1',
        { action: 'UNDER_REVIEW', adminId: 'evil' },
        req
      )
    ).toThrow(BadRequestException);
    expect(() =>
      controller.decideBonusClaim(
        'claim-1',
        {
          action: 'PAY',
          payoutMethod: 'SKRILL',
          payoutReference: 'SK-1234',
          paidAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
        req
      )
    ).toThrow(BadRequestException);
    expect(bonus.decideBonusClaim).not.toHaveBeenCalled();
  });
});

describe('bonusBatchDecisionBodySchema (View Bonus v2 M2)', () => {
  const row = {
    claimId: 'c1',
    expectedViews: 12_000,
    expectedTargetGeoSharePct: 72.5,
    expectedBotCheckPassed: true,
  };
  const ok = (body: unknown) =>
    bonusBatchDecisionBodySchema.safeParse(body).success;

  it('accepts APPROVE with 1 to 50 distinct claims', () => {
    expect(ok({ action: 'APPROVE', claims: [row] })).toBe(true);
    const fifty = Array.from({ length: 50 }, (_, i) => ({
      ...row,
      claimId: `c${i}`,
    }));
    expect(ok({ action: 'APPROVE', claims: fifty })).toBe(true);
    expect(
      ok({
        action: 'APPROVE',
        claims: [...fifty, { ...row, claimId: 'c51' }],
      })
    ).toBe(false);
    expect(ok({ action: 'APPROVE', claims: [] })).toBe(false);
  });

  it.each(['PAY', 'REJECT', 'UNDER_REVIEW', undefined])(
    'refuses the action %s: a batch can never pay',
    (action) => {
      expect(ok({ action, claims: [row] })).toBe(false);
    }
  );

  it('refuses a duplicate claim, a payout field and a missing expected value', () => {
    expect(ok({ action: 'APPROVE', claims: [row, row] })).toBe(false);
    expect(
      ok({ action: 'APPROVE', claims: [row], payoutReference: 'X-123' })
    ).toBe(false);
    expect(
      ok({
        action: 'APPROVE',
        claims: [{ ...row, payoutReference: 'X-123' }],
      })
    ).toBe(false);
    const { expectedViews, ...noViews } = row;
    expect(expectedViews).toBe(12_000);
    expect(ok({ action: 'APPROVE', claims: [noViews] })).toBe(false);
    const { expectedBotCheckPassed, ...noBot } = row;
    expect(expectedBotCheckPassed).toBe(true);
    expect(ok({ action: 'APPROVE', claims: [noBot] })).toBe(false);
  });
});
