/**
 * Free sample program settings: the single reader for the `sample_code_*` and `trial_abuse.*`
 * SystemConfig keys (`category: 'sample_code'`, blueprint §6.1, defaults approved by Davin
 * 2026-12-22).
 *
 * None of these is money, so every key has a code default: a missing row reads as `default`, an
 * unparseable or out-of-bounds row as `invalid` (the default applies). The program is off unless
 * the row says `true`, and env `SAMPLE_CODE_PROGRAM_ENABLED=false` overrides a switched-on row
 * (it can only switch off). `isSampleCodeProgramEnabled()` answers `false` when the database
 * cannot be read.
 *
 * Issuing codes is not gated on the switch: codes are only redeemable once redemption ships and
 * the program is on.
 *
 * The link check (`sample_code_link_check_*`) has its own two switches, both off by default:
 * `enabled` collects and records, `enforce` also refuses. Its exempt list is a `string` setting:
 * user ids separated by commas.
 *
 * The `trial_abuse.*` keys are read by `operation-service` (`src/trial-abuse`), which keeps its
 * own copy of their keys, defaults and bounds; a test compares the two. The mode is off unless
 * the row says `shadow` (records findings) or `enforce` (also ends samples and suspends
 * accounts). The smallest group that is suspended can only be raised, and the daily limit only
 * lowered.
 *
 * @module lib/sample-code/config
 */

import 'server-only';

import type { PrismaClient } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

/** SystemConfig.category of every free-sample row. */
export const SAMPLE_CODE_SETTINGS_CATEGORY = 'sample_code';

/** `SystemConfigHistory.oldValue` is NOT NULL: written on the first write of a key. */
export const SAMPLE_CODE_UNSET_OLD_VALUE = '(unset)';

export type SampleCodeNumberSettingName =
  | 'trialDays'
  | 'ttlDays'
  | 'maxBatchSize'
  | 'maxOutstandingPerReseller'
  | 'maxRedemptionsPerDevice'
  | 'ipAlertThreshold24h'
  | 'ipBlockThreshold24h'
  | 'trialAbuseSuccessionDays'
  | 'trialAbuseMaxClusterSize'
  | 'trialAbuseMinBanClusterSize'
  | 'trialAbuseMaxActionsPerDay';

export type SampleCodeBooleanSettingName =
  | 'enabled'
  | 'linkCheckEnabled'
  | 'linkCheckEnforce';

export type SampleCodeStringSettingName = 'linkCheckExemptUserIds';

export type SampleCodeChoiceSettingName = 'trialAbuseMode';

export type SampleCodeSettingName =
  | SampleCodeBooleanSettingName
  | SampleCodeNumberSettingName
  | SampleCodeStringSettingName
  | SampleCodeChoiceSettingName;

export interface BooleanSampleCodeSettingDefinition {
  key: string;
  valueType: 'boolean';
  default: boolean;
  description: string;
}

/** Whole numbers only. */
export interface NumberSampleCodeSettingDefinition {
  key: string;
  valueType: 'number';
  default: number;
  min: number;
  max: number;
  description: string;
}

/** A list of user ids, stored as one comma-separated string. */
export interface StringSampleCodeSettingDefinition {
  key: string;
  valueType: 'string';
  default: string;
  maxIds: number;
  description: string;
}

/** One of a fixed list of words (stored as `string`, like the reseller settings' choices). */
export interface ChoiceSampleCodeSettingDefinition {
  key: string;
  valueType: 'string';
  default: string;
  options: readonly string[];
  description: string;
}

export type SampleCodeSettingDefinition =
  | BooleanSampleCodeSettingDefinition
  | NumberSampleCodeSettingDefinition
  | StringSampleCodeSettingDefinition
  | ChoiceSampleCodeSettingDefinition;

/** A user id (cuid and the like): nothing that could be an address or a name. */
const USER_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export const SAMPLE_CODE_SETTING_DEFINITIONS: Record<
  SampleCodeBooleanSettingName,
  BooleanSampleCodeSettingDefinition
