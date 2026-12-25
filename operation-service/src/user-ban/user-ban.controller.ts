/**
 * The internal user-ban endpoints (design v1.2 §14.1). The admin routes of UB-3 are their callers;
 * the only credential is the service token the outbox consumer already uses. The service is on a
 * public URL, so the guard is the protection, not the network.
 */

import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';

import { SvcTokenGuard } from '../outbox/svc-token.guard';

import {
  ManualBanDto,
  TerminateDto,
  UnbanDto,
  UndoTerminateDto,
} from './dto/user-ban.dto';
import { UserBanService } from './user-ban.service';

@UseGuards(SvcTokenGuard)
@Controller('internal/user-ban')
export class UserBanController {
  constructor(private readonly userBan: UserBanService) {}

  @Post('ban')
  @HttpCode(200)
  ban(@Body() dto: ManualBanDto) {
    return this.userBan.manualBan(dto);
  }

  @Post('unban')
  @HttpCode(200)
  unban(@Body() dto: UnbanDto) {
    return this.userBan.unban(dto);
  }

  @Post('terminate')
  @HttpCode(200)
  terminate(@Body() dto: TerminateDto) {
    return this.userBan.terminate(dto);
  }

  @Post('undo-terminate')
  @HttpCode(200)
  undoTerminate(@Body() dto: UndoTerminateDto) {
    return this.userBan.undoTerminate(dto);
  }
}
