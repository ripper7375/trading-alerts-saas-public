/**
 * Admin Affiliate Settings API
 *
 * Allows admin to view and update affiliate discount and commission percentages,
 * plan prices, the length of the free trial and the PRO alert limit.
 * Changes are stored in SystemConfig and create audit history entries.
 *
 * @module app/api/admin/settings/affiliate/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db/prisma';
import { requireAdmin } from '@/lib/auth/session';
import { AuthError } from '@/lib/auth/errors';
import {
  isPlanTerm,
  PLAN_TERM_BOUNDS,
  PLAN_TERM_KEYS,
} from '@/lib/billing/plan-terms';
import { DEFAULT_PLAN_TERMS } from '@/lib/billing/plan-terms-text';
import { refreshPublicConfig } from '@/lib/billing/public-config';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface ConfigValue {
  /** `null` for a price or discount SystemConfig has no row for */
  value: number | null;
  updatedBy: string | null;
  updatedAt: string;
}

interface GetResponse {
  discountPercent: ConfigValue;
  commissionPercent: ConfigValue;
  codesPerMonth: ConfigValue;
  basePrice: ConfigValue;
  threeDayPrice: ConfigValue;
  annualPrice: ConfigValue;
  fourMonthPrice: ConfigValue;
  trialDays: ConfigValue;
  maxAlerts: ConfigValue;
}

interface PatchRequest {
  discountPercent?: number;
  commissionPercent?: number;
  codesPerMonth?: number;
  basePrice?: number;
  threeDayPrice?: number;
  annualPrice?: number;
  fourMonthPrice?: number;
  trialDays?: number;
  maxAlerts?: number;
  reason?: string;
}

