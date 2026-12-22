/**
 * Reseller program settings API (Reseller Milestone 1)
 *
 * GET   /api/admin/settings/reseller — the 20 `reseller_*` settings, each with
 *       its `source` (`database | default | unset | invalid`), bounds, who last
 *       changed it, the env kill-switch state, the last 10 changes and an
 *       optimistic-concurrency `version`.
 * PATCH /api/admin/settings/reseller — change one or more settings. `reason` is
 *       required; a stale `expectedVersion` returns 409 `SETTINGS_STALE`. Inside
 *       ONE `$transaction` the route re-reads the rows, re-checks the version,
 *       validates the MERGED state (wholesale <= retail, default batch size <=
 *       max unpaid codes, and `enabled: true` refused with 400
 *       `RESELLER_PRICING_UNSET` while any of the four money keys is unset), then
 *       upserts each changed `SystemConfig` row and writes a `SystemConfigHistory`
 *       row. The first write of a key records `oldValue: '(unset)'`.
 *
 * Money keys have no code default (see `lib/reseller/config.ts`); this is the only
 * writer. Admin only, TOTP-verified (`requireAdmin()`); CSRF origin checks are
 * central. Responses are `no-store` (Agreement 8.2: wholesale pricing is
 * confidential).
 *
 * @module app/api/admin/settings/reseller/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { AuthError } from '@/lib/auth/errors';
import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import { PRIMARY_PLATFORMS } from '@/lib/reseller/application-constants';
import {
  RESELLER_MAX_ELIGIBLE_COUNTRIES,
  RESELLER_SETTING_DEFINITIONS,
  RESELLER_SETTING_KEY_LIST,
  RESELLER_SETTING_NAMES,
  RESELLER_SETTINGS_CATEGORY,
  RESELLER_UNSET_OLD_VALUE,
  type JsonResellerSettingDefinition,
  type ResellerSettingName,
  type ResellerSettingValue,
  resolveResellerSettings,
  serializeResellerSettingValue,
  validateResellerMergedState,
} from '@/lib/reseller/config';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// VALIDATION
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** One zod rule per setting, built from the definitions (bounds live in one place). */
function fieldSchema(name: ResellerSettingName): z.ZodTypeAny {
  const definition = RESELLER_SETTING_DEFINITIONS[name];
  if (definition.valueType === 'boolean') return z.boolean();
  if (definition.valueType === 'json') return listSchema(definition);
  if (definition.valueType === 'string') {
    return z.enum(definition.options as unknown as [string, ...string[]]);
  }
  const base = z.number().min(definition.min).max(definition.max);
  const number = definition.integer ? base.int() : base.multipleOf(0.01);
  return definition.nullable ? number.nullable() : number;
}

function listSchema(definition: JsonResellerSettingDefinition): z.ZodTypeAny {
  const platforms = definition.items === 'platform';
  return z
    .array(
      platforms ? z.enum(PRIMARY_PLATFORMS) : z.string().regex(/^[A-Z]{2}$/)
    )
    .min(1)
    .max(platforms ? PRIMARY_PLATFORMS.length : RESELLER_MAX_ELIGIBLE_COUNTRIES)
    .refine((list) => new Set(list).size === list.length, {
      message: platforms
        ? 'Platforms must be unique'
        : 'Countries must be unique',
    });
}

const patchSchema = z
  .object({
    ...(Object.fromEntries(
      RESELLER_SETTING_NAMES.map((name) => [name, fieldSchema(name).optional()])
    ) as unknown as Record<ResellerSettingName, z.ZodTypeAny>),
    reason: z.string().trim().min(5).max(500),
    expectedVersion: z.string().datetime().nullable(),
  })
  .strict()
  .refine(
    (body) =>
      RESELLER_SETTING_NAMES.some(
        (name) => (body as Record<string, unknown>)[name] !== undefined
      ),
    { message: 'At least one setting must be provided' }
  );

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// HELPERS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface ConfigRow {
  key: string;
  value: string;
  updatedBy: string | null;
  updatedAt: Date;
}

/** Thrown inside the transaction to end it with a specific HTTP answer. */
class SettingsRefusal extends Error {
  constructor(
    readonly status: number,
    readonly body: Record<string, unknown>
  ) {
    super(String(body['error'] ?? 'Settings change refused'));
  }
}

