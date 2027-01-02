/**
 * The admin's remittance settings and country list (Milestone 3).
 *
 * A stored setting is read by a strict parser (`remittance-config.rules`), so a value is trimmed
 * and checked with that same parser BEFORE it is saved: what is saved is what can be read. Every
 * change keeps its old and new value in `SystemConfigHistory`.
 *
 * `remittance_program_enabled` cannot be set to `true` while any other remittance setting is
 * missing or unreadable (409 `REMITTANCE_REQUIRED_SETTINGS_UNSET`).
 *
 * `agentFeePctOverride` is validated here (10 to 20) and stored, but no reader applies it yet:
 * design section 13.4 leaves its timing open, so the pricing reader still requires the global fee.
 *
 * @module remittance/remittance-config-admin.service
 */

import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { conflict, writeAudit, ZERO } from './remittance-common';
import {
  parseRemittanceSettingValue,
  REMITTANCE_SETTING_DEFINITIONS,
  REMITTANCE_SETTING_KEY_LIST,
  REMITTANCE_SETTING_NAMES,
  resolveRemittanceSettings,
  type RemittanceSettingName,
} from './remittance-config.rules';
import type { CountryPatch, SettingsPatch } from './remittance.schemas';

export const REMITTANCE_CONFIG_CATEGORY = 'remittance';

/** What a country row cannot be created without. */
const COUNTRY_CREATE_FIELDS = [
  'currencyCode',
  'fxRiskTier',
  'fxBufferPct',
  'allowedSettlementRails',
  'maxDeficitCapUsd',
  'minTopupBatchUsd',
  'paymentTtlMinutes',
  'slaOperatingSeconds',
  'urgentGraceSeconds',
  'appealWindowBusDays',
  'newPayeeAffinityDays',
  'railRules',
  'minHealthyAgents',
] as const;

/** Trimmed text of one submitted value. The parser decides whether it is valid. */
const cleanSetting = (value: string | number | boolean): string =>
  String(value).trim();

@Injectable()
export class RemittanceConfigAdminService {
  constructor(private readonly prisma: PrismaService) {}

  async view() {
    const [rows, countries] = await Promise.all([
      this.prisma.systemConfig.findMany({
        where: { key: { in: REMITTANCE_SETTING_KEY_LIST } },
        select: { key: true, value: true },
      }),
      this.prisma.remittanceCountryConfig.findMany({
        orderBy: { countryCode: 'asc' },
        include: { queue: { select: { minHealthyAgents: true } } },
      }),
    ]);
    const resolved = resolveRemittanceSettings(rows);
    return {
      settings: REMITTANCE_SETTING_NAMES.map((name) => ({
        name,
        ...resolved[name],
      })),
      countries,
    };
  }

  async updateSettings(adminId: string, input: SettingsPatch) {
    const changes = (
      Object.entries(input.settings) as Array<
        [RemittanceSettingName, string | number | boolean | undefined]
      >
    )
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => {
        const raw = cleanSetting(value as string | number | boolean);
        if (parseRemittanceSettingValue(name, raw) === undefined) {
          throw new BadRequestException({
            error: `Not a valid value for ${name}`,
            code: 'REMITTANCE_INVALID_SETTING',
            setting: name,
          });
        }
        return { name, raw };
      });

