/**
 * The appeal routes (design v1.2 §14.1, order UB-4). The web app's `/api/account/ban/*` routes are
 * their callers. The service is on a public URL and a suspended person has no session, so the
 * appeal ticket is the protection: it names the account and the case.
 */

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { AppealTicketGuard, type AppealRequest } from './appeal-ticket.guard';
import { AppealService } from './appeal.service';
import { AddendumDto, AppealDto } from './dto/appeal.dto';

@UseGuards(AppealTicketGuard)
@Controller('internal/user-ban/appeal')
export class AppealController {
  constructor(private readonly appeals: AppealService) {}

  @Get('status')
  status(@Req() request: AppealRequest) {
    return this.appeals.status(request.appeal);
  }

  @Post()
  @HttpCode(200)
  submit(@Req() request: AppealRequest, @Body() dto: AppealDto) {
    return this.appeals.submit(request.appeal, { ...dto });
  }

  @Post('addendum')
  @HttpCode(200)
  addendum(@Req() request: AppealRequest, @Body() dto: AddendumDto) {
    return this.appeals.addendum(request.appeal, { ...dto });
  }
}
