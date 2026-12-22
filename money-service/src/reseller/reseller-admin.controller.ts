/**
 * Reseller admin Step-Up endpoints (Milestone 3, design 7.1, H-09).
 *
 *   POST /v1/reseller/settlements/:settlementId/confirm
 *   POST /v1/reseller/settlements/:settlementId/refund
 *   POST /v1/reseller/contracts/:contractId/terminate-breach
 *   POST /v1/reseller/resellers/:id/payout-details/reveal
 *   POST /v1/reseller/bonus-claims/:claimId/decide            (Milestone 4)
 *   POST /v1/reseller/bonus-claims/batch-decide               (View Bonus v2 M2, APPROVE only)
 *   POST /v1/reseller/resellers/:id/payout-wallet             (hardening 2026-12-21)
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
import { ResellerBonusService } from './reseller-bonus.service';
import {
  BONUS_BATCH_APPROVE_MAX,
  BONUS_PAYOUT_METHODS,
  REFUND_REASONS,
  USDT_TRC20_METHOD,
  USDT_TXID_PATTERN,
} from './reseller.constants';
import { isValidTronAddress } from './tron-address';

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
    /** The THB value of the sale, for the tax export. Recorded only. */
    valueThb: z
      .number()
      .finite()
      .positive()
      .max(9_999_999_999)
      .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-4, {
        message: 'At most 2 decimals',
      })
      .optional(),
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

/**
 * The View Bonus wallet change (hardening 2026-12-21). `''` or `null` clears the wallet, which is
 * stored as NULL; anything else must pass the Base58Check checksum. The key is required, so an
 * empty body cannot be read as "clear the wallet".
 */
export const payoutWalletBodySchema = z
  .object({
    payoutWalletTrc20: z
      .union([z.string(), z.null()])
      .transform((value) => (value === null ? '' : value.trim()))
      .refine((value) => value === '' || isValidTronAddress(value), {
        message: 'Not a valid TRC-20 address (checksum)',
      })
      .transform((value) => (value === '' ? null : value)),
  })
  .strict();

/** A percentage with at most 2 decimals, as a JSON number. */
const percent = z
  .number()
  .finite()
  .min(0)
  .max(100)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, {
    message: 'At most 2 decimals',
  });

const isoDate = z.string().trim().min(1).pipe(z.coerce.date());

/**
 * The View Bonus decision body (Milestone 4). `APPROVE` carries the reviewed numbers (the
 * target-country share only when the claim's geo mode asks for it); `PAY`
 * carries the payout details (the reviewed numbers are optional there and default to the stored
 * ones of an already approved claim); `REJECT` carries the reason. Strict: unknown keys are refused.
 */
export const bonusDecisionBodySchema = z
  .object({
    action: z.enum(['UNDER_REVIEW', 'APPROVE', 'PAY', 'REJECT']),
    verifiedOrganicViews: z.number().int().min(0).max(2_000_000_000).optional(),
    targetGeoSharePct: percent.optional(),
    botCheckPassed: z.boolean().optional(),
    payoutMethod: z.enum(BONUS_PAYOUT_METHODS).optional(),
    payoutReference: z.string().trim().min(3).max(120).optional(),
    paidAt: isoDate.optional(),
    rejectReason: z.string().trim().min(10).max(1000).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const need = (field: keyof typeof value) => {
      if (value[field] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: `${field} is required for ${value.action}`,
        });
      }
    };
    if (value.action === 'APPROVE') {
      need('verifiedOrganicViews');
      // targetGeoSharePct depends on the claim's stamped geo mode: ResellerBonusService
      // requires it for a VIEWS_AND_GEO claim
      need('botCheckPassed');
    }
    if (value.action === 'PAY') {
      need('payoutMethod');
      need('payoutReference');
      need('paidAt');
    }
    if (value.action === 'REJECT') need('rejectReason');
    if (
      value.payoutMethod === USDT_TRC20_METHOD &&
      value.payoutReference !== undefined &&
      !USDT_TXID_PATTERN.test(value.payoutReference)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['payoutReference'],
        message: 'For USDT the reference is the 64-hex TXID',
      });
    }
  })
  // one spelling per TXID, so the unique index refuses a second use
  .transform((value) =>
    value.payoutMethod === USDT_TRC20_METHOD && value.payoutReference
      ? { ...value, payoutReference: value.payoutReference.toLowerCase() }
      : value
  );

/**
 * The batch approval body (View Bonus v2 M2). The action is the literal `APPROVE`: a batch can
 * never pay. Each claim carries the values the admin reviewed. Strict, 1 to 50 distinct claims.
 */
export const bonusBatchDecisionBodySchema = z
  .object({
    action: z.literal('APPROVE'),
    claims: z
      .array(
        z
          .object({
            claimId: z.string().trim().min(1).max(64),
            expectedViews: z.number().int().min(0).max(2_000_000_000),
            expectedTargetGeoSharePct: percent.optional(),
            expectedBotCheckPassed: z.boolean(),
          })
          .strict()
      )
      .min(1)
      .max(BONUS_BATCH_APPROVE_MAX),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.claims.map((c) => c.claimId)).size === value.claims.length,
    { message: 'A claim is listed twice', path: ['claims'] }
  );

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
  constructor(
    private readonly service: ResellerAdminService,
    private readonly bonus: ResellerBonusService
  ) {}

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

  /**
   * Hardening 2026-12-21: change or clear the View Bonus wallet (`payoutWalletTrc20`) behind the
   * Step-Up. The address is checked for its Base58Check checksum here, whatever the monolith did.
   * No IdempotencyInterceptor: re-sending the stored value is already a no-op.
   */
  @Post('resellers/:id/payout-wallet')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  setPayoutWallet(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const input = parseBody(payoutWalletBodySchema, body);
    return this.service.setPayoutWallet({
      resellerId: id,
      adminId: request.user.id,
      payoutWalletTrc20: input.payoutWalletTrc20,
    });
  }

  /**
   * View Bonus v2 M2: approve up to 50 claims with ONE Step-Up token. APPROVE only, so nothing is
   * paid; a claim that moved since the admin saw it comes back in `skipped`.
   */
  @Post('bonus-claims/batch-decide')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  @UseInterceptors(IdempotencyInterceptor)
  batchDecideBonusClaims(
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const input = parseBody(bonusBatchDecisionBodySchema, body);
    return this.bonus.batchApproveBonusClaims({
      adminId: request.user.id,
      claims: input.claims,
    });
  }

  /**
   * Milestone 4: one Step-Up decision on a Day-30 View Bonus claim (design 5.3.C). Money is moved
   * only by `action: 'PAY'`, which records the Skrill / Wise payout reference.
   */
  @Post('bonus-claims/:claimId/decide')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  @UseInterceptors(IdempotencyInterceptor)
  decideBonusClaim(
    @Param('claimId') claimId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const input = parseBody(bonusDecisionBodySchema, body);
    if (input.paidAt && input.paidAt.getTime() > Date.now() + 5 * 60_000) {
      throw new BadRequestException({
        error: 'paidAt cannot be in the future',
        code: 'INVALID_INPUT',
      });
    }
    return this.bonus.decideBonusClaim({
      claimId,
      adminId: request.user.id,
      ...input,
    });
  }
}
