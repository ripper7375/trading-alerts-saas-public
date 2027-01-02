/**
 * The internal user-ban endpoints (design v1.2 §14.1). The admin routes of UB-3 are their callers,
 * forwarding the administrator's own session: the service checks ADMIN, two-factor and a completed
 * second factor itself and takes `adminId` from that session (order UB-3, K1). The service token
 * does not open them. The service is on a public URL, so the guards are the protection, not the
 * network.
 */

import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { AdminGuard } from '../auth/admin.guard';
import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../auth/jwt-auth.guard';

import { BanBillingService } from './ban-billing.service';
import {
  AllowSignupDto,
  BillingActionDto,
  CaseActionDto,
  CaseRefDto,
  KeepSuspendedDto,
  ManualBanDto,
  NoteDto,
  RemoveBlockEntryDto,
  ReviewSignalsDto,
  TerminateDto,
  UnbanDto,
} from './dto/user-ban.dto';
import { SignalReviewService } from './signal-review.service';
import { USER_BAN_STEP_UP_HEADER, UserBanStepUpGuard } from './step-up.guard';
import { UserBanService } from './user-ban.service';

@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('internal/user-ban')
export class UserBanController {
  constructor(
    private readonly userBan: UserBanService,
    private readonly billing: BanBillingService,
    private readonly reviews: SignalReviewService
  ) {}

  @Post('ban')
  @HttpCode(200)
  ban(@Req() request: AuthenticatedRequest, @Body() dto: ManualBanDto) {
    return this.userBan.manualBan({ ...dto, adminId: request.user.id });
  }

  @Post('unban')
  @HttpCode(200)
  unban(@Req() request: AuthenticatedRequest, @Body() dto: UnbanDto) {
    return this.userBan.unban({ ...dto, adminId: request.user.id });
  }

  @Post('keep-suspended')
  @HttpCode(200)
  keepSuspended(
    @Req() request: AuthenticatedRequest,
    @Body() dto: KeepSuspendedDto
  ) {
    return this.userBan.keepSuspended({ ...dto, adminId: request.user.id });
  }

  /** Read only, for the Terminate dialog. */
  @Post('block-candidates')
  @HttpCode(200)
  blockCandidates(@Body() dto: CaseRefDto) {
    return this.userBan.blockCandidates({ ...dto });
  }

  @Post('terminate')
  @HttpCode(200)
  @UseGuards(UserBanStepUpGuard)
  terminate(
    @Req() request: AuthenticatedRequest,
    @Headers(USER_BAN_STEP_UP_HEADER) stepUpToken: string,
    @Body() dto: TerminateDto
  ) {
    return this.userBan.terminate({
      ...dto,
      adminId: request.user.id,
      stepUpToken,
    });
  }

  @Post('cancel-termination-request')
  @HttpCode(200)
  cancelTerminationRequest(
    @Req() request: AuthenticatedRequest,
    @Body() dto: CaseActionDto
  ) {
    return this.userBan.cancelTerminationRequest({
      ...dto,
      adminId: request.user.id,
    });
  }

  @Post('undo-terminate')
  @HttpCode(200)
  @UseGuards(UserBanStepUpGuard)
  undoTerminate(
    @Req() request: AuthenticatedRequest,
    @Headers(USER_BAN_STEP_UP_HEADER) stepUpToken: string,
    @Body() dto: CaseActionDto
  ) {
    return this.userBan.undoTerminate({
      ...dto,
      adminId: request.user.id,
      stepUpToken,
    });
  }

  @Post('billing-pause')
  @HttpCode(200)
  pauseBilling(
    @Req() request: AuthenticatedRequest,
    @Body() dto: BillingActionDto
  ) {
    return this.billing.pause({ ...dto, adminId: request.user.id });
  }

  @Post('billing-resume')
  @HttpCode(200)
  resumeBilling(
    @Req() request: AuthenticatedRequest,
    @Body() dto: BillingActionDto
  ) {
    return this.billing.resume({ ...dto, adminId: request.user.id });
  }

  @Post('resync')
  @HttpCode(200)
  resync(@Body() dto: CaseRefDto) {
    return this.userBan.resync({ ...dto });
  }

  @Post('seen')
  @HttpCode(200)
  seen(@Body() dto: CaseRefDto) {
    return this.userBan.markSeen({ ...dto });
  }

  @Post('note')
  @HttpCode(200)
  note(@Req() request: AuthenticatedRequest, @Body() dto: NoteDto) {
    return this.userBan.addNote({ ...dto, adminId: request.user.id });
  }

  @Post('review-signals')
  @HttpCode(200)
  reviewSignals(
    @Req() request: AuthenticatedRequest,
    @Body() dto: ReviewSignalsDto
  ) {
    return this.reviews.review({ ...dto, adminId: request.user.id });
  }

  @Post('allow-signup')
  @HttpCode(200)
  allowSignup(
    @Req() request: AuthenticatedRequest,
    @Body() dto: AllowSignupDto
  ) {
    return this.userBan.allowSignup({ ...dto, adminId: request.user.id });
  }

  @Post('remove-block-entry')
  @HttpCode(200)
  @UseGuards(UserBanStepUpGuard)
  removeBlockEntry(
    @Req() request: AuthenticatedRequest,
    @Headers(USER_BAN_STEP_UP_HEADER) stepUpToken: string,
    @Body() dto: RemoveBlockEntryDto
  ) {
    return this.userBan.removeBlockEntry({
      ...dto,
      adminId: request.user.id,
      stepUpToken,
    });
  }
}
