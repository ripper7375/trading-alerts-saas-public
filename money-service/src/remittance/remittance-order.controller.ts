/**
 * The customer side of the Remittance Agent: `/v1/remittance/orders` (Milestone 4a). A signed-in
 * account only (JwtAuthGuard); the customer id is always the token's, never the body's. Limits count
 * per account (the web app's calls share addresses).
 */

import {
  Body,
  Controller,
  Get,
  Header,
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
  constructor(private readonly orders: RemittanceOrderService) {}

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
}