/** ISO max(updatedAt) across the setting rows, or null when none exist. */
function computeVersion(rows: ConfigRow[]): string | null {
  let latest: Date | null = null;
  for (const row of rows) {
    if (!latest || row.updatedAt > latest) latest = row.updatedAt;
  }
  return latest ? latest.toISOString() : null;
}

function nameForKey(key: string): ResellerSettingName | undefined {
  return RESELLER_SETTING_NAMES.find(
    (name) => RESELLER_SETTING_DEFINITIONS[name].key === key
  );
}

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function errorResponse(error: unknown, fallback: string): NextResponse {
  if (error instanceof AuthError) {
    return json({ error: error.message }, error.statusCode);
  }
  if (error instanceof SettingsRefusal) {
    return json(error.body, error.status);
  }
  console.error(`[reseller-settings] ${fallback}:`, error);
  return json({ error: fallback }, 500);
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// GET
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export async function GET(_request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();

    const [rows, recentChanges, lastChanges] = await Promise.all([
      prisma.systemConfig.findMany({
        where: { key: { in: RESELLER_SETTING_KEY_LIST } },
        select: { key: true, value: true, updatedBy: true, updatedAt: true },
      }),
      prisma.systemConfigHistory.findMany({
        where: { configKey: { in: RESELLER_SETTING_KEY_LIST } },
        orderBy: { changedAt: 'desc' },
        take: 10,
      }),
      prisma.systemConfigHistory.findMany({
        where: { configKey: { in: RESELLER_SETTING_KEY_LIST } },
        orderBy: [{ configKey: 'asc' }, { changedAt: 'desc' }],
        distinct: ['configKey'],
      }),
    ]);

    const resolved = resolveResellerSettings(
      rows,
      process.env['RESELLER_PROGRAM_ENABLED']
    );
    const rowByKey = new Map(rows.map((row) => [row.key, row]));
    const lastChangeByKey = new Map(
      lastChanges.map((change) => [change.configKey, change])
    );

    const describe = (name: ResellerSettingName) => {
      const definition = RESELLER_SETTING_DEFINITIONS[name];
      const setting = resolved.settings[name];
      const row = rowByKey.get(definition.key);
      const lastChange = lastChangeByKey.get(definition.key);
      return {
        key: definition.key,
        valueType: definition.valueType,
        value: setting.value,
        default: definition.default,
        ...(definition.valueType === 'string'
          ? { options: definition.options }
          : {}),
        ...(definition.valueType === 'number'
          ? {
              min: definition.min,
              max: definition.max,
              integer: definition.integer,
              money: definition.money,
              nullable: definition.nullable ?? false,
            }
          : {}),
        source: setting.source,
        ...(setting.invalidStoredValue !== undefined
          ? { invalidStoredValue: setting.invalidStoredValue }
          : {}),
        description: definition.description,
        updatedBy: row?.updatedBy ?? null,
        updatedAt: row?.updatedAt.toISOString() ?? null,
        lastChange: lastChange
          ? {
              changedBy: lastChange.changedBy,
              changedAt: lastChange.changedAt.toISOString(),
            }
          : null,
      };
    };

    return json({
      settings: Object.fromEntries(
        RESELLER_SETTING_NAMES.map((name) => [name, describe(name)])
      ),
      effective: {
        enabled: resolved.effectiveEnabled,
        envKillSwitch: resolved.envKillSwitch,
      },
      moneyUnset: resolved.moneyUnset,
      recentChanges: recentChanges.map((change) => ({
        id: change.id,
        setting: nameForKey(change.configKey) ?? change.configKey,
        configKey: change.configKey,
        oldValue: change.oldValue,
        newValue: change.newValue,
        changedBy: change.changedBy,
        reason: change.reason,
        changedAt: change.changedAt.toISOString(),
      })),
      version: computeVersion(rows),
    });
  } catch (error) {
    return errorResponse(error, 'Failed to load reseller settings');
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// PATCH
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface SettingChange {
  setting: ResellerSettingName;
  key: string;
  oldValue: string;
  newValue: string;
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireAdmin();
    const adminId = session.user.id;
    const adminEmail = session.user.email ?? adminId;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'Request body must be valid JSON' }, 400);
    }

    const validation = patchSchema.safeParse(body);
    if (!validation.success) {
      return json(
        { error: 'Invalid request', details: validation.error.flatten() },
        400
      );
    }
    const input = validation.data as Record<string, unknown> & {
      reason: string;
      expectedVersion: string | null;
    };
    const envValue = process.env['RESELLER_PROGRAM_ENABLED'];

    const outcome = await prisma.$transaction(async (tx) => {
      const rows = await tx.systemConfig.findMany({
        where: { key: { in: RESELLER_SETTING_KEY_LIST } },
        select: { key: true, value: true, updatedBy: true, updatedAt: true },
      });
      const currentVersion = computeVersion(rows);
      if (currentVersion !== input.expectedVersion) {
        throw new SettingsRefusal(409, {
          error: 'Settings were changed by someone else — reload and retry',
          code: 'SETTINGS_STALE',
          version: currentVersion,
        });
      }

      const rowByKey = new Map(rows.map((row) => [row.key, row]));
      const changes: SettingChange[] = [];
      const mergedRows = new Map(rows.map((row) => [row.key, row.value]));
      for (const name of RESELLER_SETTING_NAMES) {
        const next = input[name] as ResellerSettingValue | undefined;
        if (next === undefined) continue;
        const definition = RESELLER_SETTING_DEFINITIONS[name];
        const newValue = serializeResellerSettingValue(name, next);
        const existing = rowByKey.get(definition.key);
        mergedRows.set(definition.key, newValue);
        if (existing !== undefined && existing.value === newValue) continue;
        changes.push({
          setting: name,
          key: definition.key,
          oldValue: existing?.value ?? RESELLER_UNSET_OLD_VALUE,
          newValue,
        });
      }

      // Merged state: current rows + this request, validated BEFORE any write.
      const merged = resolveResellerSettings(
        [...mergedRows].map(([key, value]) => ({ key, value })),
        envValue
      );
      if (input['enabled'] === true && merged.moneyUnset.length > 0) {
        throw new SettingsRefusal(400, {
          error:
            'The program cannot be enabled while a money setting is unset — save the wholesale price, retail price, view bonus rate and view bonus cap first',
          code: 'RESELLER_PRICING_UNSET',
          unsetSettings: merged.moneyUnset,
        });
      }
      const issues = validateResellerMergedState(merged);
      if (issues.length > 0) {
        throw new SettingsRefusal(400, {
          error: issues.map((issue) => issue.message).join('; '),
          code: 'SETTINGS_INVALID',
          issues,
        });
      }

      if (changes.length === 0) {
        return { changes, version: currentVersion, enabled: merged };
      }

      for (const change of changes) {
        const definition = RESELLER_SETTING_DEFINITIONS[change.setting];
        await tx.systemConfig.upsert({
          where: { key: change.key },
          create: {
            key: change.key,
            value: change.newValue,
            valueType: definition.valueType,
            category: RESELLER_SETTINGS_CATEGORY,
            description: definition.description,
            updatedBy: adminId,
          },
          update: { value: change.newValue, updatedBy: adminId },
        });
        await tx.systemConfigHistory.create({
          data: {
            configKey: change.key,
            oldValue: change.oldValue,
            newValue: change.newValue,
            changedBy: adminEmail,
            reason: input.reason,
          },
        });
      }

      const updatedRows = await tx.systemConfig.findMany({
        where: { key: { in: RESELLER_SETTING_KEY_LIST } },
        select: { key: true, value: true, updatedBy: true, updatedAt: true },
      });
      return {
        changes,
        version: computeVersion(updatedRows),
        enabled: resolveResellerSettings(updatedRows, envValue),
      };
    });

    return json({
      changes: outcome.changes.map(({ setting, oldValue, newValue }) => ({
        setting,
        oldValue,
        newValue,
      })),
      effective: {
        enabled: outcome.enabled.effectiveEnabled,
        envKillSwitch: outcome.enabled.envKillSwitch,
      },
      moneyUnset: outcome.enabled.moneyUnset,
      version: outcome.version,
    });
  } catch (error) {
    return errorResponse(error, 'Failed to update reseller settings');
  }
}
