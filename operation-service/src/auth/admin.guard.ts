/**
 * The administrator check of this service (order UB-3, K1), after money-service's
 * `admin/admin.guard.ts` and the monolith's `requireAdmin()`. Runs after JwtAuthGuard, which has
 * verified the token and put `request.user` there.
 *
 * An ADMIN whose account has no two-factor authentication is refused (`ADMIN_2FA_REQUIRED`), and so
 * is a session with no proof of a completed second-factor code (`ADMIN_MFA_REQUIRED`): an OAuth
 * sign-in never asked for one. Role and two-factor flag are read now, not from the 30 s session
 * snapshot, which here does not carry the flag. Fails closed: an account that cannot be read is
 * refused.
 */

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { SecuritySignals } from '../user-ban/signals/security-signals';

import type { AuthenticatedRequest } from './jwt-auth.guard';

/** `AllExceptionsFilter` passes `error` and `message` through, so the code travels in `error`. */
function refusal(error: string, message: string): ForbiddenException {
  return new ForbiddenException({ error, message });
}

const notAdmin = (): ForbiddenException =>
  refusal(
    'ADMIN_REQUIRED',
    'You must be an administrator to access this resource'
  );

@Injectable()
export class AdminGuard implements CanActivate {
  // PrismaModule and SecuritySignalsModule are @Global, so every module that uses this guard
  // resolves them.
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly signals?: SecuritySignals
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const { user } = request;
    if (user?.role !== 'ADMIN') {
      this.signals?.adminRouteRefused(request);
      throw notAdmin();
    }

    let account: { role: string; twoFactorEnabled: boolean | null } | null;
    try {
      account = await this.prisma.user.findUnique({
        where: { id: user.id },
        select: { role: true, twoFactorEnabled: true },
      });
    } catch {
      throw refusal('ADMIN_ERROR', 'Unable to verify administrator status');
    }
    if (account?.role !== 'ADMIN') {
      this.signals?.adminRouteRefused(request);
      throw notAdmin();
    }
    if (account.twoFactorEnabled !== true) {
      throw refusal(
        'ADMIN_2FA_REQUIRED',
        'Two-factor authentication is required for administrator access'
      );
    }
    if (user.mfa !== true) {
      throw refusal(
        'ADMIN_MFA_REQUIRED',
        'A second-factor sign-in is required for administrator access'
      );
    }
    return true;
  }
}
