/**
 * The settings of the User Ban console (order UB-3, section 5.4): only what something reads today
 * (K7), the terminate policy and the user-id allow-list. The monolith writes them (UB3-2): one
 * `SystemConfig` row per key, category `user_ban`, each change with its `SystemConfigHistory` row
 * in one transaction. operation-service reads the rows per request, so a change applies at once.
 *
 * A stored row that fails the registry's validation is ignored by every reader, which uses the
 * default (deviation D9): the page says so, and a save replaces it.
 */

import 'server-only';

import {
  UB_CONFIG_CATEGORY,
  allowlistExpiryProblems,
  getUbConfigEntry,
  resolveUbConfig,
  serializeUbConfigValue,
  validateUbConfigValue,
  type SignupGuardMode,
} from '@trading-alerts/types/user-ban';

import { prisma } from '@/lib/db/prisma';

import type { BanSetting, BanSettings } from './types';

const KEYS = {
  requiredApprovals: 'user_ban.terminate.required_approvals',
  allowedAdminIds: 'user_ban.terminate.allowed_admin_ids',
  undoHours: 'user_ban.terminate.undo_hours',
  allowlist: 'user_ban.allowlist',
  renewalAlertHours: 'user_ban.money.renewal_alert_hours',
  billingOnTerminate: 'user_ban.money.billing_on_terminate',
  identityCapture: 'user_ban.identity_capture',
  signupGuard: 'user_ban.signup_guard',
  /** Detection (UB-6a): the console writes `off` or `shadow` only. */
  mode: 'user_ban.mode',
  decoyPaths: 'user_ban.decoy_paths',
} as const;

const EDITABLE: string[] = Object.values(KEYS);

/** `SystemConfigHistory.oldValue` is NOT NULL: written on the first write of a key. */
const UNSET = '(unset)';

interface AllowlistEntry {
  kind: 'user' | 'device' | 'cidr';
  value: string;
  reason: string;
  expiresAt: string;
}

export interface BanSettingsChange {
  requiredApprovals?: number;
  allowedAdminIds?: string[];
  undoHours?: number;
  /** The whole list of user entries; entries of the other kinds are kept as they are. */
  allowlist?: Array<{ userId: string; reason: string; expiresAt: string }>;
  renewalAlertHours?: number;
  billingOnTerminate?: 'cancel_after_undo_window' | 'flag_only';
  identityCapture?: boolean;
  signupGuard?: SignupGuardMode;
  mode?: 'off' | 'shadow';
  /** The whole decoy list. */
  decoyPaths?: string[];
  reason: string;
  /** The `version` that was read: `null` while no row is stored. */
  expectedVersion: string | null;
}

export class BanSettingsRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'BanSettingsRefusal';
  }
}

const readRows = {
  where: { key: { in: EDITABLE } },
  select: { key: true, value: true, updatedAt: true },
};

function versionOf(rows: Array<{ updatedAt: Date }>): string | null {
  const times = rows.map((row) => row.updatedAt.getTime());
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

/** The administrators who could be named on the allowed list. */
const WORKING_ADMIN = {
  role: 'ADMIN',
  isActive: true,
  deletedAt: null,
} as const;

export async function readBanSettings(
  currentAdminId: string
): Promise<BanSettings> {
  const [rows, admins] = await Promise.all([
    prisma.systemConfig.findMany({
      where: { key: { in: EDITABLE } },
      select: { key: true, value: true, updatedAt: true },
    }),
    prisma.user.findMany({
      where: WORKING_ADMIN,
      select: { id: true, email: true, name: true, twoFactorEnabled: true },
      orderBy: { email: 'asc' },
    }),
  ]);
  const stored = new Map(rows.map((row) => [row.key, row.value]));
  const setting = <T>(key: string): BanSetting<T> => {
    const { value, source } = resolveUbConfig(key, stored.get(key));
    return { value: value as T, source };
  };

  const list = setting<AllowlistEntry[]>(KEYS.allowlist);
  const userEntries = list.value.filter((entry) => entry.kind === 'user');
  const named = userEntries.length
    ? await prisma.user.findMany({
        where: { id: { in: userEntries.map((entry) => entry.value) } },
        select: { id: true, email: true },
      })
    : [];
  const emails = new Map(named.map((user) => [user.id, user.email]));
  const now = Date.now();

  return {
    mode: setting<string>(KEYS.mode),
    requiredApprovals: setting<number>(KEYS.requiredApprovals),
    allowedAdminIds: setting<string[]>(KEYS.allowedAdminIds),
    undoHours: setting<number>(KEYS.undoHours),
    renewalAlertHours: setting<number>(KEYS.renewalAlertHours),
    billingOnTerminate: setting<string>(KEYS.billingOnTerminate),
    identityCapture: setting<boolean>(KEYS.identityCapture),
    signupGuard: setting<SignupGuardMode>(KEYS.signupGuard),
    decoyPaths: setting<string[]>(KEYS.decoyPaths),
    allowlist: {
      source: list.source,
      otherEntries: list.value.length - userEntries.length,
      entries: userEntries.map((entry) => ({
        userId: entry.value,
        email: emails.get(entry.value) ?? null,
        reason: entry.reason,
        expiresAt: entry.expiresAt,
        expired: Date.parse(entry.expiresAt) <= now,
      })),
    },
    admins: admins.map(({ id, email, name, twoFactorEnabled }) => ({
      id,
      email,
      name,
      twoFactorEnabled,
    })),
    currentAdminId,
    version: versionOf(rows.filter((row) => EDITABLE.includes(row.key))),
  };
}

/** A change that passed every check, ready to be written. */
export interface PreparedBanSettings {
  writes: Array<{ key: string; value: unknown }>;
  reason: string;
  expectedVersion: string | null;
}

/** The text of a value for its row, or the refusal; the message never echoes the value. */
function serialized(key: string, name: string, value: unknown): string {
  const entry = getUbConfigEntry(key)!;
  const raw = serializeUbConfigValue(entry.valueType, value);
  const checked = validateUbConfigValue(key, raw);
  if (!checked.ok) {
    throw new BanSettingsRefusal(
      400,
      'INVALID_VALUE',
      `${name}: ${checked.error}`
    );
  }
  return raw;
}

async function checkedAdminIds(
  ids: string[],
  actingAdminId: string
): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return unique;
  if (!unique.includes(actingAdminId)) {
    throw new BanSettingsRefusal(
      400,
      'ADMIN_LIST_WITHOUT_SELF',
      'The list of administrators must include you'
    );
  }
  const found = await prisma.user.findMany({
    where: { ...WORKING_ADMIN, id: { in: unique } },
    select: { id: true },
  });
  if (found.length !== unique.length) {
    throw new BanSettingsRefusal(
      400,
      'ADMIN_LIST_NOT_ADMIN',
      'Only active administrator accounts can be on the list'
    );
  }
  return unique;
}

