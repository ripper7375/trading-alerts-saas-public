/**
 * `SystemConfig` registry for the user-ban system (design v1.2 §14.3, category `user_ban`).
 *
 * Every key has a type, a default and a validator. NO ROW IS SEEDED (order UB1-4): a reader treats
 * a missing key as its default, and `user_ban.mode` defaults to `off`. `SystemConfig.value` is a
 * string, so `resolveUbConfig` and `validateUbConfigValue` take the stored text and parse it by the
 * entry's `valueType`.
 *
 * The design lists the keys and a few defaults. Defaults it does not state (the per-family mode
 * override, the retention values beyond its table, the signup weights' key names) are UB-1b
 * choices, recorded in the UB-1 order's Deviations.
 *
 * Terminate policy note (design UB-D21): a two-person setting (`terminate.required_approvals` of 2)
 * is ignored, with a warning on the Settings page, while only one `ADMIN` exists. That rule is
 * enforced by the console and the ban service later, not by this registry.
 */

import { z } from 'zod';

import { DEFAULT_UB_MODE, UB_MODES } from './modes';
import { UB_FAMILIES, UB_RULES } from './rules';

export const UB_CONFIG_CATEGORY = 'user_ban' as const;
export const UB_CONFIG_PREFIX = `${UB_CONFIG_CATEGORY}.` as const;

export type UbConfigValueType = 'number' | 'string' | 'boolean' | 'json';

export interface UbConfigEntry {
  /** Full `SystemConfig.key`, always starting with `user_ban.`. */
  readonly key: string;
  readonly category: typeof UB_CONFIG_CATEGORY;
  readonly valueType: UbConfigValueType;
  readonly description: string;
  readonly default: unknown;
  readonly schema: z.ZodType<unknown>;
}

/** Longest an allow-list entry may live (design §8.6). */
export const UB_ALLOWLIST_MAX_DAYS = 30;

const DAY_MS = 86_400_000;

export const UB_SIGNUP_WEIGHT_KEYS = [
  'deviceCookie',
  'email',
  'oauthSubject',
  'fingerprintOs',
  'fingerprintOnly',
  'ipOsBrowser',
  'ip',
  'ipPrefix',
  'asn',
] as const;

export const DEFAULT_SIGNUP_WEIGHTS: Readonly<
  Record<(typeof UB_SIGNUP_WEIGHT_KEYS)[number], number>
> = {
  deviceCookie: 100,
  email: 100,
  oauthSubject: 100,
  fingerprintOs: 85,
  fingerprintOnly: 50,
  ipOsBrowser: 40,
  ip: 20,
  ipPrefix: 8,
  asn: 2,
};

const intIn = (min: number, max: number) => z.number().int().min(min).max(max);

const signupWeightsSchema = z
  .object(
    Object.fromEntries(
      UB_SIGNUP_WEIGHT_KEYS.map((key) => [key, intIn(0, 1000)])
    ) as Record<(typeof UB_SIGNUP_WEIGHT_KEYS)[number], z.ZodNumber>
  )
  .strict();

const allowlistEntrySchema = z
  .object({
    kind: z.enum(['user', 'device', 'cidr']),
    value: z.string().min(1).max(128),
    reason: z.string().min(1).max(500),
    expiresAt: z.string().datetime(),
  })
  .strict();

const allowlistSchema = z.array(allowlistEntrySchema).max(500);

const decoyPathsSchema = z
  .array(z.string().min(5).max(200).startsWith('/api/'))
  .max(500);

const paramsSchema = z.record(z.string(), z.unknown());

const adminIdsSchema = z.array(z.string().min(1).max(64)).max(100);

function entry(
  key: string,
  valueType: UbConfigValueType,
  description: string,
  defaultValue: unknown,
  schema: z.ZodType<unknown>
): UbConfigEntry {
  return {
    key: `${UB_CONFIG_PREFIX}${key}`,
    category: UB_CONFIG_CATEGORY,
    valueType,
    description,
    default: defaultValue,
    schema,
  };
}

const modeSchema = z.enum(UB_MODES);
const familyModeSchema = z.enum(['inherit', ...UB_MODES]);

