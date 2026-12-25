import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import Redis, { type RedisOptions } from 'ioredis';

import { setGateRedis } from '../auth/user-active.util';

// Session 4B-2: shared Redis provider for the alert-engine module (dispatcher
// publish, state-store ops connections). Same connection options as the
// monolith's lib/redis/client.ts singleton (getRedisClient) — retry/backoff,
// lazy connect — so operation-service's Redis behavior matches the ported
// code's original assumptions. This is distinct from AlertWorkerService's
// own two DEDICATED connections (subscriber + ops, File 12) — pub/sub mode
// can't run normal commands on the same connection, matching the source's
// own `worker.ts` topology exactly; this shared client is for the
// non-pub/sub uses (dispatcher publish, alert-queue's BullMQ connections
// build their own from REDIS_URL directly, matching source).
const REDIS_OPTIONS: RedisOptions = {
  maxRetriesPerRequest: 3,
  // Bounded backoff that never gives up. ioredis stops reconnecting for good
  // when retryStrategy returns null, so the old `if (times > 10) return null`
  // left this client (and everything on it: the alert dispatcher, quota
  // counters, RealtimeGateway) dead after a Redis restart longer than ~27 s
  // until the process itself was restarted.
  retryStrategy: (times: number): number => Math.min(times * 500, 30000),
  enableReadyCheck: true,
  lazyConnect: true,
};

export interface TrackAiTokenUsageResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  currentUsage: number;
}

/** 35 days, so a mid-month TTL refresh never clips before the month's own quota resets */
const AI_TOKEN_TTL_SECONDS = 35 * 24 * 60 * 60;

@Injectable()
export class RedisService implements OnApplicationShutdown {
  private readonly client: Redis;

  constructor() {
    this.client = new Redis(
      process.env['REDIS_URL'] ?? 'redis://localhost:6379',
      REDIS_OPTIONS
    );
    this.client.on('error', (error: Error) => {
      console.error('[RedisService] client error:', error.message);
    });
    // The ban gate of user-active.util.ts reads this client (UB-2a).
    setGateRedis(this.client);
  }

  getClient(): Redis {
    return this.client;
  }

  /**
   * Track AI token usage against a monthly quota (Session 11-3, Core Area 4).
   * Mirrors the monolith's lib/rate-limit.ts trackAiTokenUsage() -- identical
   * key pattern (`ratelimit:ai_tokens:{userId}:{yearMonth}`) and atomic
   * INCRBY + 35-day-TTL-on-first-write semantics, so both sides of the split
   * enforce one shared quota counter per user per month, not two independent
   * ones.
   */
  async trackAiTokenUsage(
    userId: string,
    tokensUsed: number,
    monthlyQuota: number
  ): Promise<TrackAiTokenUsageResult> {
    const yearMonth = new Date().toISOString().slice(0, 7);
    const key = `ratelimit:ai_tokens:${userId}:${yearMonth}`;

    const currentUsage = await this.client.incrby(key, tokensUsed);

    const ttl = await this.client.ttl(key);
    if (ttl === -1) {
      await this.client.expire(key, AI_TOKEN_TTL_SECONDS);
    }

    const allowed = currentUsage < monthlyQuota;

    return {
      allowed,
      limit: monthlyQuota,
      remaining: Math.max(0, monthlyQuota - currentUsage),
      currentUsage,
    };
  }

  // After the HTTP and websocket servers have closed (like PrismaService): requests that are still
  // draining, and queue jobs the worker is finishing, still use this client.
  async onApplicationShutdown(): Promise<void> {
    await this.client.quit();
  }
}
