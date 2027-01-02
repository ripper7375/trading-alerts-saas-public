/**
 * Remittance Agent settings, read from SystemConfig (fail-closed).
 *
 * The rules (keys, bounds, strict parsing) live in ./remittance-config.rules, which is kept equal
 * to the web reader lib/remittance/config.ts. Like `AffiliateConfigService.chargeFigure`, a figure
 * that cannot be read refuses the request with 503: nothing is ever assumed.
 *
 * Used by the payment reminder cron (CronsModule). No route uses it yet.
 *
 * @module remittance/remittance-config.service
 */

import { Injectable, ServiceUnavailableException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import {
  pickRemittancePricing,
  REMITTANCE_SETTING_DEFINITIONS,
  REMITTANCE_SETTING_KEY_LIST,
  resolveRemittanceSettings,
  type RemittanceNumberSettingName,
  type RemittancePricing,
  type RemittanceRequiredSettingName,
  type ResolvedRemittanceSettings,
} from './remittance-config.rules';

export const REMITTANCE_UNAVAILABLE_MESSAGE =
  'Local payment is not available right now. Please try again later.';

/** 503 while a sale cannot be priced. The key names stay on the server. */
export class RemittancePricingUnsetException extends ServiceUnavailableException {
  constructor(readonly unsetKeys: string[]) {
    super({
      error: REMITTANCE_UNAVAILABLE_MESSAGE,
      message: REMITTANCE_UNAVAILABLE_MESSAGE,
      code: 'REMITTANCE_PRICING_UNSET',
    });
  }
}

/** 503 while one operational value is missing. The key name stays on the server. */
export class RemittanceSettingUnsetException extends ServiceUnavailableException {
  constructor(readonly key: string) {
    super({
      error: REMITTANCE_UNAVAILABLE_MESSAGE,
      message: REMITTANCE_UNAVAILABLE_MESSAGE,
      code: 'REMITTANCE_CONFIG_UNSET',
    });
  }
}

@Injectable()
export class RemittanceConfigService {
  constructor(private readonly prisma: PrismaService) {}

  /** Display reader. A failed database read propagates. */
  async getSettings(): Promise<ResolvedRemittanceSettings> {
    const rows = await this.prisma.systemConfig.findMany({
      where: { key: { in: REMITTANCE_SETTING_KEY_LIST } },
      select: { key: true, value: true },
    });
    return resolveRemittanceSettings(rows);
  }

  /** @throws RemittancePricingUnsetException */
  async requirePricing(): Promise<RemittancePricing> {
    const settings = await this.readOrNull();
    if (!settings) throw new RemittancePricingUnsetException([]);
    const picked = pickRemittancePricing(settings);
    if (!picked.pricing) {
      console.error(
        `[RemittanceConfig] missing or invalid: ${picked.unsetKeys.join(', ')}`
      );
      throw new RemittancePricingUnsetException(picked.unsetKeys);
    }
    return picked.pricing;
  }

  /** @throws RemittanceSettingUnsetException */
  async requireSetting<N extends RemittanceRequiredSettingName>(
    name: N
  ): Promise<N extends RemittanceNumberSettingName ? number : string> {
    const value = (await this.readOrNull())?.[name].value;
    if (value === null || value === undefined) {
      const { key } = REMITTANCE_SETTING_DEFINITIONS[name];
      console.error(`[RemittanceConfig] ${key} is missing or invalid`);
      throw new RemittanceSettingUnsetException(key);
    }
    return value as N extends RemittanceNumberSettingName ? number : string;
  }

  /** Off unless the row says `true`. A failed read answers `false`. */
  async isProgramEnabled(): Promise<boolean> {
    return (await this.readOrNull())?.programEnabled.value === true;
  }

  private async readOrNull(): Promise<ResolvedRemittanceSettings | null> {
    try {
      return await this.getSettings();
    } catch (error) {
      console.error('[RemittanceConfig] SystemConfig read failed:', error);
      return null;
    }
  }
}