const staticEntries: UbConfigEntry[] = [
  entry(
    'mode',
    'string',
    'Global mode: off, shadow, enforce_critical or enforce.',
    DEFAULT_UB_MODE,
    modeSchema
  ),
  entry(
    'thresholds.ban',
    'number',
    'Decayed score at or above which a ban is decided (needs family diversity).',
    100,
    intIn(1, 10_000)
  ),
  entry(
    'thresholds.watch',
    'number',
    'Decayed score at or above which a user is shown on the watchlist.',
    50,
    intIn(1, 10_000)
  ),
  entry(
    'half_life_hours',
    'number',
    'Half-life of the decayed score, in hours.',
    6,
    z.number().min(0.5).max(48)
  ),
  entry(
    'family_diversity_min',
    'number',
    'Distinct rule families a score-based ban needs.',
    2,
    intIn(1, UB_FAMILIES.length)
  ),
  entry(
    'storm.max_bans',
    'number',
    'Automatic bans in the storm window that trip the storm breaker.',
    5,
    intIn(1, 1000)
  ),
  entry(
    'storm.window_minutes',
    'number',
    'Length of the storm window, in minutes.',
    10,
    intIn(1, 1440)
  ),
  entry(
    'allowlist',
    'json',
    'Exempt user ids, device ids and CIDR ranges, each with a reason and an expiry of at most 30 days.',
    [],
    allowlistSchema
  ),
  entry(
    'decoy_paths',
    'json',
    'Decoy API paths (design §8.8). Held here, not in code.',
    [],
    decoyPathsSchema
  ),
  entry(
    'identity_capture',
    'boolean',
    'Record the browser an account uses at sign-up and sign-in.',
    false,
    z.boolean()
  ),
  entry(
    'signup_guard',
    'string',
    'What a sign-up that matches the block list meets: off, shadow or enforce.',
    'off',
    z.enum(['off', 'shadow', 'enforce'])
  ),
  entry(
    'signup.block_score',
    'number',
    'Signup score at or above which a signup is blocked.',
    90,
    intIn(1, 1000)
  ),
  entry(
    'signup.review_score',
    'number',
    'Signup score at or above which a signup goes to review.',
    50,
    intIn(1, 1000)
  ),
  entry(
    'signup.weights',
    'json',
    'Weights of the denylist match factors (design §12.3).',
    DEFAULT_SIGNUP_WEIGHTS,
    signupWeightsSchema
  ),
  entry(
    'retention.raw_ip_days',
    'number',
    'Days a raw IP stays in a signal row before it is nulled.',
    90,
    intIn(1, 3650)
  ),
  entry(
    'retention.signals_no_case_days',
    'number',
    'Days a signal without a case is kept.',
    90,
    intIn(1, 3650)
  ),
  entry(
    'retention.signals_unbanned_months',
    'number',
    'Months signals of an unbanned case are kept after resolution.',
    12,
    intIn(1, 120)
  ),
  entry(
    'retention.signals_terminated_months',
    'number',
    'Months signals of a terminated case are kept after resolution.',
    36,
    intIn(1, 120)
  ),
  entry(
    'retention.device_months',
    'number',
    'Months device records and links are kept after last seen.',
    13,
    intIn(1, 120)
  ),
  entry(
    'retention.denylist_ip_months',
    'number',
    'Months an IP-kind denylist entry lives before it expires.',
    12,
    intIn(1, 120)
  ),
  entry(
    'retention.signup_event_months',
    'number',
    'Months blocked-signup events are kept.',
    12,
    intIn(1, 120)
  ),
  entry(
    'retention.case_unbanned_months',
    'number',
    'Months case, appeal and audit rows are kept after an unban.',
    24,
    intIn(1, 240)
  ),
  entry(
    'retention.case_terminated_months',
    'number',
    'Months case, appeal and audit rows are kept after a terminate.',
    60,
    intIn(1, 240)
  ),
  entry(
    'retention.user_minimise_days',
    'number',
    'Days after termination before non-essential profile fields are minimised.',
    30,
    intIn(1, 3650)
  ),
  entry(
    'sla.appeal_hours',
    'number',
    'Appeal review target, in hours.',
    72,
    intIn(1, 720)
  ),
  entry(
    'money.billing_on_ban',
    'string',
    'Billing on an automatic ban: flag_only or pause_collection.',
    'flag_only',
    z.enum(['flag_only', 'pause_collection'])
  ),
  entry(
    'money.billing_on_terminate',
    'string',
    'Billing on a terminate: cancel_after_undo_window, cancel_now or flag_only.',
    'cancel_after_undo_window',
    z.enum(['cancel_after_undo_window', 'cancel_now', 'flag_only'])
  ),
  entry(
    'money.renewal_alert_hours',
    'number',
    'Hours before a renewal at which admins are paged about an unresolved ban.',
    72,
    intIn(1, 720)
  ),
  entry(
    'money.extend_on_false_positive',
    'boolean',
    'Extend the paid period by the ban duration after a false positive.',
    true,
    z.boolean()
  ),
  entry(
    'money.commissions_on_ban',
    'string',
    'Commissions on an automatic ban: hold.',
    'hold',
    z.enum(['hold'])
  ),
  entry(
    'money.commissions_on_terminate',
    'string',
    'Commissions on a terminate: hold_for_review or release.',
    'hold_for_review',
    z.enum(['hold_for_review', 'release'])
  ),
  entry(
    'terminate.required_approvals',
    'number',
    'Approvals a terminate needs. 2 turns on the two-person rule, ignored while only one ADMIN exists.',
    1,
    z.union([z.literal(1), z.literal(2)])
  ),
  entry(
    'terminate.allowed_admin_ids',
    'json',
    'Admin ids allowed to terminate. Empty means every admin.',
    [],
    adminIdsSchema
  ),
  entry(
    'terminate.undo_hours',
    'number',
    'Hours a terminate can be undone.',
    24,
    intIn(1, 168)
  ),
];

