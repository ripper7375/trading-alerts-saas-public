import {
  Logger,
  OnApplicationShutdown,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import type { Namespace, Server, Socket } from 'socket.io';

import { decodeNextAuthToken } from '../auth/next-auth-jwt.util';
import {
  forgetSessionState,
  getDeviceSessionState,
  getSessionState,
  judgeDeviceSession,
  judgeSession,
  SESSION_CHECK_UNAVAILABLE_CODE,
  type DeviceSessionLookup,
} from '../auth/user-active.util';
import {
  parseAlertFired,
  type AlertFiredMessage,
} from '../alert-engine/notify-bridge.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import {
  parseUserBanSignal,
  USER_BAN_EVENTS_CHANNEL,
} from '../user-ban/ban-events';
import { SecuritySignals } from '../user-ban/signals/security-signals';
import {
  PRO_TIME_CHANGED_CHANNEL,
  PRO_TIME_CHANGED_EVENT,
  parseProTimeChanged,
} from './pro-time-signal';

const ALERTS_FIRED_CHANNEL = 'alerts:fired';

/** How often the open sockets are checked again (WS-12b). */
const SOCKET_RECHECK_MS = 60_000;

/** What an accepted socket keeps of its token (`client.data`), so it can be judged again. */
interface SocketSession {
  userId: string;
  sid?: string;
  sessionVersion?: number;
  authTime?: number;
  role?: string;
}

/**
 * Derives the `cors.origin` option from `ALLOWED_ORIGINS` (F53 fix).
 *
 * `'*'.split(',')` always produces the array `['*']`, never the bare string
 * `'*'` — and the underlying `cors` package only treats the origin as
 * "allow any" when it is EXACTLY the bare string `'*'` (or falsy); an array
 * falls through to an exact per-element match against the browser's real
 * `Origin` header, which never literally equals `'*'`. That silently
 * rejected every real cross-origin browser connection in production (see
 * `DECISION-LOG.md` F53). Only a real, explicit comma-separated allow-list
 * should ever become an array.
 */
export function resolveRealtimeCorsOrigin(): string | string[] {
  const raw = process.env['ALLOWED_ORIGINS'] ?? '*';
  return raw === '*' ? raw : raw.split(',');
}

/**
 * Realtime delivery gateway (F8, Session 4B-17) — the browser-facing half of
 * the alert-fired pipeline. `NotifyBridgeService` (Session 4B-2/3) publishes
 * to Redis `alerts:fired`; this gateway is the subscriber half, re-emitting
 * to the firing user's room. Replaces the monolith's `lib/websocket/server.ts`
 * (retired this session — never actually reachable in production, see this
 * session's order `## Raw facts` #1-#3).
 *
 * Handshake auth reuses `JwtAuthGuard`'s own NextAuth-JWE verification path
 * (`decodeNextAuthToken`) rather than trusting a bare userId, closing the
 * placeholder-auth gap the old server had (order fact #11).
 *
 * WS-12b: the handshake also checks the device of the token, and every open socket is checked again
 * each minute, so a revoked device or a raised session version loses its socket within about 90 s
 * (30 s cache + 60 s sweep). A socket is not "use": nothing here records activity.
 *
 * @module realtime/realtime.gateway
 */
