/**
 * Milestone 5: body validation and guard wiring of POST /v1/reseller/stripe-checkout.
 */

import { GUARDS_METADATA } from '@nestjs/common/constants';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';

import {
  ResellerCheckoutController,
  stripeCheckoutBodySchema,
} from './reseller-checkout.controller';
import type { ResellerCheckoutService } from './reseller-checkout.service';

describe('ResellerCheckoutController', () => {
  const service = { createCheckout: jest.fn().mockResolvedValue({ ok: 1 }) };
  const controller = new ResellerCheckoutController(
    service as unknown as ResellerCheckoutService
  );
  const request = { user: { id: 'u_1', email: 'r@example.test' } } as never;

  beforeEach(() => service.createCheckout.mockClear());

  it('is guarded by JwtAuthGuard only (a reseller, not an admin, pays in)', () => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, ResellerCheckoutController)
    ).toEqual([JwtAuthGuard]);
  });

  it('passes the token user and the validated codes to the service, nothing from the body about who the reseller is', async () => {
    await controller.create({ codeIds: ['c1', 'c2'] }, request);

    expect(service.createCheckout).toHaveBeenCalledWith({
      userId: 'u_1',
      email: 'r@example.test',
      codeIds: ['c1', 'c2'],
    });
  });

  it.each([
    [{}],
    [{ codeIds: [] }],
    [{ codeIds: [''] }],
    [{ codeIds: ['c1'], resellerId: 'rs_other' }],
    [{ codeIds: ['c1'], successUrl: 'https://evil.test' }],
    [{ codeIds: Array.from({ length: 51 }, (_, i) => `c${i}`) }],
    [{ codeIds: 'c1' }],
  ])('refuses the body %j with 400', async (body) => {
    expect(() => controller.create(body, request)).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'INVALID_INPUT' }),
      })
    );
    expect(service.createCheckout).not.toHaveBeenCalled();
  });

  it('the schema is strict', () => {
    expect(
      stripeCheckoutBodySchema.safeParse({ codeIds: ['a'], x: 1 }).success
    ).toBe(false);
  });
});
