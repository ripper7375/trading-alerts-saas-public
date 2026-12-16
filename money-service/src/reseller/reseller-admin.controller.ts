/**
 * Reseller admin Step-Up endpoints (Milestone 3, design 7.1, H-09).
 *
 *   POST /v1/reseller/settlements/:settlementId/confirm
 *   POST /v1/reseller/settlements/:settlementId/refund
 *   POST /v1/reseller/contracts/:contractId/terminate-breach
 *   POST /v1/reseller/resellers/:id/payout-details/reveal
 *
 * Each runs behind JwtAuthGuard + AdminGuard + StepUpGuard (`money-service:payout-approval`, one
 * token, one call). The monolith (`app/api/admin/resellers/**`) validates the body first and
 * forwards with `X-Payout-Step-Up`; it has NO local fallback. The bodies are validated again here
 * (this service never trusts its caller). A spent token is not refunded when the body is refused:
 * the admin steps up again (see StepUpGuard).
 */

import {
  BadRequestException,
  Body,
  Controller,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { z } from 'zod';

import { AdminGuard } from '../admin/admin.guard';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_APPROVAL,
  RequireStepUp,
  StepUpGuard,
} from '../auth/step-up.guard';
import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';

import { ResellerAdminService } from './reseller-admin.service';
import { REFUND_REASONS } from './reseller.constants';

/** A USD amount with at most 2 decimals, as a JSON number. */
const usdAmount = z
  .number()
  .finite()
  .positive()
  .max(1_000_000)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, {
    message: 'At most 2 decimals',
  });

export const confirmBodySchema = z
  .object({
    expectedUnitPriceUsd: usdAmount,
    amountReceivedUsd: usdAmount,
    paidAt: z.coerce.date(),
    receivedCurrency: z
      .string()
      .trim()
      .regex(/^[A-Z]{3}$/, 'ISO-4217 code'),
  })
  .strict();

export const refundBodySchema = z
  .object({
    reason: z.enum(REFUND_REASONS),
    refundNotes: z.string().trim().min(1).max(2000),
  })
  .strict();

export const terminateBreachBodySchema = z
  .object({
    reason: z.string().trim().min(10).max(2000),
    revokeUnredeemedActive: z.boolean().default(false),
  })
  .strict();

function parseBody<T>(
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  body: unknown
): T {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new BadRequestException({
      error: 'Invalid request body',
      code: 'INVALID_INPUT',
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
  }
  return parsed.data;
}

@Controller('reseller')
@UseGuards(JwtAuthGuard, AdminGuard)
export class ResellerAdminController {
  constructor(private readonly service: ResellerAdminService) {}

  @Post('settlements/:settlementId/confirm')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  @UseInterceptors(IdempotencyInterceptor)
  confirm(
    @Param('settlementId') settlementId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const input = parseBody(confirmBodySchema, body);
    const now = Date.now();
    if (input.paidAt.getTime() > now + 5 * 60_000) {
      throw new BadRequestException({
        error: 'paidAt cannot be in the future',
        code: 'INVALID_INPUT',
      });
    }
    return this.service.confirmSettlement({
      settlementId,
      adminId: request.user.id,
      ...input,
    });
  }

  @Post('settlements/:settlementId/refund')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  refund(
    @Param('settlementId') settlementId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const input = parseBody(refundBodySchema, body);
    return this.service.refundSettlement({
      settlementId,
      adminId: request.user.id,
      ...input,
    });
  }

  @Post('contracts/:contractId/terminate-breach')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  terminateBreach(
    @Param('contractId') contractId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const input = parseBody(terminateBreachBodySchema, body);
    return this.service.terminateForBreach({
      contractId,
      adminId: request.user.id,
      ...input,
    });
  }

  @Post('resellers/:id/payout-details/reveal')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  // No IdempotencyInterceptor on purpose: it would cache the plaintext response in Redis.
  reveal(@Param('id') id: string, @Req() request: AuthenticatedRequest) {
    return this.service.revealPayoutDetails({
      resellerId: id,
      adminId: request.user.id,
    });
  }
}
