/**
 * Publishes one security signal of this service to the `ub:sig` stream (design v1.2 §8.1, order
 * UB-6d1), after the checks the web emitter makes: the mode, the allow-list, the kill switch and
 * the caps, and that the account is not an administrator. It reads the database and writes only
 * to Redis. Nothing here throws, and a failure drops the signal.
 */

import { createHash } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

import {
  KILL_KEY,
  SIGNAL_FIELD,
  SIGNAL_STREAM,
  SIGNAL_STREAM_MAXLEN,
  buildEnvelope,
  isAllowlisted,
  resolveSettings,
  settingKeys,
  type MoneySignal,
  type SignalRuleId,
  type SignalSettings,
} from './signal-contract';

/** The caps of one minute (design §8.1). */
const ACCOUNT_CAP = 20;
const ACCOUNT_CAPS: Partial<Record<SignalRuleId, number>> = {
  'UB-API-001': 60,
  'UB-AUTHZ-002': 60,
};
const ADDRESS_CAP = 60;
const CAP_KEY_SECONDS = 120;
/** The settings are read at most this often (design §8.7). */
const SETTINGS_TTL_MS = 10_000;
/** The longest wait for the kill switch and counters, and for the publish itself. */
const CHECK_TIMEOUT_MS = 1_000;
const PUBLISH_TIMEOUT_MS = 50;

/** What settings that cannot be read stand for. */
const OFF: SignalSettings = { mode: 'off', enabled: false, allowlist: [] };

/** `work`, or a rejection after `ms`. What was sent may still arrive. */
async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const shortHash = (value: string): string =>
  createHash('sha256').update(value).digest('hex').slice(0, 24);

@Injectable()
export class SecuritySignalEmitter {
  private readonly logger = new Logger(SecuritySignalEmitter.name);
  private readonly cache = new Map<
    SignalRuleId,
    { until: number; settings: Promise<SignalSettings> }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  /** Whether the rule is being recorded. */
  async isOn(ruleId: SignalRuleId): Promise<boolean> {
    const settings = await this.settings(ruleId);
    return settings.mode !== 'off' && settings.enabled;
  }

  async emit(signal: MoneySignal): Promise<void> {
    try {
      const { ruleId, userId } = signal;
      if (!(await this.isOn(ruleId))) return;
      const { allowlist } = await this.settings(ruleId);
      if (isAllowlisted(allowlist, userId)) return;
      if (!(await this.withinCaps(signal))) return;
      if (!(await this.isNotAnAdministrator(userId))) return;

      await within(
        this.redis
          .getClient()
          .xadd(
            SIGNAL_STREAM,
            'MAXLEN',
            '~',
            SIGNAL_STREAM_MAXLEN,
            '*',
            SIGNAL_FIELD,
            JSON.stringify(buildEnvelope(signal))
          ),
        PUBLISH_TIMEOUT_MS
      );
    } catch (error) {
      this.dropped(error);
    }
  }

  private dropped(error: unknown): void {
    // The kind only: a database or Redis message can quote the values it was given.
    this.logger.warn(
      `a signal was dropped: ${error instanceof Error ? error.name : 'unknown'}`
    );
  }

  private settings(ruleId: SignalRuleId): Promise<SignalSettings> {
    const cached = this.cache.get(ruleId);
    if (cached && cached.until > Date.now()) return cached.settings;
    // The read is shared by everyone asking, and a failed one is not repeated at once.
    const settings = this.read(ruleId).catch((error: unknown) => {
      this.dropped(error);
      return OFF;
    });
    this.cache.set(ruleId, { until: Date.now() + SETTINGS_TTL_MS, settings });
    return settings;
  }

  private async read(ruleId: SignalRuleId): Promise<SignalSettings> {
    const rows = await this.prisma.systemConfig.findMany({
      where: { key: { in: Object.values(settingKeys(ruleId)) } },
      select: { key: true, value: true },
    });
    return resolveSettings(
      ruleId,
      new Map(rows.map((row) => [row.key, row.value]))
    );
  }

  /** False while the kill switch is set or a cap is used up. */
  private async withinCaps(signal: MoneySignal): Promise<boolean> {
    const minute = Math.floor(Date.now() / 60_000);
    const caps: Array<[key: string, limit: number]> = [
      [
        `ub:rl:sig:ip:${shortHash(signal.peer ?? 'unknown')}:${minute}`,
        ADDRESS_CAP,
      ],
      [
        `ub:rl:sig:user:${signal.userId}:${signal.ruleId}:${minute}`,
        ACCOUNT_CAPS[signal.ruleId] ?? ACCOUNT_CAP,
      ],
    ];
    const pipeline = this.redis.getClient().pipeline().exists(KILL_KEY);
    for (const [key] of caps) {
      pipeline.incr(key).expire(key, CAP_KEY_SECONDS);
    }
    const replies = await within(pipeline.exec(), CHECK_TIMEOUT_MS);
    if (!replies || replies.some(([error]) => error)) return false;

    const killed = Number(replies[0]![1]) > 0;
    return (
      !killed &&
      caps.every(([, limit], i) => Number(replies[1 + i * 2]![1]) <= limit)
    );
  }

  /** The role as the database has it now; false too for an account that is gone. */
  private async isNotAnAdministrator(userId: string): Promise<boolean> {
    const account = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    return account !== null && account.role !== 'ADMIN';
  }
}
