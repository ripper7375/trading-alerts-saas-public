/**
 * Remittance Agent settings rules: the money-service copy of the SHARED block in
 * lib/remittance/config.ts (money-service code is hand-synced, never a shared package).
 * Depends on Node's `crypto` only, so the root parity suite can import it without NestJS.
 * __tests__/lib/remittance/remittance-config-parity.test.ts fails on any difference.
 *
 * @module remittance/remittance-config.rules
 */

import { createHash } from 'crypto';

// SHARED-BEGIN (byte-identical in lib/remittance/config.ts and money-service/src/remittance)

export type RemittanceNumberSettingName =
  | 'monthlyRetailPriceUsd'
  | 'planDurationDays'
  | 'feePct'
  | 'paymentTtlMinutes'
  | 'slaOperatingSeconds'
  | 'urgentGraceSeconds'
  | 'appealWindowBusDays'
  | 'proofRetentionDays';

export type RemittanceTextSettingName =
  | 'treasuryTronAddress'
  | 'treasuryWiseInstructionsRef';

/** Every setting without a default: unset means the caller refuses. */
export type RemittanceRequiredSettingName =
  | RemittanceNumberSettingName
  | RemittanceTextSettingName;

export type RemittanceSettingName =
  | 'programEnabled'
  | RemittanceRequiredSettingName;

export interface RemittanceBooleanSettingDefinition {
  key: string;
  valueType: 'boolean';
  default: false;
}

export interface RemittanceNumberSettingDefinition {
  key: string;
  valueType: 'number';
  default: null;
  min: number;
  max: number;
  /** Most digits accepted after the point; zero means whole numbers only. */
  decimals: number;
}

export interface RemittanceTextSettingDefinition {
  key: string;
  valueType: 'tron_address' | 'text';
  default: null;
}

export const REMITTANCE_SETTING_DEFINITIONS: Record<
  'programEnabled',
  RemittanceBooleanSettingDefinition
> &
  Record<RemittanceNumberSettingName, RemittanceNumberSettingDefinition> &
  Record<RemittanceTextSettingName, RemittanceTextSettingDefinition> = {
  programEnabled: {
    key: 'remittance_program_enabled',
    valueType: 'boolean',
    default: false,
  },
  monthlyRetailPriceUsd: {
    key: 'remittance_monthly_retail_price_usd',
    valueType: 'number',
    default: null,
    min: 1,
    max: 1000,
    decimals: 2,
  },
  planDurationDays: {
    key: 'remittance_plan_duration_days',
    valueType: 'number',
    default: null,
    min: 28,
    max: 31,
    decimals: 0,
  },
  feePct: {
    key: 'remittance_fee_pct',
    valueType: 'number',
    default: null,
    min: 10,
    max: 20,
    decimals: 4,
  },
  paymentTtlMinutes: {
    key: 'remittance_default_payment_ttl_minutes',
    valueType: 'number',
    default: null,
    min: 15,
    max: 120,
    decimals: 0,
  },
  slaOperatingSeconds: {
    key: 'remittance_default_sla_operating_seconds',
    valueType: 'number',
    default: null,
    min: 3600,
    max: 21600,
    decimals: 0,
  },
  urgentGraceSeconds: {
    key: 'remittance_default_urgent_grace_seconds',
    valueType: 'number',
    default: null,
    min: 1,
    max: 86400,
    decimals: 0,
  },
  appealWindowBusDays: {
    key: 'remittance_default_appeal_window_bus_days',
    valueType: 'number',
    default: null,
    min: 3,
    max: 7,
    decimals: 0,
  },
  proofRetentionDays: {
    key: 'remittance_proof_retention_days',
    valueType: 'number',
    default: null,
    min: 1,
    max: 3650,
    decimals: 0,
  },
  treasuryTronAddress: {
    key: 'remittance_treasury_tron_address',
    valueType: 'tron_address',
    default: null,
  },
  treasuryWiseInstructionsRef: {
    key: 'remittance_treasury_wise_instructions_ref',
    valueType: 'text',
    default: null,
  },
};

export const REMITTANCE_SETTING_NAMES = Object.keys(
  REMITTANCE_SETTING_DEFINITIONS
) as RemittanceSettingName[];

export const REMITTANCE_SETTING_KEY_LIST: string[] =
  REMITTANCE_SETTING_NAMES.map(
    (name) => REMITTANCE_SETTING_DEFINITIONS[name].key
  );

/** Digits, then optionally a point and digits. No sign, exponent, hex, padding or leading zero. */
const PLAIN_NUMBER = /^(?:0|[1-9][0-9]*)(?:\.([0-9]+))?$/;

/** Printable ASCII with no space at either end. */
const PLAIN_TEXT = /^[!-~](?:[ -~]{0,198}[!-~])?$/;

const TRON_ADDRESS_SHAPE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