    await this.prisma.$transaction(async (tx) => {
      const stored = await tx.systemConfig.findMany({
        where: { key: { in: REMITTANCE_SETTING_KEY_LIST } },
        select: { key: true, value: true },
      });
      const current = new Map(stored.map((row) => [row.key, row.value]));

      const enabling = changes.some(
        (c) => c.name === 'programEnabled' && c.raw === 'true'
      );
      if (enabling) {
        const next = new Map(current);
        for (const change of changes) {
          next.set(REMITTANCE_SETTING_DEFINITIONS[change.name].key, change.raw);
        }
        const resolved = resolveRemittanceSettings(
          [...next].map(([key, value]) => ({ key, value }))
        );
        const missingKeys = REMITTANCE_SETTING_NAMES.filter(
          (name) => name !== 'programEnabled' && resolved[name].value === null
        ).map((name) => REMITTANCE_SETTING_DEFINITIONS[name].key);
        if (missingKeys.length > 0) {
          throw conflict(
            'REMITTANCE_REQUIRED_SETTINGS_UNSET',
            'Set every remittance setting before enabling the program',
            { missingKeys }
          );
        }
      }

      for (const { name, raw } of changes) {
        const definition = REMITTANCE_SETTING_DEFINITIONS[name];
        const { key } = definition;
        const oldValue = current.get(key);
        if (oldValue === raw) continue;

        const valueType =
          definition.valueType === 'number' ||
          definition.valueType === 'boolean'
            ? definition.valueType
            : 'string';
        await tx.systemConfig.upsert({
          where: { key },
          create: {
            key,
            value: raw,
            valueType,
            category: REMITTANCE_CONFIG_CATEGORY,
            description: `Remittance Agent: ${name}`,
            updatedBy: adminId,
          },
          update: { value: raw, updatedBy: adminId },
        });
        await tx.systemConfigHistory.create({
          data: {
            configKey: key,
            oldValue: oldValue ?? '',
            newValue: raw,
            changedBy: adminId,
            reason: input.reason,
          },
        });
        await writeAudit(tx, {
          actorRole: 'ADMIN',
          actorId: adminId,
          action: 'CONFIG_UPDATED',
          entityType: 'SystemConfig',
          entityId: key,
          reason: input.reason,
          before: { value: oldValue ?? null },
          after: { value: raw },
        });
      }
    });

    return this.view();
  }

  /** Creates the country (and its queue) or changes the fields that are given. */
  async upsertCountry(adminId: string, code: string, input: CountryPatch) {
    const countryCode = code.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(countryCode)) {
      throw new BadRequestException({
        error: 'Not a country code',
        code: 'INVALID_INPUT',
      });
    }
    if (input.thailandRoutingMode && countryCode !== 'TH') {
      throw new BadRequestException({
        error: 'A routing mode is for Thailand only',
        code: 'INVALID_INPUT',
      });
    }

    const { reason, minHealthyAgents, railRules, ...fields } = input;
    const columns = {
      ...fields,
      ...(railRules === undefined
        ? {}
        : { railRulesJson: railRules as Prisma.InputJsonObject }),
    };

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.remittanceCountryConfig.findUnique({
        where: { countryCode },
        include: { queue: { select: { minHealthyAgents: true } } },
      });

      if (!existing) {
        const missing = COUNTRY_CREATE_FIELDS.filter(
          (field) => input[field] === undefined
        );
        if (missing.length > 0) {
          throw new BadRequestException({
            error: 'A new country needs every setting',
            code: 'REMITTANCE_COUNTRY_INCOMPLETE',
            missingFields: missing,
          });
        }
        await tx.remittanceCountryConfig.create({
          data: {
            ...(columns as Omit<
              Prisma.RemittanceCountryConfigUncheckedCreateInput,
              'countryCode' | 'updatedBy'
            >),
            countryCode,
            updatedBy: adminId,
          },
        });
        await tx.remittanceCountryQueue.create({
          data: {
            countryCode,
            minHealthyAgents: minHealthyAgents as number,
            totalConfirmedVolumeUsd: ZERO,
          },
        });
      } else {
        await tx.remittanceCountryConfig.update({
          where: { countryCode },
          data: { ...columns, updatedBy: adminId },
        });
        if (minHealthyAgents !== undefined) {
          await tx.remittanceCountryQueue.upsert({
            where: { countryCode },
            create: {
              countryCode,
              minHealthyAgents,
              totalConfirmedVolumeUsd: ZERO,
            },
            update: { minHealthyAgents },
          });
        }
      }

      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: existing ? 'COUNTRY_UPDATED' : 'COUNTRY_CREATED',
        entityType: 'RemittanceCountryConfig',
        entityId: countryCode,
        reason,
        after: JSON.parse(JSON.stringify(input)) as Prisma.InputJsonObject,
      });

      return tx.remittanceCountryConfig.findUnique({
        where: { countryCode },
        include: { queue: { select: { minHealthyAgents: true } } },
      });
    });
  }
}
