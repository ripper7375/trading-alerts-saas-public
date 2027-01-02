/**
 * The guard of every agent-facing remittance route (Milestone 3, D-5).
 *
 * An agent is an ordinary user, NOT an administrator: these routes never carry AdminGuard. Runs
 * after JwtAuthGuard and reads the account and the agent row fresh on every call (no cache: a
 * banned, deleted or suspended agent must stop at once). It passes only when
 *   - the account has `accountStatus = 'ACTIVE'`, `isActive = true` and `deletedAt = null`, and
 *   - the user has a `RemittanceAgent` row with `status = 'ACTIVE'`.
 * Every other case is the same 403 `REMITTANCE_AGENT_REQUIRED`, so a caller learns nothing about
 * why. A failed read is a 503: nothing is assumed (money routes fail closed).
 *
 * It sets `request.remittanceAgent`, and handlers use THAT id, never one from the request body.
 */

import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';

import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { PrismaService } from '../prisma/prisma.service';

export const REMITTANCE_AGENT_REQUIRED_CODE = 'REMITTANCE_AGENT_REQUIRED';
export const REMITTANCE_AGENT_UNAVAILABLE_CODE =
  'REMITTANCE_AGENT_CHECK_UNAVAILABLE';

export interface RemittanceAgentRequest extends AuthenticatedRequest {
  remittanceAgent?: { id: string };
}

function refused(): ForbiddenException {
  return new ForbiddenException({
    error: 'This account is not an active remittance agent',
    code: REMITTANCE_AGENT_REQUIRED_CODE,
  });
}

export const REMITTANCE_2FA_SESSION_CODE = 'REMITTANCE_2FA_SESSION_REQUIRED';

/**
 * Confirming a payment moves money without a per-click code, so the session itself must carry a
 * completed second factor (`mfa` in the token) and the account must still have 2FA on. Runs after
 * JwtAuthGuard. A failed read is a 503.
 */
@Injectable()
export class RemittanceMfaGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RemittanceAgentRequest>();
    const refusedSession = () =>
      new ForbiddenException({
        error:
          'Sign in again with your authenticator code to confirm a payment',
        code: REMITTANCE_2FA_SESSION_CODE,
      });
    if (request.user?.mfa !== true) throw refusedSession();

    let user: { twoFactorEnabled: boolean } | null;
    try {
      user = await this.prisma.user.findUnique({
        where: { id: request.user.id },
        select: { twoFactorEnabled: true },
      });
    } catch (error) {
      console.error(
        '[RemittanceMfaGuard] lookup failed:',
        error instanceof Error ? error.message : String(error)
      );
      throw new ServiceUnavailableException({
        error: 'Your agent status could not be checked. Please try again.',
        code: REMITTANCE_AGENT_UNAVAILABLE_CODE,
      });
    }
    if (user?.twoFactorEnabled !== true) throw refusedSession();
    return true;
  }
}

@Injectable()
export class RemittanceAgentGuard implements CanActivate {
  // PrismaModule is @Global, so every module that uses this guard resolves it.
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RemittanceAgentRequest>();
    const userId = request.user?.id;
    if (!userId) throw refused();

    let user: {
      accountStatus: string;
      isActive: boolean;
      deletedAt: Date | null;
    } | null;
    let agent: { id: string; status: string } | null;
    try {
      [user, agent] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: userId },
          select: { accountStatus: true, isActive: true, deletedAt: true },
        }),
        this.prisma.remittanceAgent.findUnique({
          where: { userId },
          select: { id: true, status: true },
        }),
      ]);
    } catch (error) {
      console.error(
        '[RemittanceAgentGuard] lookup failed:',
        error instanceof Error ? error.message : String(error)
      );
      throw new ServiceUnavailableException({
        error: 'Your agent status could not be checked. Please try again.',
        code: REMITTANCE_AGENT_UNAVAILABLE_CODE,
      });
    }

    if (
      !user ||
      user.accountStatus !== 'ACTIVE' ||
      user.isActive !== true ||
      user.deletedAt !== null
    ) {
      throw refused();
    }
    if (!agent || agent.status !== 'ACTIVE') throw refused();

    request.remittanceAgent = { id: agent.id };
    return true;
  }
}
