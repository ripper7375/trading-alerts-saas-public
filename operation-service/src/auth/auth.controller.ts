import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { SIGNUP_CONTEXT_HEADERS } from '@trading-alerts/types/user-ban';
import { Request } from 'express';

import { AuthErrorFilter } from './auth-error.filter';
import { AuthService, type SignupContext } from './auth.service';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { RegisterDto } from './dto/register.dto';
import { ResendVerificationDto } from './dto/resend-verification.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { InvalidTokenError } from './errors';
import { AuthenticatedRequest, JwtAuthGuard } from './jwt-auth.guard';

function requestContext(request: Request): {
  userAgent?: string;
  ipAddress?: string;
} {
  const userAgent = request.headers['user-agent'];
  return {
    userAgent: typeof userAgent === 'string' ? userAgent : undefined,
    ipAddress: request.ip,
  };
}

/**
 * What the web app says about the browser signing up (order UB-5b). Every value is untrusted
 * input: the guard checks each, and the cookies must carry this server's signature.
 */
function signupContext(request: Request): SignupContext {
  const header = (name: string): string | undefined => {
    const value = request.headers[name];
    return typeof value === 'string' ? value : undefined;
  };
  return {
    deviceCookie: header(SIGNUP_CONTEXT_HEADERS.deviceCookie),
    digestCookie: header(SIGNUP_CONTEXT_HEADERS.digestCookie),
    ip: header(SIGNUP_CONTEXT_HEADERS.ip),
    osFamily: header(SIGNUP_CONTEXT_HEADERS.osFamily),
    browser: header(SIGNUP_CONTEXT_HEADERS.browser),
  };
}

// New endpoints, additive-only — not yet called by anything live (bridge-
// first, F6; app/api/auth/[...nextauth]/route.ts keeps running unchanged on
// Vercel). Session 3-3 wires the Next.js side to actually use these.
@Controller('auth')
@UseFilters(AuthErrorFilter)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() request: Request) {
    return this.authService.register(
      dto.email,
      dto.password,
      dto.name,
      signupContext(request)
    );
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() request: Request) {
    return this.authService.login(
      dto.email,
      dto.password,
      requestContext(request)
    );
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body() dto: RefreshDto, @Req() request: Request) {
    return this.authService.refresh(dto.refreshToken, requestContext(request));
  }

  @Post('logout')
  @HttpCode(200)
  async logout(@Body() dto: RefreshDto) {
    await this.authService.logout(dto.refreshToken);
    return { success: true };
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@Req() request: AuthenticatedRequest) {
    return {
      id: request.user.id,
      email: request.user.email,
      tier: request.user.tier,
      role: request.user.role,
      isAffiliate: request.user.isAffiliate,
    };
  }

  @Post('forgot-password')
  @HttpCode(200)
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.password);
  }

  @Get('verify-email')
  async verifyEmail(@Query('token') token?: string) {
    if (!token) {
      throw new InvalidTokenError('Verification token is required');
    }
    return this.authService.verifyEmail(token);
  }

  @Post('resend-verification')
  @HttpCode(200)
  async resendVerification(@Body() dto: ResendVerificationDto) {
    return this.authService.resendVerification(dto.email);
  }
}
