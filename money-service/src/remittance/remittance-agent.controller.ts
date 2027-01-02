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
  Get,
  Header,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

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
import { RemittanceAgentDeskService } from './remittance-agent-desk.service';
import { RemittanceAgentService } from './remittance-agent.service';
import { userIdTracker } from './remittance-throttle';
import { RemittanceTopupService } from './remittance-topup.service';
import { RemittanceWithdrawalService } from './remittance-withdrawal.service';
import {
  agentRailAccountSchema,
  availabilitySchema,
  parseBody,
  topupSubmitSchema,
  withdrawalRequestSchema,
} from './remittance.schemas';

/** The caller as the services take it; only ever after RemittanceAgentGuard. */
const agentOf = (request: RemittanceAgentRequest) => ({
  id: (request.remittanceAgent as { id: string }).id,
  userId: request.user.id,
});

/** Per account: the web app's calls share addresses. */
const DESK_LIMIT = {
  default: { ttl: 60_000, limit: 60, getTracker: userIdTracker },
};

@Controller('remittance/agent')
@UseGuards(JwtAuthGuard, RemittanceAgentGuard)
export class RemittanceAgentController {
  constructor(
    private readonly agents: RemittanceAgentService,
    private readonly topups: RemittanceTopupService,
    private readonly withdrawals: RemittanceWithdrawalService,
    private readonly desk: RemittanceAgentDeskService
  ) {}

  @Get('availability')
  @Throttle(DESK_LIMIT)
  @Header('Cache-Control', 'no-store')
  availability(@Req() request: RemittanceAgentRequest) {
    return this.desk.availability(agentOf(request).id);
  }

  @Post('availability')
  @Throttle(DESK_LIMIT)
  setAvailability(
    @Body() body: unknown,
    @Req() request: RemittanceAgentRequest
  ) {
    return this.desk.updateAvailability(
      agentOf(request),
      parseBody(availabilitySchema, body)
    );
  }

  @Get('queue')
  @Throttle(DESK_LIMIT)
  @Header('Cache-Control', 'no-store')
  queue(@Req() request: RemittanceAgentRequest) {
    return this.desk.queue(agentOf(request).id);
  }

  @Get('wallet')
  @Throttle(DESK_LIMIT)
  @Header('Cache-Control', 'no-store')
  wallet(@Req() request: RemittanceAgentRequest) {
    return this.desk.wallet(agentOf(request).id);
  }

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
