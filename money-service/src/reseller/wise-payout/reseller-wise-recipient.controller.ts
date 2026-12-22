/**
 * The reseller's own Wise recipient (self-serve, addendum §3.4 A).
 *
 *   GET  /v1/reseller/wise-recipient                        204 when none
 *   GET  /v1/reseller/wise-recipient/requirements
 *   POST /v1/reseller/wise-recipient/requirements/refresh
 *   POST /v1/reseller/wise-recipient                        Step-Up: password + 2FA
 *
 * The reseller is derived from the JWT's user id and never from the request; the profile must be
 * ACTIVE. Saving uses the same Step-Up audience as the Affiliate recipient, so the monolith mints
 * it only after the current password (and a TOTP code when 2FA is on).
 */

import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  InternalServerErrorException,
  NotFoundException,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';

import type { AuthenticatedRequest } from '../../auth/jwt-auth.guard';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import {
  PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT,
  RequireStepUp,
  StepUpGuard,
} from '../../auth/step-up.guard';
import { PrismaService } from '../../prisma/prisma.service';
import { WiseApiError } from '../../wise/wise-api.client';
import { WiseConfig } from '../../wise/wise.config';
import { WiseRecipientService } from '../../wise/wise-recipient.service';

import { PAYOUT_SOURCE_CURRENCY } from './reseller-wise.constants';
import { ResellerWisePayoutEnabledGuard } from './reseller-wise-payout.guard';
import { ResellerWiseRecipientService } from './reseller-wise-recipient.service';

const requirementsQuerySchema = z.object({
  targetCurrency: z.string().length(3),
});

const refreshBodySchema = z
  .object({
    quoteId: z.string().min(1).max(100),
    partial: z.record(z.unknown()),
  })
  .strict();

const createBodySchema = z
  .object({
    targetCurrency: z.string().length(3),
    recipientCountry: z.string().length(2),
    legalType: z.enum(['PRIVATE', 'BUSINESS']),
    accountHolderName: z.string().min(1).max(255),
    requirementsType: z.string().min(1).max(100),
    details: z.record(z.unknown()),
  })
  .strict();

@Controller('reseller/wise-recipient')
@UseGuards(JwtAuthGuard, ResellerWisePayoutEnabledGuard)
export class ResellerWiseRecipientController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recipients: ResellerWiseRecipientService,
    private readonly wiseRecipientService: WiseRecipientService,
    private readonly wiseConfig: WiseConfig
  ) {}

  @Get()
  async getMine(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response
  ) {
    const reseller = await this.activeReseller(request.user.id);
    const recipient = await this.recipients.get(reseller.id);
    if (!recipient) {
      response.status(204);
      return;
    }
    return recipient;
  }

  @Get('requirements')
  async requirements(
    @Req() request: AuthenticatedRequest,
    @Query() query: Record<string, string>
  ) {
    await this.activeReseller(request.user.id);
    const parsed = requirementsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new BadRequestException({ error: 'Invalid query parameters' });
    }
    try {
      const groups = await this.wiseRecipientService.getAccountRequirements(
        undefined,
        PAYOUT_SOURCE_CURRENCY,
        parsed.data.targetCurrency
      );
      return { quoteId: null, groups };
    } catch (error) {
      throw this.mapProviderError(error);
    }
  }

  @Post('requirements/refresh')
  async refresh(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    await this.activeReseller(request.user.id);
    const parsed = refreshBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ error: 'Invalid request body' });
    }
    try {
      const groups =
        await this.wiseRecipientService.refreshRequirementsOnChange(
          parsed.data.quoteId,
          parsed.data.partial
        );
      return { groups };
    } catch (error) {
      throw this.mapProviderError(error);
    }
  }

  @Post()
  @UseGuards(StepUpGuard)
  @RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_WISE_RECIPIENT)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async create(@Req() request: AuthenticatedRequest, @Body() body: unknown) {
    const reseller = await this.activeReseller(request.user.id);
    const parsed = createBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({
        error: 'Validation failed',
        message: 'Invalid recipient details',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }
    const data = parsed.data;
    try {
      return await this.recipients.createOrReplace({
        resellerId: reseller.id,
        userId: request.user.id,
        payload: {
          currency: data.targetCurrency,
          type: data.requirementsType,
          profile: Number(this.wiseConfig.profileId),
          accountHolderName: data.accountHolderName,
          details: data.details,
        },
        recipientCountry: data.recipientCountry,
        legalType: data.legalType,
      });
    } catch (error) {
      throw this.mapProviderError(error);
    }
  }

  private async activeReseller(userId: string): Promise<{ id: string }> {
    const profile = await this.prisma.resellerProfile.findUnique({
      where: { userId },
      select: { id: true, status: true },
    });
    if (!profile) {
      throw new NotFoundException({ error: 'Not found' });
    }
    if (profile.status !== 'ACTIVE') {
      throw new ForbiddenException({
        error: 'The reseller account is not active',
        code: 'RESELLER_NOT_ACTIVE',
      });
    }
    return profile;
  }

  private mapProviderError(error: unknown): HttpException {
    if (error instanceof HttpException) return error;
    if (error instanceof WiseApiError) {
      return new InternalServerErrorException({
        error: 'Wise provider error',
        message: 'Wise returned an error or was unreachable',
        providerStatus: error.status,
        correlationId: error.correlationId,
      });
    }
    return new InternalServerErrorException({ error: 'Unexpected error' });
  }
}