const sha256 = (data: Uint8Array): Uint8Array =>
  createHash('sha256').update(data).digest();

/** Base58Check: a one-character typo in a treasury address would lose the money sent to it. */
function isTronAddress(value: string): boolean {
  if (!TRON_ADDRESS_SHAPE.test(value)) return false;
  const littleEndian: number[] = [];
  for (const char of value) {
    let carry = BASE58_ALPHABET.indexOf(char);
    for (let i = 0; i < littleEndian.length; i += 1) {
      carry += littleEndian[i]! * 58;
      littleEndian[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      littleEndian.push(carry & 0xff);
      carry >>= 8;
    }
  }
  const bytes = Uint8Array.from(littleEndian.reverse());
  // version byte 0x41, 20 payload bytes, 4 checksum bytes
  if (bytes.length !== 25 || bytes[0] !== 0x41) return false;
  const digest = sha256(sha256(bytes.subarray(0, 21)));
  return bytes.subarray(21).every((byte, i) => byte === digest[i]);
}

/** One stored text, read exactly. `undefined` when it is not valid for that key. Never throws. */
export function parseRemittanceSettingValue(
  name: RemittanceSettingName,
  raw: string
): boolean | number | string | undefined {
  const definition:
    | RemittanceBooleanSettingDefinition
    | RemittanceNumberSettingDefinition
    | RemittanceTextSettingDefinition = REMITTANCE_SETTING_DEFINITIONS[name];

  if (definition.valueType === 'boolean') {
    if (raw === 'true') return true;
    return raw === 'false' ? false : undefined;
  }
  if (definition.valueType !== 'number') {
    const isValid =
      definition.valueType === 'tron_address'
        ? isTronAddress(raw)
        : PLAIN_TEXT.test(raw);
    return isValid ? raw : undefined;
  }
  const match = PLAIN_NUMBER.exec(raw);
  if (!match) return undefined;
  const fraction = match[1] ?? '';
  if (fraction.length > definition.decimals) return undefined;
  const value = Number(raw);
  return value >= definition.min && value <= definition.max ? value : undefined;
}

export interface RemittanceSettingRow {
  key: string;
  value: string;
}

export type RemittanceSettingSource =
  | 'database'
  | 'default'
  | 'unset'
  | 'invalid';

export interface ResolvedRemittanceSetting<T> {
  key: string;
  /** `null` when a key without a default is `unset` or `invalid`. */
  value: T | null;
  source: RemittanceSettingSource;
  /** The stored text when `source === 'invalid'`. */
  invalidStoredValue?: string;
}

export type ResolvedRemittanceSettings = {
  programEnabled: ResolvedRemittanceSetting<boolean>;
} & Record<RemittanceNumberSettingName, ResolvedRemittanceSetting<number>> &
  Record<RemittanceTextSettingName, ResolvedRemittanceSetting<string>>;

export function resolveRemittanceSettings(
  rows: RemittanceSettingRow[]
): ResolvedRemittanceSettings {
  const byKey = new Map(rows.map((row) => [row.key, row.value]));

  const resolve = (
    name: RemittanceSettingName
  ): ResolvedRemittanceSetting<boolean | number | string> => {
    const { key, default: fallback } = REMITTANCE_SETTING_DEFINITIONS[name];
    const raw = byKey.get(key);
    if (raw === undefined) {
      return {
        key,
        value: fallback,
        source: fallback === null ? 'unset' : 'default',
      };
    }
    const parsed = parseRemittanceSettingValue(name, raw);
    if (parsed === undefined) {
      return {
        key,
        value: fallback,
        source: 'invalid',
        invalidStoredValue: raw,
      };
    }
    return { key, value: parsed, source: 'database' };
  };

  return Object.fromEntries(
    REMITTANCE_SETTING_NAMES.map((name) => [name, resolve(name)])
  ) as unknown as ResolvedRemittanceSettings;
}

/** What one sale needs. */
export interface RemittancePricing {
  monthlyRetailPriceUsd: number;
  planDurationDays: number;
  feePct: number;
}

/** All three figures, or the keys that stop the sale. */
export function pickRemittancePricing(
  settings: ResolvedRemittanceSettings
): { pricing: RemittancePricing } | { pricing: null; unsetKeys: string[] } {
  const monthlyRetailPriceUsd = settings.monthlyRetailPriceUsd.value;
  const planDurationDays = settings.planDurationDays.value;
  const feePct = settings.feePct.value;
  if (
    monthlyRetailPriceUsd === null ||
    planDurationDays === null ||
    feePct === null
  ) {
    return {
      pricing: null,
      unsetKeys: [
        settings.monthlyRetailPriceUsd,
        settings.planDurationDays,
        settings.feePct,
      ]
        .filter((setting) => setting.value === null)
        .map((setting) => setting.key),
    };
  }
  return { pricing: { monthlyRetailPriceUsd, planDurationDays, feePct } };
}

// SHARED-END
