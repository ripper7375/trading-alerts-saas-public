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
  type UbAuthKind,
  type UbMode,
  type UbRuleId,
  type UbSignalContext,
  type UbSignalDevice,
  type UbSignalEvidence,
  type UbSignalNet,
  type UbSignalSource,
} from '@trading-alerts/types/user-ban';
import {
  isUbAllowlisted,
  newUbSignalId,
  type UbAllowlistEntry,
} from '@trading-alerts/types/user-ban-server';

import { getRedisClient } from '@/lib/redis/client';

import { readConfigRows } from './config-rows';

/** What the caller knows about a request; `actorId` is named only when it is attributable. */
export interface SignalDraft {
  ruleId: UbRuleId;
  actorId: string;
  attributable: boolean;
  ctx: UbSignalContext;
  net: UbSignalNet;
  device: UbSignalDevice;
  /** Default `web-api`. */
  src?: UbSignalSource;
  /** Default `cookie`. */
  authKind?: UbAuthKind;
  evidence?: UbSignalEvidence;
}

/** The caps of design v1.2 §8.1. */
const ACCOUNT_CAP = 20;
/** The rules with a cap of their own. */
const ACCOUNT_CAPS: Partial<Record<UbRuleId, number>> = {
  'UB-CODE-001': 60,
  'UB-AUTHZ-002': 60,
  'UB-REC-001': 60,
  'UB-API-001': 60,
};
const ADDRESS_CAP = 60;
const CAP_KEY_SECONDS = 120;
/** The settings are read at most this often (design §8.7). */
const SETTINGS_TTL_MS = 10_000;
/** How old a cached mode may be for a caller that cannot wait. */
const STALE_MS = 60_000;
/** The longest wait for the kill switch and counters, and for the publish itself. */
const CHECK_TIMEOUT_MS = 1_000;
const PUBLISH_TIMEOUT_MS = 50;

interface Settings {
  mode: UbMode;
  enabled: boolean;
  allowlist: UbAllowlistEntry[];
}

const cache = new Map<UbRuleId, { at: number; settings: Settings }>();
const reading = new Map<UbRuleId, Promise<Settings>>();
const failed = new Map<UbRuleId, number>();

/** Makes the next signal read the settings again. */
export function forgetDetectionSettings(): void {
  cache.clear();
  reading.clear();
  failed.clear();
}

async function fetchSettings(ruleId: UbRuleId): Promise<Settings> {
  const keys = {
    mode: 'user_ban.mode',
    familyMode: `user_ban.mode.family.${getUbRule(ruleId).family}`,
    enabled: `user_ban.rule.${ruleId}.enabled`,
    allowlist: 'user_ban.allowlist',
  };
  const rows = await readConfigRows(Object.values(keys));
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
  cache.set(ruleId, { at: Date.now(), settings });
  return settings;
}

/** The cached settings, or one read shared by everyone asking at the same time. */
function readSettings(ruleId: UbRuleId): Promise<Settings> {
  const cached = cache.get(ruleId);
  if (cached && Date.now() - cached.at < SETTINGS_TTL_MS) {
    return Promise.resolve(cached.settings);
  }
  let pending = reading.get(ruleId);
  if (!pending) {
    pending = fetchSettings(ruleId).finally(() => reading.delete(ruleId));
    reading.set(ruleId, pending);
  }
  return pending;
}

/**
 * Whether the rule's family is being recorded, answered at once from what is cached. An old or
 * missing answer is read again through `later`, after this request.
 */
export function detectionLooksOn(
  ruleId: UbRuleId,
  later: (work: Promise<unknown>) => void
): boolean {
  const cached = cache.get(ruleId);
  const age = cached ? Date.now() - cached.at : Number.POSITIVE_INFINITY;
  const sinceFailure = Date.now() - (failed.get(ruleId) ?? 0);
  if (age >= SETTINGS_TTL_MS && sinceFailure >= SETTINGS_TTL_MS) {
    later(
      readSettings(ruleId).catch(() => {
        failed.set(ruleId, Date.now());
      })
    );
  }
  return age < STALE_MS && modeRunsDetection(cached?.settings.mode ?? 'off');
}

/** The same question answered by the settings themselves. For work that runs after the response. */
export async function detectionIsOn(ruleId: UbRuleId): Promise<boolean> {
  const settings = await readSettings(ruleId);
  return modeRunsDetection(settings.mode) && settings.enabled;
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
      ACCOUNT_CAPS[draft.ruleId] ?? ACCOUNT_CAP,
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
      src: draft.src ?? 'web-api',
      ruleId: draft.ruleId,
      userId: draft.attributable ? draft.actorId : null,
      attributable: draft.attributable,
      authKind: draft.authKind ?? 'cookie',
      ctx: draft.ctx,
      net: draft.net,
      device: draft.device,
      ...(draft.evidence && { evidence: draft.evidence }),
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