> &
  Record<SampleCodeNumberSettingName, NumberSampleCodeSettingDefinition> &
  Record<SampleCodeStringSettingName, StringSampleCodeSettingDefinition> &
  Record<SampleCodeChoiceSettingName, ChoiceSampleCodeSettingDefinition> = {
  enabled: {
    key: 'sample_code_program_enabled',
    valueType: 'boolean',
    default: false,
    description:
      'Master switch of the free sample program (env SAMPLE_CODE_PROGRAM_ENABLED=false overrides). Independent of the reseller switch.',
  },
  trialDays: {
    key: 'sample_code_trial_days',
    valueType: 'number',
    default: 7,
    min: 1,
    max: 30,
    description:
      'PRO trial length of a sample, copied into each batch at issue. Keep 7 unless the texts that say "7-day" change too.',
  },
  ttlDays: {
    key: 'sample_code_ttl_days',
    valueType: 'number',
    default: 60,
    min: 7,
    max: 365,
    description: 'Days after issue on which an unredeemed code stops working.',
  },
  maxBatchSize: {
    key: 'sample_code_max_batch_size',
    valueType: 'number',
    default: 100,
    min: 1,
    max: 500,
    description: 'Most codes one batch may hold.',
  },
  maxOutstandingPerReseller: {
    key: 'sample_code_max_outstanding_per_reseller',
    valueType: 'number',
    default: 50,
    min: 0,
    max: 1000,
    description: 'Most unused, unexpired codes one reseller may hold.',
  },
  maxRedemptionsPerDevice: {
    key: 'sample_code_max_redemptions_per_device',
    valueType: 'number',
    default: 1,
    min: 0,
    max: 10,
    description:
      'Samples one device may redeem in 90 days (the hash retention window); 0 = no device limit.',
  },
  ipAlertThreshold24h: {
    key: 'sample_code_ip_alert_threshold_24h',
    valueType: 'number',
    default: 3,
    min: 0,
    max: 100,
    description:
      'Redemptions from one IP in 24 hours that raise a fraud alert (no block).',
  },
  ipBlockThreshold24h: {
    key: 'sample_code_ip_block_threshold_24h',
    valueType: 'number',
    default: 10,
    min: 0,
    max: 1000,
    description:
      'Redemptions from one IP in 24 hours that are refused. Keep high: mobile carriers share IPs.',
  },
  linkCheckEnabled: {
    key: 'sample_code_link_check_enabled',
    valueType: 'boolean',
    default: false,
    description:
      'Link check: collect device characteristics at redemption and record links to earlier samples. Publish the privacy text first.',
  },
  linkCheckEnforce: {
    key: 'sample_code_link_check_enforce',
    valueType: 'boolean',
    default: false,
    description:
      'Link check: also refuse a sample strongly linked to another account. Needs the link check switched on; read its records first.',
  },
  linkCheckExemptUserIds: {
    key: 'sample_code_link_check_exempt_user_ids',
    valueType: 'string',
    default: '',
    maxIds: 50,
    description:
      'Up to 50 user ids (comma separated) whose redemptions are not compared: never refused, no alert.',
  },
  trialAbuseMode: {
    key: 'trial_abuse.mode',
    valueType: 'string',
    default: 'off',
    options: ['off', 'shadow', 'enforce'],
    description:
      'Free sample review, hourly: off reads and writes nothing; shadow records findings as fraud alerts and changes no account; enforce also ends extra samples and suspends accounts by itself, unless the user-ban kill switch is on.',
  },
  trialAbuseSuccessionDays: {
    key: 'trial_abuse.succession_days',
    valueType: 'number',
    default: 14,
    min: 0,
    max: 90,
    description: 'Free sample review: the follow-on window in days.',
  },
  trialAbuseMaxClusterSize: {
    key: 'trial_abuse.max_cluster_size',
    valueType: 'number',
    default: 50,
    min: 2,
    max: 500,
    description:
      'Free sample review: a group of more accounts than this is left to Admin.',
  },
  trialAbuseMinBanClusterSize: {
    key: 'trial_abuse.min_ban_cluster_size',
    valueType: 'number',
    default: 3,
    min: 3,
    max: 500,
    description:
      'Free sample review, enforce: the smallest group of accounts that is suspended.',
  },
  trialAbuseMaxActionsPerDay: {
    key: 'trial_abuse.max_actions_per_day',
    valueType: 'number',
    default: 5,
    min: 1,
    max: 5,
    description:
      'Free sample review, enforce: how many accounts may be acted on in 24 hours; the rest are left to Admin.',
  },
};

export const SAMPLE_CODE_SETTING_NAMES: SampleCodeSettingName[] = [
  'enabled',
  'trialDays',
  'ttlDays',
  'maxBatchSize',
  'maxOutstandingPerReseller',
  'maxRedemptionsPerDevice',
  'ipAlertThreshold24h',
  'ipBlockThreshold24h',
  'linkCheckEnabled',
  'linkCheckEnforce',
  'linkCheckExemptUserIds',
  'trialAbuseMode',
  'trialAbuseSuccessionDays',
  'trialAbuseMaxClusterSize',
  'trialAbuseMinBanClusterSize',
  'trialAbuseMaxActionsPerDay',
];

export const SAMPLE_CODE_SETTING_KEY_LIST: string[] =
  SAMPLE_CODE_SETTING_NAMES.map(
    (name) => SAMPLE_CODE_SETTING_DEFINITIONS[name].key
  );

export type SampleCodeSettingValue = boolean | number | string;

export type SampleCodeSettingSource = 'database' | 'default' | 'invalid';

export interface SampleCodeSettingRow {
  key: string;
  value: string;
}

export interface ResolvedSampleCodeSetting<T extends SampleCodeSettingValue> {
  key: string;
  value: T;
  source: SampleCodeSettingSource;
  /** The stored text when `source === 'invalid'`. */
  invalidStoredValue?: string;
}

