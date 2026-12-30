/**
 * Free sample program settings API (Free sample codes, Milestone 1)
 *
 * GET   /api/admin/settings/sample-codes — the 14 `sample_code_*` and
 *       `trial_abuse.*` settings, each with its `source` (`database | default |
 *       invalid`), bounds and who last changed it, the env kill-switch state, the
 *       last 10 changes and an optimistic-concurrency `version`.
 * PATCH /api/admin/settings/sample-codes — change one or more settings. `reason`
 *       is required; a stale `expectedVersion` returns 409 `SETTINGS_STALE`.
 *       Inside ONE `$transaction` the route re-reads the rows, re-checks the
 *       version, then upserts each changed `SystemConfig` row and writes a
 *       `SystemConfigHistory` row (`oldValue: '(unset)'` on a key's first write).
 *
 * Admin only, TOTP-verified (`requireAdmin()`); CSRF origin checks are central.
 * Responses are `no-store`.
 *
 * @module app/api/admin/settings/sample-codes/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';
import {
  AdminApiError,
  adminJson,
  parseJsonBody,
} from '@/lib/reseller/admin-api';
import {
  SAMPLE_CODE_SETTINGS_CATEGORY,
  SAMPLE_CODE_SETTING_DEFINITIONS,
  SAMPLE_CODE_SETTING_KEY_LIST,
  SAMPLE_CODE_SETTING_NAMES,
  SAMPLE_CODE_UNSET_OLD_VALUE,
  computeSettingsVersion,
  parseSampleCodeSettingValue,
  resolveSampleCodeSettings,
  type SampleCodeSettingName,
  type SampleCodeSettingValue,
} from '@/lib/sample-code/config';
import { handleSampleCodeError } from '@/lib/sample-code/route-helpers';

const WHERE = '/api/admin/settings/sample-codes';

/** One zod rule per setting, built from the definitions (bounds live in one place). */
function fieldSchema(name: SampleCodeSettingName): z.ZodTypeAny {
  const definition = SAMPLE_CODE_SETTING_DEFINITIONS[name];
  if (definition.valueType === 'boolean') return z.boolean();
  if (definition.valueType === 'number') {
    return z.number().int().min(definition.min).max(definition.max);
  }
  if ('options' in definition) {
    return z.enum(definition.options as [string, ...string[]]);
  }
  // Stored normalised, so the history shows what will really apply.
  return z
    .string()
    .max(5000)
    .transform((raw, ctx) => {
      const parsed = parseSampleCodeSettingValue(name, raw);
      if (parsed === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: `Up to ${definition.maxIds} user ids, separated by commas`,
        });
        return z.NEVER;
      }
      return parsed;
    });
}

const patchSchema = z
  .object({
    ...(Object.fromEntries(
      SAMPLE_CODE_SETTING_NAMES.map((name) => [
        name,
        fieldSchema(name).optional(),
      ])
    ) as unknown as Record<SampleCodeSettingName, z.ZodTypeAny>),
    reason: z.string().trim().min(5).max(500),
    expectedVersion: z.string().datetime().nullable(),
  })
  .strict()
  .refine(
    (body) =>
      SAMPLE_CODE_SETTING_NAMES.some(
        (name) => (body as Record<string, unknown>)[name] !== undefined
      ),
    { message: 'At least one setting must be provided' }
  );

const readRows = {
  where: { key: { in: SAMPLE_CODE_SETTING_KEY_LIST } },
  select: { key: true, value: true, updatedBy: true, updatedAt: true },
};

