/**
 * What this service reports to security monitoring (order UB-6d1). The request is read while it is
 * live and the publish runs after the response. Nothing here throws, and nothing changes who
 * passes or what a caller is answered.
 */

import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { decodeNextAuthToken } from '../auth/next-auth-jwt.util';
import {
  getDeviceSessionState,
  getSessionState,
  judgeDeviceSession,
  judgeSession,
} from '../auth/user-active.util';
import { getCorrelationId } from '../common/context/log-context';
import { PrismaService } from '../prisma/prisma.service';

import type { SignalContext } from './signal-contract';
import { SecuritySignalEmitter } from './signal-emitter';

type SignedInRequest = Request & { user?: { id?: string } };

/** The route template (`/v1/admin/affiliates/:id`), never the address that was asked. */
function routeOf(request: Request): string | undefined {
  const path = (request.route as { path?: unknown } | undefined)?.path;
  if (typeof path !== 'string') return undefined;
  return `${request.baseUrl ?? ''}${path}`.slice(0, 512);
}

function isPrefetch(request: Request): boolean {
  return (
    String(request.headers['sec-purpose'] ?? '').includes('prefetch') ||
    request.headers['purpose'] === 'prefetch'
  );
}

function contextOf(
  request: Request,
  route: string,
  status: number
): SignalContext {
  const requestId = getCorrelationId()?.slice(0, 128);
  return {
    method: request.method,
    route,
    status,
    ...(requestId && { requestId }),
  };
}

@Injectable()
export class SecuritySignals {
  constructor(
    private readonly emitter: SecuritySignalEmitter,
    private readonly prisma: PrismaService
  ) {}

  /** A signed-in account that is not an administrator was refused an admin route. */
  adminRouteRefused(request: SignedInRequest): void {
    this.refusedSignedIn(request, 'UB-AUTHZ-001');
  }

  /** A payout approval that was already used was sent again. */
  stepUpReplayed(request: SignedInRequest): void {
    this.refusedSignedIn(request, 'UB-AUTH-002', {
      matchClass: 'replay.payout-approval',
    });
  }

  /**
   * A request was refused for its rate. The limit is applied before sign-in, so the token is
   * checked here, as the guard would: an unverified one names nobody.
   */
  refusedForRate(request: Request): void {
    const header = request.headers?.['authorization'];
    const [scheme, token] =
      typeof header === 'string' ? header.split(' ') : ([] as string[]);
    if (scheme !== 'Bearer' || !token) return;
    const route = routeOf(request);
    if (!route || isPrefetch(request)) return;
    const ctx = contextOf(request, route, 429);
    const peer = request.ip;
    this.later(async () => {
      if (!(await this.emitter.isOn('UB-API-001'))) return;
      const userId = await this.accountOf(token);
      if (userId) {
        await this.emitter.emit({ ruleId: 'UB-API-001', userId, ctx, peer });
      }
    });
  }

  /** A 403 to an account the guards have already named. */
  private refusedSignedIn(
    request: SignedInRequest,
    ruleId: 'UB-AUTHZ-001' | 'UB-AUTH-002',
    evidence?: { matchClass: string }
  ): void {
    const userId = request.user?.id;
    const route = userId ? routeOf(request) : undefined;
    if (!userId || !route || isPrefetch(request)) return;
    const ctx = contextOf(request, route, 403);
    const peer = request.ip;
    this.later(() =>
      this.emitter.emit({ ruleId, userId, ctx, peer, evidence })
    );
  }

  /** The account a token names, when the token and its session still hold. */
  private async accountOf(token: string): Promise<string | undefined> {
    const secret = process.env['NEXTAUTH_SECRET'];
    if (!secret) return undefined;
    const claims = await decodeNextAuthToken(token, secret).catch(() => null);
    if (!claims?.id) return undefined;
    const account = await getSessionState(this.prisma, claims.id);
    if (account === 'error' || !judgeSession(claims, account).ok) {
      return undefined;
    }
    if (typeof claims.sid === 'string' && claims.sid !== '') {
      const row = await getDeviceSessionState(
        this.prisma,
        claims.id,
        claims.sid
      );
      if (row === 'error' || !judgeDeviceSession(claims, row).ok) {
        return undefined;
      }
    }
    return claims.id;
  }

  private later(work: () => Promise<void>): void {
    setImmediate(() => {
      work().catch(() => undefined);
    });
  }
}