export interface ResolvedSampleCodeSettings {
  settings: Record<
    SampleCodeBooleanSettingName,
    ResolvedSampleCodeSetting<boolean>
  > &
    Record<SampleCodeNumberSettingName, ResolvedSampleCodeSetting<number>> &
    Record<
      SampleCodeStringSettingName | SampleCodeChoiceSettingName,
      ResolvedSampleCodeSetting<string>
    >;
  /** DB switch (default false). */
  enabled: boolean;
  /** true when env SAMPLE_CODE_PROGRAM_ENABLED === 'false' in THIS deployment. */
  envKillSwitch: boolean;
  /** enabled && !envKillSwitch */
  effectiveEnabled: boolean;
}

/** Parse one stored value; undefined when unparseable or out of bounds. Never throws. */
export function parseSampleCodeSettingValue(
  name: SampleCodeSettingName,
  raw: string
): SampleCodeSettingValue | undefined {
  const definition: SampleCodeSettingDefinition =
    SAMPLE_CODE_SETTING_DEFINITIONS[name];
  const text = String(raw).trim();
  if (definition.valueType === 'boolean') {
    const lowered = text.toLowerCase();
    if (lowered === 'true') return true;
    if (lowered === 'false') return false;
    return undefined;
  }
  if (definition.valueType === 'string') {
    if ('options' in definition) {
      const word = text.toLowerCase();
      return definition.options.includes(word) ? word : undefined;
    }
    const ids = [...new Set(text.split(/[\s,]+/).filter(Boolean))];
    if (ids.length > definition.maxIds) return undefined;
    if (!ids.every((id) => USER_ID_PATTERN.test(id))) return undefined;
    return ids.join(',');
  }
  if (text === '') return undefined;
  const value = Number(text);
  if (!Number.isInteger(value)) return undefined;
  if (value < definition.min || value > definition.max) return undefined;
  return value;
}

/** Resolve every key from the SystemConfig rows (pure). */
export function resolveSampleCodeSettings(
  rows: SampleCodeSettingRow[],
  envProgramEnabled: string | undefined
): ResolvedSampleCodeSettings {
  const byKey = new Map(rows.map((row) => [row.key, row.value]));

  const resolve = (
    name: SampleCodeSettingName
  ): ResolvedSampleCodeSetting<SampleCodeSettingValue> => {
    const definition = SAMPLE_CODE_SETTING_DEFINITIONS[name];
    const raw = byKey.get(definition.key);
    if (raw === undefined) {
      return {
        key: definition.key,
        value: definition.default,
        source: 'default',
      };
    }
    const parsed = parseSampleCodeSettingValue(name, raw);
    if (parsed === undefined) {
      return {
        key: definition.key,
        value: definition.default,
        source: 'invalid',
        invalidStoredValue: raw,
      };
    }
    return { key: definition.key, value: parsed, source: 'database' };
  };

  const settings = Object.fromEntries(
    SAMPLE_CODE_SETTING_NAMES.map((name) => [name, resolve(name)])
  ) as unknown as ResolvedSampleCodeSettings['settings'];

  const enabled = settings.enabled.value === true;
  const envKillSwitch = envProgramEnabled === 'false';
  return {
    settings,
    enabled,
    envKillSwitch,
    effectiveEnabled: enabled && !envKillSwitch,
  };
}

/** Optimistic-concurrency version: ISO max(updatedAt) of the rows, or null when none exist. */
export function computeSettingsVersion(
  rows: Array<{ updatedAt: Date }>
): string | null {
  let latest: Date | null = null;
  for (const row of rows) {
    if (!latest || row.updatedAt > latest) latest = row.updatedAt;
  }
  return latest ? latest.toISOString() : null;
}

type SystemConfigReader = Pick<PrismaClient, 'systemConfig'>;

/** Uncached. A failed read propagates: the caller never makes settings up. */
export async function getSampleCodeSettings(
  client: SystemConfigReader = prisma
): Promise<ResolvedSampleCodeSettings> {
  const rows = await client.systemConfig.findMany({
    where: { key: { in: SAMPLE_CODE_SETTING_KEY_LIST } },
    select: { key: true, value: true },
  });
  return resolveSampleCodeSettings(
    rows,
    process.env['SAMPLE_CODE_PROGRAM_ENABLED']
  );
}

/** Fail-closed program switch: a database failure answers `false`, never "on". */
export async function isSampleCodeProgramEnabled(
  client: SystemConfigReader = prisma
): Promise<boolean> {
  try {
    return (await getSampleCodeSettings(client)).effectiveEnabled;
  } catch (error) {
    console.error('[sample-code-config] program switch unreadable', {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/**
 * Whether `/redeem` should collect device traits: the program is on and the link
 * check is collecting. `false` when the settings cannot be read.
 */
export async function isSampleLinkCheckCollecting(
  client: SystemConfigReader = prisma
): Promise<boolean> {
  try {
    const resolved = await getSampleCodeSettings(client);
    return (
      resolved.effectiveEnabled &&
      resolved.settings.linkCheckEnabled.value === true
    );
  } catch (error) {
    console.error('[sample-code-config] link check switch unreadable', {
      error: error instanceof Error ? error.name : 'unknown error',
    });
    return false;
  }
}
