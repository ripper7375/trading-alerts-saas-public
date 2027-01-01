/**
 * This service's copy of what a security signal is (order UB-6d1): money-service takes no
 * dependency on `@trading-alerts/types`, so its image builds from this folder alone. The root
 * contract test `__tests__/lib/user-ban/money-signal-contract.test.ts` holds it to the shared
 * definitions; change both together.
 */

import { randomBytes } from 'node:crypto';

import { z } from 'zod';

export const SIGNAL_VERSION = 1;
export const SIGNAL_STREAM = 'ub:sig';
export const SIGNAL_STREAM_MAXLEN = 200_000;
export const SIGNAL_FIELD = 'e';
export const KILL_KEY = 'ub:kill';

export const SIGNAL_MODES = [
  'off',
  'shadow',
  'enforce_critical',
  'enforce',
] as const;
export type SignalMode = (typeof SIGNAL_MODES)[number];

/** The rules this service reports, each with its family. */
export const SIGNAL_RULES = {
  'UB-AUTHZ-001': 'AUTHZ',
  'UB-AUTHZ-002': 'AUTHZ',
  'UB-AUTH-002': 'AUTH',
  'UB-API-001': 'API',
} as const;
export type SignalRuleId = keyof typeof SIGNAL_RULES;

export interface SignalContext {
  method: string;
  /** The route template, never the address that was asked. */
  route: string;
  status: number;
  requestId?: string;
}

export interface MoneySignal {
  ruleId: SignalRuleId;
  /** Named by a verified token. */
  userId: string;
  ctx: SignalContext;
  evidence?: { matchClass?: string; field?: string; valueSha256?: string };
  /** The caller's address: only bounds a flood, and is never published. */
  peer?: string;
}

export function settingKeys(ruleId: SignalRuleId) {
  return {
    mode: 'user_ban.mode',
    familyMode: `user_ban.mode.family.${SIGNAL_RULES[ruleId]}`,
    enabled: `user_ban.rule.${ruleId}.enabled`,
    allowlist: 'user_ban.allowlist',
  };
}

const allowlistSchema = z
  .array(
    z
      .object({
        kind: z.enum(['user', 'device', 'cidr']),
        value: z.string().min(1).max(128),
        reason: z.string().min(1).max(500),
        expiresAt: z.string().datetime(),
      })
      .strict()
  )
  .max(500);
export type AllowlistEntry = z.infer<typeof allowlistSchema>[number];

export interface SignalSettings {
  mode: SignalMode;
  enabled: boolean;
  allowlist: AllowlistEntry[];
}

const modeOf = (raw: string | undefined): SignalMode | undefined =>
  SIGNAL_MODES.find((mode) => mode === raw);

function allowlistOf(raw: string | undefined): AllowlistEntry[] {
  if (raw === undefined) return [];
  try {
    const parsed = allowlistSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

/** The settings of a rule from its stored rows. A missing or unreadable row is its default. */
export function resolveSettings(
  ruleId: SignalRuleId,
  rows: ReadonlyMap<string, string>
): SignalSettings {
  const keys = settingKeys(ruleId);
  const global = modeOf(rows.get(keys.mode)) ?? 'off';
  const family = modeOf(rows.get(keys.familyMode));
  return {
    // A global `off` is off for every family; otherwise a family's own mode wins.
    mode: global === 'off' ? 'off' : (family ?? global),
    enabled: rows.get(keys.enabled) !== 'false',
    allowlist: allowlistOf(rows.get(keys.allowlist)),
  };
}

/**
 * Whether the account is on the allow-list now. This service publishes no device and no address,
 * so only an entry that names the account can match.
 */
export function isAllowlisted(
  entries: readonly AllowlistEntry[],
  userId: string,
  now: number = Date.now()
): boolean {
  return entries.some(
    (entry) =>
      Date.parse(entry.expiresAt) > now &&
      entry.kind === 'user' &&
      entry.value === userId
  );
}

/** Crockford base 32. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function encode(value: bigint, length: number): string {
  let rest = value;
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out = ALPHABET[Number(rest & BigInt(31))]! + out;
    rest >>= BigInt(5);
  }
  return out;
}

/** A ULID: 10 characters of milliseconds followed by 16 random ones. */
export function newSignalId(nowMs: number = Date.now()): string {
  const random = BigInt(`0x${randomBytes(10).toString('hex')}`);
  return encode(BigInt(nowMs), 10) + encode(random, 16);
}

/** The record the engine reads. */
export function buildEnvelope(signal: MoneySignal, nowMs: number = Date.now()) {
  return {
    v: SIGNAL_VERSION,
    id: newSignalId(nowMs),
    ts: new Date(nowMs).toISOString(),
    src: 'money-service',
    ruleId: signal.ruleId,
    userId: signal.userId,
    attributable: true,
    authKind: 'bearer',
    ctx: signal.ctx,
    net: { ip: null, ipSource: null },
    ...(signal.evidence && { evidence: signal.evidence }),
  };
}
