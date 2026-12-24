/**
 * Affiliate Dynamic Configuration (Database-backed)
 *
 * Ported from lib/affiliate/db.ts (Session 4A-2, File 2/6). Fetches
 * affiliate program configuration from SystemConfig, allowing admins to
 * change discount/commission/pricing values without a code deployment.
 *
 * @module affiliate/affiliate-config.service
 */

import { Injectable, ServiceUnavailableException } from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';

import {
  AFFILIATE_CONFIG,
  type DynamicAffiliateConfig,
} from './affiliate.constants';

/** What the customer is told when an amount to charge cannot be read. */
export const PRICE_UNAVAILABLE_MESSAGE =
  'We could not confirm the price, so you have not been charged. Please try again.';

/**
 * 503 for a price that SystemConfig did not give: the database did not answer,
 * or the row is missing or unreadable. Nothing is charged then.
 */
export class PriceUnavailableException extends ServiceUnavailableException {
  constructor(readonly key: string) {
    super({
      error: PRICE_UNAVAILABLE_MESSAGE,
      message: PRICE_UNAVAILABLE_MESSAGE,
      code: 'PRICE_UNAVAILABLE',
    });
  }
}

const isPrice = (value: number): boolean => value > 0;
const isPercent = (value: number): boolean => value >= 0 && value <= 100;

@Injectable()
export class AffiliateConfigService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Fetch current affiliate configuration from SystemConfig database.
   *
   * @returns Current affiliate configuration from database
   */
  async getAffiliateConfigFromDB(): Promise<DynamicAffiliateConfig> {
    try {
      const configs = await this.prisma.systemConfig.findMany({
        where: {
          key: {
            in: [
              'affiliate_discount_percent',
              'affiliate_commission_percent',
              'affiliate_codes_per_month',
              'affiliate_base_price',
              'affiliate_three_day_price',
              'affiliate_annual_price',
              'affiliate_four_month_price',
            ],
          },
        },
      });

      const configMap: Record<string, string> = {};
      for (const config of configs) {
        configMap[config.key] = config.value;
      }

      return {
        discountPercent: parseFloat(
          configMap['affiliate_discount_percent'] || '20.0'
        ),
        commissionPercent: parseFloat(
          configMap['affiliate_commission_percent'] || '20.0'
        ),
        codesPerMonth: parseInt(
          configMap['affiliate_codes_per_month'] || '15',
          10
        ),
        // NaN with no row: a price is never assumed (charges use the strict
        // getters, which refuse)
        basePriceUsd: parseFloat(configMap['affiliate_base_price'] ?? ''),
        threeDayPriceUsd: parseFloat(
          configMap['affiliate_three_day_price'] ?? ''
        ),
        annualPriceUsd: parseFloat(configMap['affiliate_annual_price'] ?? ''),
        fourMonthPriceUsd: parseFloat(
          configMap['affiliate_four_month_price'] ?? ''
        ),
      };
    } catch (error) {
      console.error(
        '[AffiliateConfig] Failed to fetch config from DB, using defaults:',
        error
      );
      // Return defaults on error
      return {
        discountPercent: AFFILIATE_CONFIG.DISCOUNT_PERCENT,
        commissionPercent: AFFILIATE_CONFIG.COMMISSION_PERCENT,
        codesPerMonth: AFFILIATE_CONFIG.CODES_PER_MONTH,
        basePriceUsd: Number.NaN,
        threeDayPriceUsd: Number.NaN,
        annualPriceUsd: Number.NaN,
        fourMonthPriceUsd: Number.NaN,
      };
    }
  }

  /**
   * Get discount percent from SystemConfig
   */
  async getDiscountPercent(): Promise<number> {
    return this.chargeFigure('affiliate_discount_percent', isPercent);
  }

  /**
   * Get commission percent from SystemConfig
   */
  async getCommissionPercent(): Promise<number> {
    const config = await this.getAffiliateConfigFromDB();
    return config.commissionPercent;
  }

  /**
   * Get codes per month from SystemConfig
   */
  async getCodesPerMonth(): Promise<number> {
    const config = await this.getAffiliateConfigFromDB();
    return config.codesPerMonth;
  }

  /**
   * Get base price from SystemConfig
   */
  async getBasePriceUsd(): Promise<number> {
    return this.chargeFigure('affiliate_base_price', isPrice);
  }

  /**
   * Get 3-day trial price from SystemConfig
   */
  async getThreeDayPriceUsd(): Promise<number> {
    return this.chargeFigure('affiliate_three_day_price', isPrice);
  }

  /**
   * Get the annual PRO price from SystemConfig (`affiliate_annual_price`)
   */
  async getAnnualPriceUsd(): Promise<number> {
    return this.chargeFigure('affiliate_annual_price', isPrice);
  }

  /**
   * Get the four-month PRO price from SystemConfig (`affiliate_four_month_price`)
   */
  async getFourMonthPriceUsd(): Promise<number> {
    return this.chargeFigure('affiliate_four_month_price', isPrice);
  }
  /**
   * One figure that decides what a customer pays. Unlike
   * `getAffiliateConfigFromDB()` (reports), it never falls back to a code
   * default.
   *
   * @throws PriceUnavailableException
   */
  private async chargeFigure(
    key: string,
    accepts: (value: number) => boolean
  ): Promise<number> {
    let value: number;
    try {
      const rows = await this.prisma.systemConfig.findMany({
        where: { key: { in: [key] } },
      });
      value = parseFloat(rows.find((row) => row.key === key)?.value ?? '');
    } catch (error) {
      console.error(`[AffiliateConfig] Failed to read ${key}:`, error);
      throw new PriceUnavailableException(key);
    }
    if (!Number.isFinite(value) || !accepts(value)) {
      console.error(`[AffiliateConfig] ${key} is missing or invalid`);
      throw new PriceUnavailableException(key);
    }
    return value;
  }
}