const familyEntries: UbConfigEntry[] = UB_FAMILIES.map((family) =>
  entry(
    `mode.family.${family}`,
    'string',
    `Mode override for the ${family} family: inherit or a mode.`,
    'inherit',
    familyModeSchema
  )
);

const ruleEntries: UbConfigEntry[] = UB_RULES.flatMap((rule) => [
  entry(
    `rule.${rule.id}.enabled`,
    'boolean',
    `Whether ${rule.id} runs.`,
    true,
    z.boolean()
  ),
  entry(
    `rule.${rule.id}.points`,
    'number',
    `Points of one ${rule.id} event.`,
    rule.points,
    intIn(0, 1000)
  ),
  entry(
    `rule.${rule.id}.params`,
    'json',
    `Per-rule parameters of ${rule.id} (windows, counts).`,
    {},
    paramsSchema
  ),
]);

export const UB_CONFIG_REGISTRY: readonly UbConfigEntry[] = [
  ...staticEntries,
  ...familyEntries,
  ...ruleEntries,
];

const REGISTRY_BY_KEY: ReadonlyMap<string, UbConfigEntry> = new Map(
  UB_CONFIG_REGISTRY.map((e) => [e.key, e])
);

export function getUbConfigEntry(key: string): UbConfigEntry | undefined {
  return REGISTRY_BY_KEY.get(key);
}

export function isUbConfigKey(key: string): boolean {
  return REGISTRY_BY_KEY.has(key);
}

export type UbConfigParseResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

function parseStored(valueType: UbConfigValueType, raw: string): unknown {
  switch (valueType) {
    case 'number': {
      if (raw.trim() === '') {
        throw new Error('empty number');
      }
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        throw new Error('not a finite number');
      }
      return n;
    }
    case 'boolean':
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      throw new Error('not a boolean');
    case 'json':
      return JSON.parse(raw) as unknown;
    default:
      return raw;
  }
}

/**
 * Validates a value for a write (the Settings page, UB-3). Unknown keys are refused. The error text
 * never echoes the value.
 */
export function validateUbConfigValue(
  key: string,
  raw: string
): UbConfigParseResult {
  const found = REGISTRY_BY_KEY.get(key);
  if (!found) {
    return { ok: false, error: 'unknown user_ban key' };
  }
  let parsed: unknown;
  try {
    parsed = parseStored(found.valueType, raw);
  } catch {
    return { ok: false, error: `value is not a valid ${found.valueType}` };
  }
  const checked = found.schema.safeParse(parsed);
  if (!checked.success) {
    // Not zod's message: for an enum it quotes the rejected value.
    return {
      ok: false,
      error: `value rejected (${checked.error.issues[0]?.code ?? 'invalid'})`,
    };
  }
  return { ok: true, value: checked.data };
}

export interface UbConfigResolved {
  readonly value: unknown;
  /** `invalid` means a stored value failed validation and the default was used instead. */
  readonly source: 'default' | 'stored' | 'invalid';
}

/**
 * Reads a stored value for use. Never throws: a missing row is the default, and a stored value that
 * fails validation also falls back to the default (a bad row must not turn the system on).
 */
export function resolveUbConfig(
  key: string,
  raw: string | null | undefined
): UbConfigResolved {
  const found = REGISTRY_BY_KEY.get(key);
  if (!found) {
    throw new Error('unknown user_ban key');
  }
  if (raw === null || raw === undefined) {
    return { value: found.default, source: 'default' };
  }
  const checked = validateUbConfigValue(key, raw);
  return checked.ok
    ? { value: checked.value, source: 'stored' }
    : { value: found.default, source: 'invalid' };
}

/** The text to store in `SystemConfig.value` for a value of the entry's type. */
export function serializeUbConfigValue(
  valueType: UbConfigValueType,
  value: unknown
): string {
  return valueType === 'json' ? JSON.stringify(value) : String(value);
}

/**
 * Allow-list expiry rule (design §8.6): each entry expires within `UB_ALLOWLIST_MAX_DAYS` of `now`
 * and is not already expired. The registry schema only checks the shape; the write path adds this.
 * Returns the indexes of the offending entries.
 */
export function allowlistExpiryProblems(
  entries: readonly { expiresAt: string }[],
  now: Date
): number[] {
  const latest = now.getTime() + UB_ALLOWLIST_MAX_DAYS * DAY_MS;
  const problems: number[] = [];
  entries.forEach((e, index) => {
    const at = Date.parse(e.expiresAt);
    if (!Number.isFinite(at) || at <= now.getTime() || at > latest) {
      problems.push(index);
    }
  });
  return problems;
}