export async function GET(_request: NextRequest): Promise<NextResponse> {
  try {
    await requireAdmin();

    const [rows, recentChanges] = await Promise.all([
      prisma.systemConfig.findMany(readRows),
      prisma.systemConfigHistory.findMany({
        where: { configKey: { in: SAMPLE_CODE_SETTING_KEY_LIST } },
        orderBy: { changedAt: 'desc' },
        take: 10,
      }),
    ]);
    const resolved = resolveSampleCodeSettings(
      rows,
      process.env['SAMPLE_CODE_PROGRAM_ENABLED']
    );
    const rowByKey = new Map(rows.map((row) => [row.key, row]));

    const describe = (name: SampleCodeSettingName) => {
      const definition = SAMPLE_CODE_SETTING_DEFINITIONS[name];
      const setting = resolved.settings[name];
      const row = rowByKey.get(definition.key);
      return {
        key: definition.key,
        valueType: definition.valueType,
        value: setting.value,
        default: definition.default,
        ...(definition.valueType === 'number'
          ? { min: definition.min, max: definition.max }
          : {}),
        ...('options' in definition ? { options: definition.options } : {}),
        source: setting.source,
        ...(setting.invalidStoredValue !== undefined
          ? { invalidStoredValue: setting.invalidStoredValue }
          : {}),
        description: definition.description,
        updatedBy: row?.updatedBy ?? null,
        updatedAt: row?.updatedAt.toISOString() ?? null,
      };
    };

    return adminJson({
      settings: Object.fromEntries(
        SAMPLE_CODE_SETTING_NAMES.map((name) => [name, describe(name)])
      ),
      effective: {
        enabled: resolved.effectiveEnabled,
        envKillSwitch: resolved.envKillSwitch,
      },
      recentChanges: recentChanges.map((change) => ({
        id: change.id,
        configKey: change.configKey,
        oldValue: change.oldValue,
        newValue: change.newValue,
        changedBy: change.changedBy,
        reason: change.reason,
        changedAt: change.changedAt.toISOString(),
      })),
      version: computeSettingsVersion(rows),
    });
  } catch (error) {
    return handleSampleCodeError(error, `GET ${WHERE}`);
  }
}

export async function PATCH(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await requireAdmin();
    const adminId = session.user.id;
    const adminEmail = session.user.email ?? adminId;
    const input = (await parseJsonBody(request, patchSchema)) as Record<
      string,
      unknown
    > & { reason: string; expectedVersion: string | null };

    const outcome = await prisma.$transaction(async (tx) => {
      const rows = await tx.systemConfig.findMany(readRows);
      const currentVersion = computeSettingsVersion(rows);
      if (currentVersion !== input.expectedVersion) {
        throw new AdminApiError(
          409,
          'SETTINGS_STALE',
          'Settings were changed by someone else — reload and retry',
          { version: currentVersion }
        );
      }

      const current = new Map(rows.map((row) => [row.key, row.value]));
      const changes: Array<{
        setting: SampleCodeSettingName;
        oldValue: string;
        newValue: string;
      }> = [];
      for (const name of SAMPLE_CODE_SETTING_NAMES) {
        const next = input[name] as SampleCodeSettingValue | undefined;
        if (next === undefined) continue;
        const definition = SAMPLE_CODE_SETTING_DEFINITIONS[name];
        const newValue = String(next);
        const oldValue = current.get(definition.key);
        if (oldValue === newValue) continue;

        await tx.systemConfig.upsert({
          where: { key: definition.key },
          create: {
            key: definition.key,
            value: newValue,
            valueType: definition.valueType,
            category: SAMPLE_CODE_SETTINGS_CATEGORY,
            description: definition.description,
            updatedBy: adminId,
          },
          update: { value: newValue, updatedBy: adminId },
        });
        await tx.systemConfigHistory.create({
          data: {
            configKey: definition.key,
            oldValue: oldValue ?? SAMPLE_CODE_UNSET_OLD_VALUE,
            newValue,
            changedBy: adminEmail,
            reason: input.reason,
          },
        });
        changes.push({
          setting: name,
          oldValue: oldValue ?? SAMPLE_CODE_UNSET_OLD_VALUE,
          newValue,
        });
      }

      const updated = await tx.systemConfig.findMany(readRows);
      return {
        changes,
        version: computeSettingsVersion(updated),
        resolved: resolveSampleCodeSettings(
          updated,
          process.env['SAMPLE_CODE_PROGRAM_ENABLED']
        ),
      };
    });

    return adminJson({
      changes: outcome.changes,
      effective: {
        enabled: outcome.resolved.effectiveEnabled,
        envKillSwitch: outcome.resolved.envKillSwitch,
      },
      version: outcome.version,
    });
  } catch (error) {
    return handleSampleCodeError(error, `PATCH ${WHERE}`);
  }
}
