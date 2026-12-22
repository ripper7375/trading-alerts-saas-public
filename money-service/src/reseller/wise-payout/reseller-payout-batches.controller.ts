/**
 * The admin's monthly reseller payout batches (addendum §3.4).
 *
 *   GET  /v1/reseller/payout-batches
 *   GET  /v1/reseller/payout-batches/preview        who would be paid or held now (no write)
 *   GET  /v1/reseller/payout-batches/:batchId
 *   POST /v1/reseller/payout-batches/:batchId/prepare | complete | mark-funded | cancel
 *
 * Every mutation needs a fresh Step-Up token (audience `money-service:payout-approval`, one call
 * each). `prepare` and `complete` advance money and are refused while payouts are paused
 * (`DISBURSEMENTS_PAUSED`, shared with the Affiliate payouts, review R19); `mark-funded` and
 * `cancel` record or undo what already happened at the bank and stay available.
 */

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';

import { AdminGuard } from '../../admin/admin.guard';
import type { AuthenticatedRequest } from '../../auth/jwt-auth.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_APPROVAL,
  RequireStepUp,
  StepUpGuard,
} from '../../auth/step-up.guard';
import { DisbursementSettingsService } from '../../disbursement/disbursement-settings.service';

import { ResellerPayoutPlannerService } from './reseller-payout-planner.service';
import { ResellerWiseBatchService } from './reseller-wise-batch.service';
import { ResellerWisePayoutEnabledGuard } from './reseller-wise-payout.guard';

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

const markFundedBodySchema = z
  .object({
    fundedAt: z.coerce.date(),
    bankReference: z.string().max(255).optional(),
    note: z.string().max(1000).optional(),
  })
  .strict();

@Controller('reseller/payout-batches')
@UseGuards(JwtAuthGuard, AdminGuard, ResellerWisePayoutEnabledGuard)
export class ResellerPayoutBatchesController {
  constructor(
    private readonly batches: ResellerWiseBatchService,
    private readonly planner: ResellerPayoutPlannerService,
    private readonly settings: DisbursementSettingsService
  ) {}

  @Get()
  list(@Query() query: Record<string, string>) {
    const parsed = listQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException({ error: 'Invalid query parameters' });
    }
    return this.batches.list(parsed.data.page, parsed.data.pageSize);
  }

  @Get('preview')
  async preview() {
    const plan = await this.planner.plan();
    const handles = await this.batches.partnerHandles(
      [...plan.payouts, ...plan.held].map((p) => p.resellerId)
    );
    return {
      periodKey: plan.periodKey,
      cutoff: plan.cutoff.toISOString(),
      payouts: plan.payouts.map((p) => ({
        resellerId: p.resellerId,
        partnerHandle: handles.get(p.resellerId) ?? null,
        amountUsd: (p.amountCents / 100).toFixed(2),
        claimCount: p.claimIds.length,
        finalSweep: p.finalSweep,
      })),
      held: plan.held.map((h) => ({
        resellerId: h.resellerId,
        partnerHandle: handles.get(h.resellerId) ?? null,
        reason: h.reason,
        amountUsd: (h.amountCents / 100).toFixed(2),
        claimCount: h.claimCount,
      })),
    };
  }

  @Get(':batchId')
  get(@Param('batchId') batchId: string) {
    return this.batches.detail(batchId);
  }

  @Post(':batchId/prepare')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  async prepare(@Param('batchId') batchId: string) {
    await this.settings.assertPayoutsNotPaused();
    return this.batches.prepare(batchId);
  }

  @Post(':batchId/complete')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  async complete(
    @Param('batchId') batchId: string,
    @Req() request: AuthenticatedRequest
  ) {
    await this.settings.assertPayoutsNotPaused();
    return this.batches.complete(batchId, request.user.id);
  }

  @Post(':batchId/mark-funded')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  markFunded(
    @Param('batchId') batchId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const parsed = markFundedBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ error: 'Invalid request body' });
    }
    return this.batches.markFunded(batchId, {
      ...parsed.data,
      adminId: request.user.id,
    });
  }

  @Post(':batchId/cancel')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)
  cancel(
    @Param('batchId') batchId: string,
    @Req() request: AuthenticatedRequest
  ) {
    return this.batches.cancel(batchId, request.user.id);
  }
}