interface PatchResponse {
  success: boolean;
  message: string;
  changes: Array<{
    setting: string;
    oldValue: string;
    newValue: string;
  }>;
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CONFIG KEYS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const CONFIG_KEYS = {
  discountPercent: 'affiliate_discount_percent',
  commissionPercent: 'affiliate_commission_percent',
  codesPerMonth: 'affiliate_codes_per_month',
  basePrice: 'affiliate_base_price',
  threeDayPrice: 'affiliate_three_day_price',
  annualPrice: 'affiliate_annual_price',
  fourMonthPrice: 'affiliate_four_month_price',
  ...PLAN_TERM_KEYS,
} as const;

/**
 * While these two rows do not exist the system applies these values. Prices and
 * the discount have no stand-in: the form shows them empty until saved.
 */
const APPLIED_WITHOUT_ROW = {
  affiliate_commission_percent: '20.0',
  affiliate_codes_per_month: '15',
} as const;

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// GET HANDLER
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * GET /api/admin/settings/affiliate
 *
 * Returns current affiliate settings with metadata (who last updated, when).
 * Requires admin authentication.
 */
export async function GET(
  _request: NextRequest
): Promise<NextResponse<GetResponse | { error: string }>> {
  try {
    // Require admin authentication
    await requireAdmin();

    // Fetch all affiliate config keys
    const configs = await prisma.systemConfig.findMany({
      where: {
        key: {
          in: Object.values(CONFIG_KEYS),
        },
      },
    });

    // Create lookup map
    const configMap: Record<
      string,
      { value: string; updatedBy: string | null; updatedAt: Date }
    > = {};
    for (const config of configs) {
      configMap[config.key] = {
        value: config.value,
        updatedBy: config.updatedBy,
        updatedAt: config.updatedAt,
      };
    }

    const read = (key: string, applied?: string): ConfigValue => {
      const row = configMap[key];
      const value = Number.parseFloat(row?.value ?? applied ?? '');
      return {
        value: Number.isFinite(value) ? value : null,
        updatedBy: row?.updatedBy ?? null,
        updatedAt: row?.updatedAt?.toISOString() ?? new Date().toISOString(),
      };
    };

    const response: GetResponse = {
      discountPercent: read(CONFIG_KEYS.discountPercent),
      commissionPercent: read(
        CONFIG_KEYS.commissionPercent,
        APPLIED_WITHOUT_ROW.affiliate_commission_percent
      ),
      codesPerMonth: read(
        CONFIG_KEYS.codesPerMonth,
        APPLIED_WITHOUT_ROW.affiliate_codes_per_month
      ),
      basePrice: read(CONFIG_KEYS.basePrice),
      threeDayPrice: read(CONFIG_KEYS.threeDayPrice),
      annualPrice: read(CONFIG_KEYS.annualPrice),
      fourMonthPrice: read(CONFIG_KEYS.fourMonthPrice),
      trialDays: read(
        CONFIG_KEYS.trialDays,
        String(DEFAULT_PLAN_TERMS.trialDays)
      ),
      maxAlerts: read(
        CONFIG_KEYS.maxAlerts,
        String(DEFAULT_PLAN_TERMS.maxAlerts)
      ),
    };

    return NextResponse.json(response);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    console.error(
      '[Admin Settings] Failed to fetch affiliate settings:',
      error
    );
    return NextResponse.json(
      { error: 'Failed to fetch settings' },
      { status: 500 }
    );
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// PATCH HANDLER
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * PATCH /api/admin/settings/affiliate
 *
 * Updates affiliate settings (discount %, commission %, codes per month).
 * Creates history entries for audit trail.
 * Requires admin authentication.
 */
export async function PATCH(
  request: NextRequest
): Promise<NextResponse<PatchResponse | { error: string }>> {
  try {
    // Require admin authentication
    const session = await requireAdmin();
    const adminEmail = session.user?.email || 'unknown';
    const adminId = session.user?.id || 'unknown';

    // Parse request body
    const body: PatchRequest = await request.json();
    const {
      discountPercent,
      commissionPercent,
      codesPerMonth,
      basePrice,
      threeDayPrice,
      annualPrice,
      fourMonthPrice,
      trialDays,
      maxAlerts,
      reason,
    } = body;

    // Validate values
    const notANumber = Object.keys(CONFIG_KEYS).find((field) => {
      const value: unknown = body[field as keyof typeof CONFIG_KEYS];
      return value !== undefined && !Number.isFinite(value);
    });
    if (notANumber) {
      return NextResponse.json(
        { error: `${notANumber} must be a number` },
        { status: 400 }
      );
    }

    if (discountPercent !== undefined) {
      if (discountPercent < 0 || discountPercent > 100) {
        return NextResponse.json(
          { error: 'Discount percent must be between 0 and 100' },
          { status: 400 }
        );
      }
    }

    if (commissionPercent !== undefined) {
      if (commissionPercent < 0 || commissionPercent > 100) {
        return NextResponse.json(
          { error: 'Commission percent must be between 0 and 100' },
          { status: 400 }
        );
      }
    }

    if (codesPerMonth !== undefined) {
      if (codesPerMonth < 1 || codesPerMonth > 100) {
        return NextResponse.json(
          { error: 'Codes per month must be between 1 and 100' },
          { status: 400 }
        );
      }
    }

    if (basePrice !== undefined) {
      if (!(basePrice > 0)) {
        return NextResponse.json(
          { error: 'Base price must be positive' },
          { status: 400 }
        );
      }
    }

    if (threeDayPrice !== undefined) {
      if (!(threeDayPrice > 0)) {
        return NextResponse.json(
          { error: '3-day trial price must be positive' },
          { status: 400 }
        );
      }
    }

    if (annualPrice !== undefined) {
      if (!(annualPrice > 0)) {
        return NextResponse.json(
          { error: 'Annual price must be positive' },
          { status: 400 }
        );
      }
    }

    if (fourMonthPrice !== undefined) {
      if (!(fourMonthPrice > 0)) {
        return NextResponse.json(
          { error: 'Four-month price must be positive' },
          { status: 400 }
        );
      }
    }

    for (const name of ['trialDays', 'maxAlerts'] as const) {
      if (body[name] !== undefined && !isPlanTerm(name, body[name])) {
        const { min, max } = PLAN_TERM_BOUNDS[name];
        return NextResponse.json(
          { error: `${name} must be a whole number from ${min} to ${max}` },
          { status: 400 }
        );
      }
    }

    const changes: PatchResponse['changes'] = [];

    // Update discount percent
    if (discountPercent !== undefined) {
      const change = await updateConfig(
        CONFIG_KEYS.discountPercent,
        discountPercent.toString(),
        adminId,
        adminEmail,
        reason
      );
      if (change) {
        changes.push({ setting: 'discountPercent', ...change });
      }
    }

    // Update commission percent
    if (commissionPercent !== undefined) {
      const change = await updateConfig(
        CONFIG_KEYS.commissionPercent,
        commissionPercent.toString(),
        adminId,
        adminEmail,
        reason
      );
      if (change) {
        changes.push({ setting: 'commissionPercent', ...change });
      }
    }

    // Update codes per month
    if (codesPerMonth !== undefined) {
      const change = await updateConfig(
        CONFIG_KEYS.codesPerMonth,
        codesPerMonth.toString(),
        adminId,
        adminEmail,
        reason
      );
      if (change) {
        changes.push({ setting: 'codesPerMonth', ...change });
      }
    }

    // Update base price
    if (basePrice !== undefined) {
      const change = await updateConfig(
        CONFIG_KEYS.basePrice,
        basePrice.toString(),
        adminId,
        adminEmail,
        reason
      );
      if (change) {
        changes.push({ setting: 'basePrice', ...change });
      }
    }

    // Update 3-day trial price
    if (threeDayPrice !== undefined) {
      const change = await updateConfig(
        CONFIG_KEYS.threeDayPrice,
        threeDayPrice.toString(),
        adminId,
        adminEmail,
        reason
      );
      if (change) {
        changes.push({ setting: 'threeDayPrice', ...change });
      }
    }

    // Update annual PRO price
    if (annualPrice !== undefined) {
      const change = await updateConfig(
        CONFIG_KEYS.annualPrice,
        annualPrice.toString(),
        adminId,
        adminEmail,
        reason
      );
      if (change) {
        changes.push({ setting: 'annualPrice', ...change });
      }
    }

    // Update four-month PRO price
    if (fourMonthPrice !== undefined) {
      const change = await updateConfig(
        CONFIG_KEYS.fourMonthPrice,
        fourMonthPrice.toString(),
        adminId,
        adminEmail,
        reason
      );
      if (change) {
        changes.push({ setting: 'fourMonthPrice', ...change });
      }
    }

    for (const [name, value] of [
      ['trialDays', trialDays],
      ['maxAlerts', maxAlerts],
    ] as const) {
      if (value === undefined) continue;
      const change = await updateConfig(
        CONFIG_KEYS[name],
        value.toString(),
        adminId,
        adminEmail,
        reason
      );
      if (change) {
        changes.push({ setting: name, ...change });
      }
    }

    console.log(
      `[Admin Settings] Admin ${adminEmail} updated affiliate settings:`,
      changes
    );

    // the saved figures become the last real value at once
    if (changes.length > 0) {
      await refreshPublicConfig().catch((error) => {
        console.error('[Admin Settings] Price cache not refreshed:', error);
      });
    }

    return NextResponse.json({
      success: true,
      message:
        changes.length > 0
          ? 'Affiliate settings updated. Changes will propagate across all pages within 5 minutes.'
          : 'No changes made.',
      changes,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    console.error(
      '[Admin Settings] Failed to update affiliate settings:',
      error
    );
    return NextResponse.json(
      { error: 'Failed to update settings' },
      { status: 500 }
    );
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// HELPER FUNCTIONS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Update a single config value and create history entry
 */
async function updateConfig(
  key: string,
  newValue: string,
  adminId: string,
  adminEmail: string,
  reason?: string
): Promise<{ oldValue: string; newValue: string } | null> {
  // Get current value
  const current = await prisma.systemConfig.findUnique({
    where: { key },
  });

  // Skip if value hasn't changed. A missing row is always written: a price
  // cannot be charged without one.
  if (current?.value === newValue) {
    return null;
  }
  const oldValue = current?.value ?? '(not set)';

  // Upsert the config
  await prisma.systemConfig.upsert({
    where: { key },
    create: {
      key,
      value: newValue,
      valueType: 'number',
      category: 'affiliate',
      description: getDescription(key),
      updatedBy: adminId,
    },
    update: {
      value: newValue,
      updatedBy: adminId,
    },
  });

  // Create history entry
  await prisma.systemConfigHistory.create({
    data: {
      configKey: key,
      oldValue,
      newValue,
      changedBy: adminEmail,
      reason,
    },
  });

  return { oldValue, newValue };
}

/**
 * Get description for a config key
 */
function getDescription(key: string): string {
  switch (key) {
    case 'affiliate_discount_percent':
      return 'Discount percentage for customers using affiliate codes';
    case 'affiliate_commission_percent':
      return 'Commission percentage for affiliates on net revenue';
    case 'affiliate_codes_per_month':
      return 'Number of codes distributed to each affiliate monthly';
    case 'affiliate_base_price':
      return 'Base subscription price in USD before discount';
    case 'affiliate_three_day_price':
      return '3-day trial plan price in USD (dLocal only)';
    case 'affiliate_annual_price':
      return 'Annual PRO subscription price in USD (billed once a year)';
    case 'affiliate_four_month_price':
      return 'Four-month PRO subscription price in USD (billed once every four months)';
    case 'pro_trial_days':
      return 'Length of the PRO free trial, in days';
    case 'pro_max_alerts':
      return 'Active alerts a PRO member may hold';
    default:
      return '';
  }
}