/** A decoy is an address under `/api/`: no spaces, no query and no fragment. */
const DECOY_PATH = /^\/api\/[^\s?#]+$/;

function checkedDecoyPaths(paths: string[]): string[] {
  const unique = [...new Set(paths)];
  if (!unique.every((path) => DECOY_PATH.test(path))) {
    throw new BanSettingsRefusal(
      400,
      'INVALID_VALUE',
      'Each decoy path starts with /api/ and has no spaces, ? or #'
    );
  }
  return unique;
}

/** Every check of a change (UB3-6, design §8.6), before anything is spent or written. */
export async function prepareBanSettings(
  change: BanSettingsChange,
  actingAdminId: string
): Promise<PreparedBanSettings> {
  const writes: PreparedBanSettings['writes'] = [];
  const add = (name: keyof typeof KEYS, value: unknown): void => {
    serialized(KEYS[name], name, value);
    writes.push({ key: KEYS[name], value });
  };

  if (change.requiredApprovals !== undefined) {
    add('requiredApprovals', change.requiredApprovals);
  }
  if (change.allowedAdminIds !== undefined) {
    add(
      'allowedAdminIds',
      await checkedAdminIds(change.allowedAdminIds, actingAdminId)
    );
  }
  if (change.undoHours !== undefined) add('undoHours', change.undoHours);
  if (change.allowlist !== undefined) {
    const entries: AllowlistEntry[] = change.allowlist.map(
      ({ userId, reason, expiresAt }) => ({
        kind: 'user',
        value: userId,
        reason,
        expiresAt,
      })
    );
    if (allowlistExpiryProblems(entries, new Date()).length > 0) {
      throw new BanSettingsRefusal(
        400,
        'ALLOWLIST_EXPIRY',
        'Each allow-list entry must end in the future and within 30 days'
      );
    }
    add('allowlist', entries);
  }
  if (change.renewalAlertHours !== undefined) {
    add('renewalAlertHours', change.renewalAlertHours);
  }
  if (change.billingOnTerminate !== undefined) {
    add('billingOnTerminate', change.billingOnTerminate);
  }
  if (change.identityCapture !== undefined) {
    add('identityCapture', change.identityCapture);
  }
  if (change.signupGuard !== undefined) {
    add('signupGuard', change.signupGuard);
  }
  if (change.mode !== undefined) add('mode', change.mode);
  if (change.decoyPaths !== undefined) {
    add('decoyPaths', checkedDecoyPaths(change.decoyPaths));
  }

  return {
    writes,
    reason: change.reason,
    expectedVersion: change.expectedVersion,
  };
}

/** The stored allow-list entries a save of user entries keeps: the other kinds, still alive. */
function keptEntries(raw: string | undefined): AllowlistEntry[] {
  const stored = resolveUbConfig(KEYS.allowlist, raw).value as AllowlistEntry[];
  return stored.filter(
    (entry) => entry.kind !== 'user' && Date.parse(entry.expiresAt) > Date.now()
  );
}

export async function writeBanSettings(
  prepared: PreparedBanSettings,
  admin: { id: string; email: string }
): Promise<{ changed: string[]; version: string | null }> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.systemConfig.findMany(readRows);
    if (versionOf(rows) !== prepared.expectedVersion) {
      throw new BanSettingsRefusal(
        409,
        'SETTINGS_STALE',
        'The settings were changed since they were loaded'
      );
    }
    const current = new Map(rows.map((row) => [row.key, row.value]));
    const changed: string[] = [];

    for (const { key, value } of prepared.writes) {
      const entry = getUbConfigEntry(key)!;
      const next = serialized(
        key,
        key,
        key === KEYS.allowlist
          ? [...keptEntries(current.get(key)), ...(value as AllowlistEntry[])]
          : value
      );
      const before = current.get(key);
      if (before === next) continue;

      await tx.systemConfig.upsert({
        where: { key },
        create: {
          key,
          value: next,
          valueType: entry.valueType,
          category: UB_CONFIG_CATEGORY,
          description: entry.description,
          updatedBy: admin.id,
        },
        update: { value: next, updatedBy: admin.id },
      });
      await tx.systemConfigHistory.create({
        data: {
          configKey: key,
          oldValue: before ?? UNSET,
          newValue: next,
          changedBy: admin.email,
          reason: prepared.reason,
        },
      });
      changed.push(key);
    }

    const after = await tx.systemConfig.findMany(readRows);
    return { changed, version: versionOf(after) };
  });
}
