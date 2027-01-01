/**
 * Admin Guard (Session 4A-6, File 2/3)
 *
 * Runs after JwtAuthGuard (which already populated request.user from the
 * verified NextAuth session token). Replicates lib/auth/session.ts's
 * requireAdmin() role check and its exact 403 response body — the same
 * body the 7 ported admin report/list/detail routes' AuthError catch
 * blocks produce (`{ error: error.message }` at `error.statusCode`).
 * requireAdmin()'s own 401 path (not authenticated at all) never reaches
 * here — JwtAuthGuard already rejects that case first.
 *
 * CODE-09: an ADMIN whose account has no two-factor authentication is
 * refused with 403 `ADMIN_2FA_REQUIRED`, like requireAdmin() in the monolith.
 * The flag comes from the same 30 s snapshot JwtAuthGuard just read
 * (user-active.util.ts), so it costs no extra query. Fails closed: only a flag
 * that is exactly true passes, and a state that cannot be read is refused.
 *
 * WS-20 (D-22): and the session must carry the proof of a completed second-factor code
 * (`request.user.mfa`, from the token): the account having 2FA is not enough, because a sign-in
 * through an OAuth provider, or a session from before the proof existed, never asked for the code.
 * 403 `ADMIN_MFA_REQUIRED`, after the account checks so an account without 2FA keeps its own answer.
 */

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
} from '@nestjs/common';

import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { ACCOUNT_BANNED_CODE, getSessionState } from '../auth/user-active.util';
import { PrismaService } from '../prisma/prisma.service';
import { SecuritySignals } from '../security-signals/security-signals';

const ADMIN_REQUIRED_BODY = {
  error: 'You must be an administrator to access this resource',
};

@Injectable()
export class AdminGuard implements CanActivate {
  // PrismaModule is @Global, so every module that uses this guard resolves it (as for JwtAuthGuard).
  // SecuritySignalsModule too: it only reports a refusal, and changes none.
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly signals?: SecuritySignals
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();

    if (request.user?.role !== 'ADMIN') {
      this.signals?.adminRouteRefused(request);
      throw new ForbiddenException(ADMIN_REQUIRED_BODY);
    }

    const lookup = await getSessionState(this.prisma, request.user.id);
    // The ban gate is closed (UB-2a). No ADMIN is ever banned, so this is not expected.
    if (lookup === 'banned') {
      throw new ForbiddenException({
        error: ACCOUNT_BANNED_CODE,
        code: ACCOUNT_BANNED_CODE,
      });
    }
    if (lookup === 'error') {
      throw new ForbiddenException({
        error: 'Unable to verify administrator status',
        code: 'ADMIN_ERROR',
      });
    }
    if (lookup === 'missing') {
      throw new ForbiddenException(ADMIN_REQUIRED_BODY);
    }
    if (lookup.twoFactorEnabled !== true) {
      throw new ForbiddenException({
        error: 'Two-factor authentication is required for administrator access',
        code: 'ADMIN_2FA_REQUIRED',
      });
    }
    if (request.user.mfa !== true) {
      throw new ForbiddenException({
        error: 'A second-factor sign-in is required for administrator access',
        code: 'ADMIN_MFA_REQUIRED',
      });
    }

    return true;
  }
}
