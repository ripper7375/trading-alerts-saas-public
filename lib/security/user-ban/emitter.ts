/**
 * Publishes one security signal to the `ub:sig` stream (design v1.2 §8.1): the mode, the
 * allow-list, the kill switch and the caps first, then one `XADD`. Meant to run after the response.
 * Nothing here throws, and a failure drops the signal.
 *
 * @module lib/security/user-ban/emitter
 */

import 'server-only';

import { createHash } from 'node:crypto';

import {
  UB_ENVELOPE_VERSION,
  UB_KILL_KEY,
  UB_SIGNAL_FIELD,
  UB_SIGNAL_STREAM,
  UB_SIGNAL_STREAM_MAXLEN,
  effectiveUbMode,
  getUbRule,
  modeRunsDetection,
  parseUbSignalEnvelope,
  resolveUbConfig,
  type UbMode,
  type UbRuleId,
  type UbSignalContext,
  type UbSignalDevice,
  type UbSignalNet,
} from '@trading-alerts/types/user-ban';
import {
  isUbAllowlisted,
  newUbSignalId,
  type UbAllowlistEntry,
} from '@trading-alerts/types/user-ban-server';

import { prisma } from '@/lib/db/prisma';
import { getRedisClient } from '@/lib/redis/client';

/** What the caller knows about a request; `actorId` is named only when it is attributable. */
export interface SignalDraft {
  ruleId: UbRuleId;
  actorId: string;
  attributable: boolean;
  ctx: UbSignalContext;
  net: UbSignalNet;
  device: UbSignalDevice;
}

/** The caps of design v1.2 §8.1. */
const ACCOUNT_CAP = 20;
const ADDRESS_CAP = 60;
const CAP_KEY_SECONDS = 120;
/** The settings are read at most this often (design §8.7). */
const SETTINGS_TTL_MS = 10_000;
/** The longest wait for the kill switch and counters, and for the publish itself. */
const CHECK_TIMEOUT_MS = 1_000;
const PUBLISH_TIMEOUT_MS = 50;

interface Settings {
  mode: UbMode;
  enabled: boolean;
  allowlist: UbAllowlistEntry[];
}

const cache = new Map<UbRuleId, { until: number; settings: Settings }>();

/** Makes the next signal read the settings again. */
export function forgetDetectionSettings(): void {
  cache.clear();
}

async function readSettings(ruleId: UbRuleId): Promise<Settings> {
  const cached = cache.get(ruleId);
  if (cached && cached.until > Date.now()) return cached.settings;

  const keys = {
    mode: 'user_ban.mode',
    familyMode: `user_ban.mode.family.${getUbRule(ruleId).family}`,
    enabled: `user_ban.rule.${ruleId}.enabled`,
    allowlist: 'user_ban.allowlist',
  };
  const rows = await prisma.systemConfig.findMany({
    where: { key: { in: Object.values(keys) } },
    select: { key: true, value: true },
  });
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  const read = <T>(key: string): T =>
    resolveUbConfig(key, byKey.get(key)).value as T;

  const settings: Settings = {
    mode: effectiveUbMode(
      read<UbMode>(keys.mode),
      read<UbMode | 'inherit'>(keys.familyMode)
    ),
    enabled: read<boolean>(keys.enabled),
    allowlist: read<UbAllowlistEntry[]>(keys.allowlist),
  };
  cache.set(ruleId, { until: Date.now() + SETTINGS_TTL_MS, settings });
  return settings;
}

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

/** False while the kill switch is set or a cap is used up. */
async function mayPublish(draft: SignalDraft): Promise<boolean> {
  const minute = Math.floor(Date.now() / 60_000);
  const caps: Array<[key: string, limit: number]> = [
    [
      `ub:rl:sig:ip:${shortHash(draft.net.ip ?? 'unknown')}:${minute}`,
      ADDRESS_CAP,
    ],
  ];
  if (draft.attributable) {
    caps.push([
      `ub:rl:sig:user:${draft.actorId}:${draft.ruleId}:${minute}`,
      ACCOUNT_CAP,
    ]);
  }

  const pipeline = getRedisClient().pipeline().exists(UB_KILL_KEY);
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

export async function emitSignal(draft: SignalDraft): Promise<void> {
  try {
    const settings = await readSettings(draft.ruleId);
    if (!modeRunsDetection(settings.mode) || !settings.enabled) return;
    const exempt = isUbAllowlisted(settings.allowlist, {
      userId: draft.actorId,
      deviceId: draft.device.did,
      ip: draft.net.ip,
    });
    if (exempt || !(await mayPublish(draft))) return;

    const envelope = parseUbSignalEnvelope({
      v: UB_ENVELOPE_VERSION,
      id: newUbSignalId(),
      ts: new Date().toISOString(),
      src: 'web-api',
      ruleId: draft.ruleId,
      userId: draft.attributable ? draft.actorId : null,
      attributable: draft.attributable,
      authKind: 'cookie',
      ctx: draft.ctx,
      net: draft.net,
      device: draft.device,
    });
    if (!envelope.success) {
      console.warn('[security] a signal did not fit its schema');
      return;
    }
    await within(
      getRedisClient().xadd(
        UB_SIGNAL_STREAM,
        'MAXLEN',
        '~',
        UB_SIGNAL_STREAM_MAXLEN,
        '*',
        UB_SIGNAL_FIELD,
        JSON.stringify(envelope.data)
      ),
      PUBLISH_TIMEOUT_MS
    );
  } catch (error) {
    // The kind only: a database or Redis message can quote the values it was given.
    console.warn(
      '[security] a signal was dropped:',
      error instanceof Error ? error.name : 'unknown'
    );
  }
}