@WebSocketGateway({
  cors: {
    origin: resolveRealtimeCorsOrigin(),
    credentials: true,
  },
})
export class RealtimeGateway
  implements
    OnGatewayInit<Server>,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy,
    OnApplicationShutdown
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);
  private pubClient?: Redis;
  private subClient?: Redis;
  private alertsSubscriber?: Redis;
  /** The accepted sockets of this process. */
  private readonly sockets = new Set<Socket>();
  private sweepTimer?: NodeJS.Timeout;
  private sweep?: Promise<void>;

  constructor(
    private readonly redisService: RedisService,
    private readonly prisma: PrismaService,
    @Optional() private readonly signals?: SecuritySignals
  ) {}

  async afterInit(server: Server): Promise<void> {
    // Multi-replica fan-out: route room operations across operation-service
    // instances via Redis — mirrors lib/websocket/server.ts's own precedent
    // and docs/SCALING-BULLMQ-AND-SOCKET-ADAPTER.md §2. What arrives on the
    // subscription below is not sent through it (see `deliver`). Dedicated
    // connections (never the shared RedisService client): pub/sub mode
    // can't run normal commands on the same connection, same rationale as
    // RedisService's own header comment re: AlertWorkerService.
    this.pubClient = this.redisService.getClient().duplicate();
    this.subClient = this.pubClient.duplicate();
    const createRedisAdapter = createAdapter(this.pubClient, this.subClient);
    const subscriber = this.subClient;
    // A `function`, not an arrow: socket.io calls it with `new`.
    server.adapter(function (nsp: Namespace) {
      const adapter = createRedisAdapter(nsp);
      const unsubscribe = adapter.close.bind(adapter);
      // The adapter unsubscribes when the server closes and does not handle the result. With Redis
      // unreachable there is nothing to unsubscribe from, and the commands would wait in the
      // connection's queue until they reject, unhandled.
      adapter.close = () => {
        if (subscriber.status === 'ready') void unsubscribe();
      };
      return adapter;
    });

    // Subscriber half of the cross-process bridge — NotifyBridgeService
    // (alert-engine/notify-bridge.service.ts) is the publisher half, and has
    // published to this channel, unconsumed, since Session 4B-2/3. A third
    // dedicated connection, separate from the adapter's own pub/sub pair
    // above (different channels, different purpose — don't couple to the
    // redis-adapter library's internal subscriptions).
    this.alertsSubscriber = this.redisService.getClient().duplicate();
    this.alertsSubscriber.on('message', (channel: string, raw: string) => {
      if (channel === PRO_TIME_CHANGED_CHANNEL) {
        const signal = parseProTimeChanged(raw);
        if (!signal) {
          this.logger.warn(
            `Discarded malformed ${PRO_TIME_CHANGED_CHANNEL} payload`
          );
          return;
        }
        this.deliverProTimeChanged(signal.userId);
        return;
      }
      if (channel === USER_BAN_EVENTS_CHANNEL) {
        this.applyUserBan(raw);
        return;
      }
      if (channel !== ALERTS_FIRED_CHANNEL) return;
      const msg = parseAlertFired(raw);
      if (!msg) {
        this.logger.warn(`Discarded malformed ${ALERTS_FIRED_CHANNEL} payload`);
        return;
      }
      this.deliver(msg);
    });
    await this.alertsSubscriber.subscribe(ALERTS_FIRED_CHANNEL);
    this.logger.log(`Subscribed to ${ALERTS_FIRED_CHANNEL}`);
    // A second subscription on the same connection (PRO countdown, Phase 3).
    await this.alertsSubscriber.subscribe(PRO_TIME_CHANGED_CHANNEL);
    this.logger.log(`Subscribed to ${PRO_TIME_CHANGED_CHANNEL}`);
    // A third: the ban service's events (design §9.3).
    await this.alertsSubscriber.subscribe(USER_BAN_EVENTS_CHANNEL);
    this.logger.log(`Subscribed to ${USER_BAN_EVENTS_CHANNEL}`);

    this.sweepTimer = setInterval(
      () => void this.sweepRevoked(),
      SOCKET_RECHECK_MS
    );
    // The timer alone must not keep the process running.
    this.sweepTimer.unref?.();
  }

  /**
   * Re-emits a fired-alert message to the firing user's room. Exported via
   * instance method (not private-only) so the e2e test can drive it without
   * needing a live NotifyBridgeService publish.
   *
   * `local`, this instance's sockets only: every instance subscribes to the channel itself, so an
   * emit through the Redis adapter would reach each browser once per instance.
   */
  deliver(msg: AlertFiredMessage): void {
    const room = `user:${msg.userId}`;
    this.server.local.to(room).emit('notification', msg.notification);
    if (msg.marker) this.server.local.to(room).emit('alert_fired', msg.marker);
  }

  /**
   * A change of the account's ban state: forget what this process knew, so a reconnect asks Redis
   * again, and drop the open sockets of a banned or terminated user at once.
   */
  private applyUserBan(raw: string): void {
    const signal = parseUserBanSignal(raw);
    if (!signal) {
      this.logger.warn(
        `Discarded malformed ${USER_BAN_EVENTS_CHANNEL} payload`
      );
      return;
    }
    forgetSessionState(signal.userId);
    if (signal.accountStatus === 'ACTIVE') return;
    this.server.in(`user:${signal.userId}`).disconnectSockets(true);
  }

  /**
   * Tells a user's open PRO countdown meters to re-read now (Phase 3). The
   * event carries no data: the browser asks the snapshot API itself.
   * `local` for the same reason as `deliver`.
   */
  deliverProTimeChanged(userId: string): void {
    this.server.local.to(`user:${userId}`).emit(PRO_TIME_CHANGED_EVENT);
  }

  async handleConnection(client: Socket): Promise<void> {
    const accepted = this.watchClientEvents(client);
    const token = client.handshake.auth?.['token'] as string | undefined;
    if (!token) {
      client.emit('error', { message: 'Authentication token required' });
      client.disconnect(true);
      return;
    }

    const secret = process.env['NEXTAUTH_SECRET'];
    if (!secret) {
      // Misconfiguration, not a client error — but still must not silently
      // let the socket sit in an unauthenticated room-less state.
      client.emit('error', { message: 'Auth is not configured' });
      client.disconnect(true);
      return;
    }

    try {
      const claims = await decodeNextAuthToken(token, secret);
      if (!claims.id) {
        client.emit('error', { message: 'Token missing required claims' });
        client.disconnect(true);
        return;
      }
      // Same rule as JwtAuthGuard: a locked account (F21), a token behind the account's session
      // version, an ADMIN session past its 12 hours (CODE-02A) or a revoked device (CODE-02C) gets
      // no new socket. An open one loses it on the next sweep (below).
      const session: SocketSession = {
        userId: claims.id,
        sid: claims.sid,
        sessionVersion: claims.sessionVersion,
        authTime: claims.authTime,
        role: claims.role,
      };
      const checked = await this.checkSession(session);
      if (checked.code !== undefined) {
        client.emit('error', { message: checked.code });
        client.disconnect(true);
        return;
      }
      client.data = { ...session, role: checked.role };
      accepted(claims.id);
      // It may have left while it was being checked: keep no socket that is gone.
      if (!client.connected) return;
      this.sockets.add(client);
      await client.join(`user:${claims.id}`);
      client.emit('authenticated', { success: true, userId: claims.id });
      this.logger.log(`Client ${client.id} authenticated as user ${claims.id}`);

      // F55 diagnostic (4B-18d): Nest's own OnGatewayDisconnect dispatch
      // (web-sockets-controller.js's getConnectionHandler) only ever forwards
      // the bare `client` through its internal Subject — the disconnect
      // `reason` argument socket.io actually provides never reaches
      // handleDisconnect. Listen on the raw client directly instead, per
      // Socket.IO's own documented pattern for this exact case.
      client.on('disconnect', (reason: string) => {
        this.logger.log(
          `[F55] User ${claims.id} disconnected (socket ${client.id}) — reason: ${reason}`
        );
      });
    } catch {
      client.emit('error', { message: 'Invalid or expired token' });
      client.disconnect(true);
    }
  }

  /**
   * Reports to security monitoring what a client sends on a socket; this gateway only sends (order
   * UB-6d1). Returns how to say whose the socket is.
   */
  private watchClientEvents(client: Socket): (userId: string) => void {
    const signals = this.signals;
    if (!signals) return () => undefined;
    let owner: string | undefined;
    let sent: { event: unknown } | undefined;
    let reported = false;
    const report = (): void => {
      if (reported || !owner || !sent) return;
      reported = true;
      signals.clientEvent(client, owner, sent.event);
      // Not kept for the life of the socket.
      sent = undefined;
    };
    client.onAny((event: unknown) => {
      if (reported) return;
      sent ??= { event };
      report();
    });
    return (userId) => {
      owner = userId;
      report();
    };
  }

  /**
   * May this session have (or keep) a socket? `code` is why not. `role` is the account's role as
   * the database has it, or the token's when it cannot be read.
   */
  private async checkSession(
    session: SocketSession
  ): Promise<{ code?: string; role?: string }> {
    const account = await getSessionState(this.prisma, session.userId);
    const verdict = judgeSession(session, account);
    if (!verdict.ok) return { code: verdict.code };

    let row: DeviceSessionLookup | undefined;
    if (typeof session.sid === 'string' && session.sid !== '') {
      // No `touch`: an open socket is not activity (D-21).
      row = await getDeviceSessionState(
        this.prisma,
        session.userId,
        session.sid
      );
      const device = judgeDeviceSession(session, row);
      if (!device.ok) return { code: device.code };
    }

    const role = verdict.state?.role ?? session.role;
    if (role === 'ADMIN' && (account === 'error' || row === 'error')) {
      return { code: SESSION_CHECK_UNAVAILABLE_CODE };
    }
    return { role };
  }

  /** Check every open socket again and drop the ones whose session has ended. One run at a time. */
  sweepRevoked(): Promise<void> {
    this.sweep ??= this.checkSockets().finally(() => {
      this.sweep = undefined;
    });
    return this.sweep;
  }

  private async checkSockets(): Promise<void> {
    for (const client of this.sockets) {
      if (!client.connected) {
        this.sockets.delete(client);
        continue;
      }
      const { code } = await this.checkSession(client.data as SocketSession);
      if (code !== undefined) {
        client.emit('error', { message: code });
        client.disconnect(true);
        this.sockets.delete(client);
      }
    }
  }

  handleDisconnect(client: Socket): void {
    this.sockets.delete(client);
    const userId = client.data?.userId as string | undefined;
    this.logger.log(
      userId
        ? `User ${userId} disconnected (socket ${client.id})`
        : `Unauthenticated client disconnected (socket ${client.id})`
    );
  }

  onModuleDestroy(): void {
    clearInterval(this.sweepTimer);
  }

  // NOT in onModuleDestroy: Nest closes the websocket server after it, and socket.io's Redis adapter
  // unsubscribes while it closes. On a connection already quit that rejects with "Connection is
  // closed.", unhandled, and the process dies in the middle of its shutdown.
  async onApplicationShutdown(): Promise<void> {
    await Promise.all(
      [this.pubClient, this.subClient, this.alertsSubscriber]
        .filter((client): client is Redis => Boolean(client))
        .map((client) => client.quit())
    );
  }
}
