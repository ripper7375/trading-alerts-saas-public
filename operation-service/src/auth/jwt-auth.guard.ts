import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';

import type { Tier } from '@trading-alerts/types/tier';

import { ACCOUNT_DEACTIVATED_CODE } from '../account-deletion/account-deletion.constants';
import { setAuthenticatedEmailLocaleOwner } from '../email/email-locale.context';
import { PrismaService } from '../prisma/prisma.service';
import { decodeNextAuthToken, NextAuthTokenClaims } from './next-auth-jwt.util';
import {
  ACCOUNT_BANNED_CODE,
  getDeviceSessionState,
  getSessionState,
  judgeDeviceSession,
  judgeSession,
  SESSION_CHECK_UNAVAILABLE_CODE,
  SESSION_EXPIRED_CODE,
  SESSION_REVOKED_CODE,
  type DeviceSessionLookup,
} from './user-active.util';

/** What the 401 says for each reason a verified token is refused. */
const REFUSAL_MESSAGES: Record<string, string> = {
  [ACCOUNT_DEACTIVATED_CODE]: 'This account is deactivated',
  [SESSION_REVOKED_CODE]: 'This session has ended',
  [SESSION_EXPIRED_CODE]: 'This session has expired',
};

export interface RequestUser {
  id: string;
  email: string;
  tier: Tier;
  role: string;
  isAffiliate: boolean;
  /**
   * WS-20: the token carries the proof of a completed second-factor code. Always set by the guard
   * (exactly true or false); optional only so a fixture need not spell it out.
   */
  mfa?: boolean;
}

export interface AuthenticatedRequest extends Request {
  user: RequestUser;
}

function refusal(code: string): ForbiddenException | UnauthorizedException {
  // A banned or terminated account is forbidden, not signed out (UB-2a); no wording of its own.
  if (code === ACCOUNT_BANNED_CODE) {
    return new ForbiddenException({
      statusCode: 403,
      error: code,
      code,
      message: code,
    });
  }
  return new UnauthorizedException({
    statusCode: 401,
    error: code,
    message: REFUSAL_MESSAGES[code],
  });
}

// Verifies NextAuth-issued session tokens (bridge-first, F6; JWE decrypt,
// F7 — see next-auth-jwt.util.ts). NextAuth on Vercel is untouched by this
// guard's existence: it only reads the same NEXTAUTH_SECRET-derived key,
// it never writes/re-issues tokens.
@Injectable()
export class JwtAuthGuard implements CanActivate {
  // PrismaModule is @Global, so every module that uses this guard resolves it.
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const token = this.extractBearerToken(request);

    if (!token) {
      throw new UnauthorizedException('Missing bearer token');
    }

    const secret = process.env['NEXTAUTH_SECRET'];
    if (!secret) {
      // Misconfiguration, not a client error — but still must not silently
      // pass the request through unauthenticated.
      throw new UnauthorizedException('Auth is not configured');
    }

    let claims: NextAuthTokenClaims;
    try {
      claims = await decodeNextAuthToken(token, secret);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }

    if (!claims.id || !claims.email) {
      throw new UnauthorizedException('Token missing required claims');
    }

    // A valid token is not enough: it is compared with the account behind it (cached 30 s;
    // rules in user-active.util.ts). An account locked by a confirmed deletion (or by an admin),
    // a session ended by a version change and an ADMIN session past its 12 hours must stop
    // working now, not when the token expires. 401, so a client that clears its tokens on 401
    // signs the user out.
    const account = await getSessionState(this.prisma, claims.id);
    const verdict = judgeSession(claims, account);
    if (!verdict.ok) throw refusal(verdict.code);

    // Role and tier come from the database (the snapshot above), not from the token, so a
    // demotion or a PRO expiry shows within the cache window. With no snapshot (a lookup error,
    // or no row outside production) the claims of the verified token stand.
    const tier = verdict.state?.tier ?? claims.tier;
    const role = verdict.state?.role ?? claims.role;

    // WS-12b (CODE-02C): and is this device still signed in? An authenticated request is what
    // "active" means (D-21), so this call records the use.
    let row: DeviceSessionLookup | undefined;
    if (typeof claims.sid === 'string' && claims.sid !== '') {
      row = await getDeviceSessionState(this.prisma, claims.id, claims.sid, {
        touch: true,
      });
      const device = judgeDeviceSession(claims, row);
      if (!device.ok) throw refusal(device.code);
    }

    // D-18: a USER keeps working through a lookup error, an ADMIN does not. 503, never 401: the
    // admin is not signed out by a database blip.
    if (role === 'ADMIN' && (account === 'error' || row === 'error')) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        error: SESSION_CHECK_UNAVAILABLE_CODE,
        message: 'Your session could not be checked. Please try again.',
      });
    }

    (request as AuthenticatedRequest).user = {
      id: claims.id,
      email: claims.email,
      // Default-deny: an absent/unrecognized tier resolves to FREE, never
      // PRO — Session 11-2 (DECISION-LOG.md), fixing a live default-allow gap
      // (this previously defaulted to 'PRO').
      tier: tier === 'PRO' ? 'PRO' : 'FREE',
      role: role || 'USER',
      isAffiliate: !!claims.isAffiliate,
      // From the token alone (like `sid`): the database cannot say whether THIS sign-in used a code.
      mfa: claims.mfa === true,
    };

    // Every check passed: this caller is who the token says. Mail to this very address
    // sent while handling the request is written in the language they are using now.
    setAuthenticatedEmailLocaleOwner(claims.email);

    return true;
  }

  private extractBearerToken(request: Request): string | undefined {
    const header = request.headers['authorization'];
    if (!header || Array.isArray(header)) return undefined;
    const [scheme, value] = header.split(' ');
    if (scheme !== 'Bearer' || !value) return undefined;
    return value;
  }
}
