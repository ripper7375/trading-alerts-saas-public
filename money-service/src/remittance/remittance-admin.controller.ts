/**
 * The admin side of the Remittance Agent (Milestones 3 and 4c): `/v1/remittance/admin/*`.
 *
 * Every route is for an ADMIN with a second-factor session (JwtAuthGuard, AdminGuard), and every
 * route that changes something or shows an account number also needs a fresh, one-use
 * `money-service:remittance-admin` step-up token. Money routes are idempotent on
 * `Idempotency-Key`; no idempotent route returns a decrypted value (its answer is kept in Redis).
 */

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';

import { AdminGuard } from '../admin/admin.guard';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN,
  RequireStepUp,
  StepUpGuard,
} from '../auth/step-up.guard';
import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';

import { RemittanceAdminOrdersService } from './remittance-admin-orders.service';
import { RemittanceAgentService } from './remittance-agent.service';
import { requireIdempotencyKey } from './remittance-common';
import { RemittanceReviewService } from './remittance-review.service';
import { RemittanceConfigAdminService } from './remittance-config-admin.service';
import { RemittanceTopupService } from './remittance-topup.service';
import { RemittanceTreasuryService } from './remittance-treasury.service';
import { RemittanceWithdrawalService } from './remittance-withdrawal.service';
import {
  adminDecisionSchema,
  agentCreateSchema,
  agentStatusSchema,
  countryPatchSchema,
  creditReviewSchema,
  parseBody,
  railAccountAdminSchema,
  reasonSchema,
  settingsPatchSchema,
  topupConfirmSchema,
  treasuryImportSchema,
  withdrawalMarkPaidSchema,
} from './remittance.schemas';

@Controller('remittance/admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class RemittanceAdminController {
  constructor(
    private readonly config: RemittanceConfigAdminService,
    private readonly agents: RemittanceAgentService,
    private readonly topups: RemittanceTopupService,
    private readonly withdrawals: RemittanceWithdrawalService,
    private readonly treasury: RemittanceTreasuryService,
    private readonly orders: RemittanceAdminOrdersService,
    private readonly review: RemittanceReviewService
  ) {}

  // ─── Orders ──────────────────────────────────────────────────────────────────

  @Get('orders')
  listOrders(@Query('view') view?: string) {
    return this.orders.list(view);
  }

  @Get('orders/:reference')
  order(@Param('reference') reference: string) {
    return this.orders.detail(reference);
  }

  @Post('orders/:reference/resolve')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  @UseInterceptors(IdempotencyInterceptor)
  resolveOrder(
    @Param('reference') reference: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    requireIdempotencyKey(request);
    const decision = parseBody(adminDecisionSchema, body);
    return decision.action === 'confirm'
      ? this.review.adminConfirm(request.user.id, reference, decision)
      : this.review.adminReject(request.user.id, reference, decision);
  }

  // ─── Settings and countries ──────────────────────────────────────────────────

  @Get('config')
  view() {
    return this.config.view();
  }

  @Patch('config')
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  updateSettings(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return this.config.updateSettings(
      request.user.id,
      parseBody(settingsPatchSchema, body)
    );
  }

  @Patch('countries/:code')
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  upsertCountry(
    @Param('code') code: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    return this.config.upsertCountry(
      request.user.id,
      code,
      parseBody(countryPatchSchema, body)
    );
  }

  // ─── Agents ──────────────────────────────────────────────────────────────────

  @Get('agents')
  listAgents() {
    return this.agents.list();
  }

  @Get('agents/:agentId')
  agent(@Param('agentId') agentId: string) {
    return this.agents.detail(agentId);
  }

  @Post('agents')
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  createAgent(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return this.agents.create(
      request.user.id,
      parseBody(agentCreateSchema, body)
    );
  }

  @Post('agents/:agentId/credit-review')
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  creditReview(
    @Param('agentId') agentId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    return this.agents.recordCreditReview(
      request.user.id,
      agentId,
      parseBody(creditReviewSchema, body)
    );
  }

  @Post('agents/:agentId/status')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  agentStatus(
    @Param('agentId') agentId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    return this.agents.changeStatus(
      request.user.id,
      agentId,
      parseBody(agentStatusSchema, body)
    );
  }

  @Post('agents/:agentId/rail-accounts/:railAccountId')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  railAccount(
    @Param('agentId') agentId: string,
    @Param('railAccountId') railAccountId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    return this.agents.adminRailAccountAction(
      request.user.id,
      agentId,
      railAccountId,
      parseBody(railAccountAdminSchema, body)
    );
  }

  // ─── Top-ups ─────────────────────────────────────────────────────────────────

  @Get('topups')
  listTopups(@Query('status') status?: string) {
    return this.topups.list(status);
  }

  @Post('topups/:topupId/confirm')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  @UseInterceptors(IdempotencyInterceptor)
  confirmTopup(
    @Param('topupId') topupId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    return this.topups.confirm(
      request.user.id,
      topupId,
      parseBody(topupConfirmSchema, body)
    );
  }

  @Post('topups/:topupId/reject')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  rejectTopup(
    @Param('topupId') topupId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const { reason } = parseBody(reasonSchema, body);
    return this.topups.reject(request.user.id, topupId, reason);
  }

  // ─── Withdrawals ─────────────────────────────────────────────────────────────

  @Get('withdrawals')
  listWithdrawals(@Query('status') status?: string) {
    return this.withdrawals.list(status);
  }

  @Post('withdrawals/:withdrawalId/approve')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  @UseInterceptors(IdempotencyInterceptor)
  approveWithdrawal(
    @Param('withdrawalId') withdrawalId: string,
    @Req() request: AuthenticatedRequest
  ) {
    return this.withdrawals.approve(request.user.id, withdrawalId);
  }

  @Post('withdrawals/:withdrawalId/mark-paid')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  @UseInterceptors(IdempotencyInterceptor)
  markWithdrawalPaid(
    @Param('withdrawalId') withdrawalId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    return this.withdrawals.markPaid(
      request.user.id,
      withdrawalId,
      parseBody(withdrawalMarkPaidSchema, body)
    );
  }

  @Post('withdrawals/:withdrawalId/reject')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  @UseInterceptors(IdempotencyInterceptor)
  rejectWithdrawal(
    @Param('withdrawalId') withdrawalId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const { reason } = parseBody(reasonSchema, body);
    return this.withdrawals.reject(request.user.id, withdrawalId, reason);
  }

  /** Not idempotent on purpose: the decrypted destination is never cached. */
  @Post('withdrawals/:withdrawalId/reveal')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  revealDestination(
    @Param('withdrawalId') withdrawalId: string,
    @Body() body: unknown,
    @Req() request: AuthenticatedRequest
  ) {
    const { reason } = parseBody(reasonSchema, body);
    return this.withdrawals.reveal(request.user.id, withdrawalId, reason);
  }

  // ─── Treasury ────────────────────────────────────────────────────────────────

  @Post('treasury/import')
  @HttpCode(200)
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_ADMIN)
  @UseInterceptors(IdempotencyInterceptor)
  importTreasury(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    const { rows } = parseBody(treasuryImportSchema, body);
    return this.treasury.import(request.user.id, rows);
  }
}
