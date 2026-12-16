/**
 * Reseller self-serve payment endpoint (Milestone 5, design 7.1, decision D8 / H-18).
 *
 *   POST /v1/reseller/stripe-checkout
 *
 * Behind `JwtAuthGuard` only: the caller is a reseller, not an admin, and no Step-Up applies (the
 * reseller pays money in; nothing is paid out). The reseller is derived from the JWT's user id and
 * NEVER from the body, which carries only the codes to pay for. The success and cancel URLs are
 * built here from `NEXTAUTH_URL`; the monolith route that forwards to this endpoint cannot
 * choose them (no open redirect).
 */

import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

import {
  ResellerCheckoutService,
  type ResellerCheckoutResult,
} from './reseller-checkout.service';
import { CHECKOUT_MAX_CODES } from './reseller.constants';

export const stripeCheckoutBodySchema = z
  .object({
    codeIds: z
      .array(z.string().trim().min(1).max(64))
      .min(1)
      .max(CHECKOUT_MAX_CODES),
  })
  .strict();

@Controller('reseller')
@UseGuards(JwtAuthGuard)
export class ResellerCheckoutController {
  constructor(private readonly checkout: ResellerCheckoutService) {}

  @Post('stripe-checkout')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  create(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ): Promise<ResellerCheckoutResult> {
    const parsed = stripeCheckoutBodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        error: 'Invalid request body',
        code: 'INVALID_INPUT',
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    return this.checkout.createCheckout({
      userId: request.user.id,
      email: request.user.email,
      codeIds: parsed.data.codeIds,
    });
  }
}
