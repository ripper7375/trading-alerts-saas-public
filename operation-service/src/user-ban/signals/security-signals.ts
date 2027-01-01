/**
 * What this service reports to security monitoring (orders UB-6d1 and UB-6d2). The request is read
 * while it is live and the publish runs after the response. Nothing here throws, and nothing
 * changes what a caller is answered.
 *
 * @module user-ban/signals/security-signals
 */

import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import {
  toUbExcerpt,
  type UbSignalContext,
} from '@trading-alerts/types/user-ban';
import type { Request } from 'express';
import type { Socket } from 'socket.io';

import { decodeNextAuthToken } from '../../auth/next-auth-jwt.util';
import {
  getDeviceSessionState,
  getSessionState,
  judgeDeviceSession,
  judgeSession,
} from '../../auth/user-active.util';
import { getCorrelationId } from '../../common/context/log-context';
import { PrismaService } from '../../prisma/prisma.service';

import { isSecretRefusal, objectRefusalOf, type Answered } from './refusals';
import { SecuritySignalEmitter } from './signal-emitter';
import { isWebCall } from './web-call-mark';

/** What the realtime rows name as their route. */
const SOCKET_ROUTE = '/socket.io';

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
): UbSignalContext {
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
  adminRouteRefused(request: Request & { user?: { id?: string } }): void {
    const userId = request.user?.id;
    const route = userId ? routeOf(request) : undefined;
    if (!userId || !route || isPrefetch(request)) return;
    const ctx = contextOf(request, route, 403);
    const peer = request.ip;
    this.later(() =>
      this.emitter.emit({ ruleId: 'UB-AUTHZ-001', userId, ctx, peer })
    );
  }

  /** A signed-in account was refused a password, a code or an object (order UB-6d2). */
  requestRefused(
    request: Request & { user?: { id?: string } },
    answer: Answered
  ): void {
    const userId = request.user?.id;
    const route = userId ? routeOf(request) : undefined;
    if (!userId || !route) return;
    const secret = isSecretRefusal(route, answer);
    const object = objectRefusalOf(route, answer);
    if (!(secret || object)) return;
    if (isPrefetch(request) || isWebCall(request.headers)) return;

    const ctx = contextOf(request, route, answer.status);
    const peer = request.ip;
    if (!object) {
      this.later(() =>
        this.emitter.emit({ ruleId: 'UB-AUTH-001', userId, ctx, peer })
      );
      return;
    }
    const id: unknown = object.bodyField
      ? (request.body as Record<string, unknown> | undefined)?.[
          object.bodyField
        ]
      : request.params?.['id'];
    if (typeof id !== 'string' || id === '') return;
    const evidence = {
      field: object.kind,
      valueSha256: createHash('sha256').update(id).digest('hex'),
    };
    this.later(() =>
      this.emitter.emit({
        ruleId: 'UB-AUTHZ-002',
        userId,
        ctx,
        evidence,
        peer,
      })
    );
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
    if (isWebCall(request.headers)) return;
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

  /** A signed-in socket sent an event; this protocol has none from a client. */
  clientEvent(client: Socket, userId: string, event: unknown): void {
    const forwarded = client.handshake.headers['x-forwarded-for'];
    const peer =
      (typeof forwarded === 'string'
        ? forwarded.split(',').pop()?.trim()
        : undefined) || client.handshake.address;
    const excerpt = toUbExcerpt(typeof event === 'string' ? event : '');
    this.later(() =>
      this.emitter.emit({
        ruleId: 'UB-API-004',
        userId,
        ctx: { method: 'GET', route: SOCKET_ROUTE },
        evidence: { matchClass: 'realtime.client-event', excerpt },
        peer,
      })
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
