/**
 * The agent side of the Remittance Agent (Milestone 3): `/v1/remittance/agent/*`.
 *
 * Agents are ordinary users and NEVER pass AdminGuard: JwtAuthGuard then RemittanceAgentGuard
 * (active agent on an active account). Rail-account changes and withdrawal requests also need a
 * fresh, one-use `money-service:remittance-agent` step-up token, which the monolith mints only
 * after a TOTP code from an account with 2FA on. The agent id comes from the guard, never from
 * the request.
 */

import {
  Body,
  Controller,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT,
  RequireStepUp,
  StepUpGuard,
} from '../auth/step-up.guard';
import { IdempotencyInterceptor } from '../common/idempotency/idempotency.interceptor';

import {
  RemittanceAgentGuard,
  type RemittanceAgentRequest,
} from './remittance-agent.guard';
import { RemittanceAgentService } from './remittance-agent.service';
import { RemittanceTopupService } from './remittance-topup.service';
import { RemittanceWithdrawalService } from './remittance-withdrawal.service';
import {
  agentRailAccountSchema,
  parseBody,
  topupSubmitSchema,
  withdrawalRequestSchema,
} from './remittance.schemas';

/** The caller as the services take it; only ever after RemittanceAgentGuard. */
const agentOf = (request: RemittanceAgentRequest) => ({
  id: (request.remittanceAgent as { id: string }).id,
  userId: request.user.id,
});

@Controller('remittance/agent')
@UseGuards(JwtAuthGuard, RemittanceAgentGuard)
export class RemittanceAgentController {
  constructor(
    private readonly agents: RemittanceAgentService,
    private readonly topups: RemittanceTopupService,
    private readonly withdrawals: RemittanceWithdrawalService
  ) {}

  @Post('rail-accounts')
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT)
  railAccount(@Body() body: unknown, @Req() request: RemittanceAgentRequest) {
    return this.agents.agentRailAccountAction(
      agentOf(request),
      parseBody(agentRailAccountSchema, body)
    );
  }

  @Post('topups')
  submitTopup(@Body() body: unknown, @Req() request: RemittanceAgentRequest) {
    return this.topups.submit(
      agentOf(request),
      parseBody(topupSubmitSchema, body)
    );
  }

  @Post('withdrawals')
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_REMITTANCE_AGENT)
  @UseInterceptors(IdempotencyInterceptor)
  requestWithdrawal(
    @Body() body: unknown,
    @Req() request: RemittanceAgentRequest
  ) {
    return this.withdrawals.request(
      agentOf(request),
      parseBody(withdrawalRequestSchema, body)
    );
  }
}
