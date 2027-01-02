/**
 * The customer side of the Remittance Agent: `/v1/remittance/orders` (Milestones 4a and 4b). A
 * signed-in account only (JwtAuthGuard); the customer id is always the token's, never the body's.
 * Limits count per account (the web app's calls share addresses). `proof-attached` also needs the
 * web app's signed proof ticket, and reads nothing from its body.
 */

import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../auth/jwt-auth.guard';

import { RemittanceOrderService } from './remittance-order.service';
import {
  RemittanceProofTicketGuard,
  type ProofRequest,
} from './remittance-proof-ticket.guard';
import { RemittanceProofService } from './remittance-proof.service';
import { userIdTracker } from './remittance-throttle';
import { orderCreateSchema, parseBody } from './remittance.schemas';

const CREATE_LIMIT = {
  default: { ttl: 60_000, limit: 10, getTracker: userIdTracker },
};
const READ_LIMIT = {
  default: { ttl: 60_000, limit: 60, getTracker: userIdTracker },
};

@Controller('remittance/orders')
@UseGuards(JwtAuthGuard)
export class RemittanceOrderController {
  constructor(
    private readonly orders: RemittanceOrderService,
    private readonly proofs: RemittanceProofService
  ) {}

  @Post()
  @Throttle(CREATE_LIMIT)
  @Header('Cache-Control', 'no-store')
  create(@Body() body: unknown, @Req() request: AuthenticatedRequest) {
    return this.orders.create(
      request.user.id,
      parseBody(orderCreateSchema, body)
    );
  }

  @Get(':reference')
  @Throttle(READ_LIMIT)
  @Header('Cache-Control', 'no-store')
  get(
    @Param('reference') reference: string,
    @Req() request: AuthenticatedRequest
  ) {
    return this.orders.getForOwner(request.user.id, reference);
  }

  @Post(':reference/proof-attached')
  @UseGuards(RemittanceProofTicketGuard)
  @Throttle(CREATE_LIMIT)
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  attachProof(
    @Param('reference') reference: string,
    @Req() request: ProofRequest
  ) {
    return this.proofs.attach(request.user.id, reference, request.proofTicket);
  }
}
