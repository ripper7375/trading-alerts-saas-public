'use client';

/**
 * Admin Affiliate Settings Page
 *
 * Allows admin to configure affiliate discount and commission percentages.
 * Changes are stored in SystemConfig and take effect immediately across
 * the entire SaaS platform.
 *
 * @module app/admin/settings/affiliate/page
 */

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useLocale } from '@/lib/context/locale-context';
import { figureText } from '@/lib/utils/figure-text';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

interface ConfigValue {
  value: number | null;
  updatedBy: string | null;
  updatedAt: string;
}

interface AffiliateSettings {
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

const asInput = (value: number): number | '' =>
  Number.isFinite(value) ? value : '';

const asSaved = (value: number): number | undefined =>
  Number.isFinite(value) ? value : undefined;

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// COMPONENT
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default function AdminAffiliateSettingsPage(): React.ReactElement {
  const {
    t,
    formatCurrency,
    formatDate: formatDateValue,
    formatTimestamp,
  } = useLocale();
  const [settings, setSettings] = useState<AffiliateSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Form state. NaN is an empty field: no figure is shown until the saved one
  // has been read.
  const [discountPercent, setDiscountPercent] = useState<number>(Number.NaN);
  const [commissionPercent, setCommissionPercent] = useState<number>(
    Number.NaN
  );
  const [codesPerMonth, setCodesPerMonth] = useState<number>(Number.NaN);
  const [basePrice, setBasePrice] = useState<number>(Number.NaN);
  const [threeDayPrice, setThreeDayPrice] = useState<number>(Number.NaN);
  const [annualPrice, setAnnualPrice] = useState<number>(Number.NaN);
  const [fourMonthPrice, setFourMonthPrice] = useState<number>(Number.NaN);
  const [trialDays, setTrialDays] = useState<number>(Number.NaN);
  const [maxAlerts, setMaxAlerts] = useState<number>(Number.NaN);
  const [reason, setReason] = useState<string>('');

  // Fetch current settings
  const fetchSettings = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/admin/settings/affiliate');

      if (!response.ok) {
        throw new Error(
          t('admin.affiliates.error_fetch_settings', 'Failed to fetch settings')
        );
      }

      const data: AffiliateSettings = await response.json();
      setSettings(data);

      // Initialize form with current values
      setDiscountPercent(data.discountPercent.value ?? Number.NaN);
      setCommissionPercent(data.commissionPercent.value ?? Number.NaN);
      setCodesPerMonth(data.codesPerMonth.value ?? Number.NaN);
      setBasePrice(data.basePrice.value ?? Number.NaN);
      setThreeDayPrice(data.threeDayPrice.value ?? Number.NaN);
      setAnnualPrice(data.annualPrice.value ?? Number.NaN);
      setFourMonthPrice(data.fourMonthPrice.value ?? Number.NaN);
      setTrialDays(data.trialDays?.value ?? Number.NaN);
      setMaxAlerts(data.maxAlerts?.value ?? Number.NaN);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('admin.affiliates.error_occurred', 'An error occurred')
      );
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  // Save settings
  const handleSave = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await fetch('/api/admin/settings/affiliate', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // an empty field is left as it is stored
          discountPercent: asSaved(discountPercent),
          commissionPercent: asSaved(commissionPercent),
          codesPerMonth: asSaved(codesPerMonth),
          basePrice: asSaved(basePrice),
          threeDayPrice: asSaved(threeDayPrice),
          annualPrice: asSaved(annualPrice),
          fourMonthPrice: asSaved(fourMonthPrice),
          trialDays: asSaved(trialDays),
          maxAlerts: asSaved(maxAlerts),
          reason: reason || undefined,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error ||
            t('admin.affiliates.error_save_settings', 'Failed to save settings')
        );
      }

      setSuccess(data.message);
      setReason('');

      // Refresh settings to get updated timestamps
      await fetchSettings();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('admin.affiliates.error_occurred', 'An error occurred')
      );
    } finally {
      setSaving(false);
    }
  };

  const formatDate = (dateString: string): string =>
    `${formatDateValue(dateString)} ${formatTimestamp(dateString)}`;

  // Calculate example commission
  const exampleNetPrice = basePrice * (1 - discountPercent / 100);
  const exampleCommission = exampleNetPrice * (commissionPercent / 100);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <Link
          href="/admin/affiliates"
          className="text-sm text-muted-foreground transition-colors hover:text-primary"
        >
          &larr;{' '}
          {t('admin.affiliates.back_to_affiliates_short', 'Back to Affiliates')}
        </Link>
        <h1 className="mt-4 text-2xl font-bold text-foreground sm:text-3xl">
          {t('admin.affiliates.settings_title', 'Affiliate Settings')}
        </h1>
        <p className="text-muted-foreground">
          {t(
            'admin.affiliates.settings_subtitle',
            'Configure discount and commission percentages for the affiliate program'
          )}
        </p>
      </div>

      {/* Error/Success Messages */}
      {error && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-red-500">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-emerald-600 dark:text-emerald-400">
          {success}
        </div>
      )}

      {/* Loading State */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Settings Form */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-foreground">
                {t('admin.affiliates.configuration', 'Configuration')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {discountPercent === 0 && commissionPercent === 0 && (
                <p className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-foreground">
                  {t(
                    'admin.affiliates.neutral_notice',
                    'Both rates are 0: the affiliate program is hidden from public pages and changes no price or payout. It still works by direct link. Set a rate above 0 to show it again. A code issued earlier never gives more than the rate set here.'
                  )}
                </p>
              )}
              <form onSubmit={handleSave} className="space-y-6">
                {/* Discount Percent */}
                <div className="space-y-1">
                  <Label htmlFor="discountPercent">
                    {t(
                      'admin.affiliates.customer_discount',
                      'Customer Discount (%)'
                    )}
                  </Label>
                  <Input
                    type="number"
                    id="discountPercent"
                    min="0"
                    max="100"
                    step="0.1"
                    value={asInput(discountPercent)}
                    onChange={(e) =>
                      setDiscountPercent(parseFloat(e.target.value))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.customer_discount_desc',
                      'Discount given to customers using affiliate codes'
                    )}
                  </p>
                  {settings?.discountPercent.updatedBy && (
                    <p className="text-xs text-muted-foreground/70">
                      {t(
                        'admin.affiliates.last_updated_by',
                        'Last updated by {who} on {date}'
                      )
                        .replace('{who}', settings.discountPercent.updatedBy)
                        .replace(
                          '{date}',
                          formatDate(settings.discountPercent.updatedAt)
                        )}
                    </p>
                  )}
                </div>

                {/* Commission Percent */}
                <div className="space-y-1">
                  <Label htmlFor="commissionPercent">
                    {t(
                      'admin.affiliates.affiliate_commission',
                      'Affiliate Commission (%)'
                    )}
                  </Label>
                  <Input
                    type="number"
                    id="commissionPercent"
                    min="0"
                    max="100"
                    step="0.1"
                    value={asInput(commissionPercent)}
                    onChange={(e) =>
                      setCommissionPercent(parseFloat(e.target.value))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.affiliate_commission_desc',
                      'Commission percentage on net revenue (after discount)'
                    )}
                  </p>
                  {settings?.commissionPercent.updatedBy && (
                    <p className="text-xs text-muted-foreground/70">
                      {t(
                        'admin.affiliates.last_updated_by',
                        'Last updated by {who} on {date}'
                      )
                        .replace('{who}', settings.commissionPercent.updatedBy)
                        .replace(
                          '{date}',
                          formatDate(settings.commissionPercent.updatedAt)
                        )}
                    </p>
                  )}
                </div>

                {/* Codes Per Month */}
                <div className="space-y-1">
                  <Label htmlFor="codesPerMonth">
                    {t('admin.affiliates.codes_per_month', 'Codes Per Month')}
                  </Label>
                  <Input
                    type="number"
                    id="codesPerMonth"
                    min="1"
                    max="100"
                    value={asInput(codesPerMonth)}
                    onChange={(e) =>
                      setCodesPerMonth(parseInt(e.target.value, 10))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.codes_per_month_desc',
                      'Number of codes distributed to each affiliate monthly'
                    )}
                  </p>
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    {t(
                      'admin.affiliates.codes_per_month_limit',
                      'Allowed values: 1 to 100. Do not enter 0, or nothing on this form will be saved.'
                    )}
                  </p>
                </div>

                {/* Base Price */}
                <div className="space-y-1">
                  <Label htmlFor="basePrice">
                    {t(
                      'admin.affiliates.monthly_subscription_price',
                      'Monthly Subscription Price ($)'
                    )}
                  </Label>
                  <Input
                    type="number"
                    id="basePrice"
                    min="0"
                    step="0.01"
                    value={asInput(basePrice)}
                    onChange={(e) => setBasePrice(parseFloat(e.target.value))}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.monthly_subscription_price_desc',
                      'Regular monthly subscription price before discount'
                    )}
                  </p>
                </div>

                {/* 3-Day Trial Price */}
                <div className="space-y-1">
                  <Label htmlFor="threeDayPrice">
                    {t(
                      'admin.affiliates.three_day_trial_price',
                      '3-Day Trial Price ($)'
                    )}
                  </Label>
                  <Input
                    type="number"
                    id="threeDayPrice"
                    min="0"
                    step="0.01"
                    value={asInput(threeDayPrice)}
                    onChange={(e) =>
                      setThreeDayPrice(parseFloat(e.target.value))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.three_day_trial_price_desc',
                      '3-day trial plan price in USD (dLocal countries only)'
                    )}
                  </p>
                </div>

                {/* Annual PRO Price */}
                <div className="space-y-1">
                  <Label htmlFor="annualPrice">
                    {t('admin.affiliates.annual_price', 'Annual PRO Price ($)')}
                  </Label>
                  <Input
                    type="number"
                    id="annualPrice"
                    min="0"
                    step="0.01"
                    value={asInput(annualPrice)}
                    onChange={(e) => setAnnualPrice(parseFloat(e.target.value))}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.annual_price_desc',
                      'PRO price in USD for a year, billed once a year (Stripe and dLocal). Existing annual subscribers keep their price.'
                    )}
                  </p>
                </div>

                {/* Four-month PRO Price */}
                <div className="space-y-1">
                  <Label htmlFor="fourMonthPrice">
                    {t(
                      'admin.affiliates.four_month_price',
                      'Four-month PRO Price ($)'
                    )}
                  </Label>
                  <Input
                    type="number"
                    id="fourMonthPrice"
                    min="0"
                    step="0.01"
                    value={asInput(fourMonthPrice)}
                    onChange={(e) =>
                      setFourMonthPrice(parseFloat(e.target.value))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.four_month_price_desc',
                      'PRO price in USD for four months, billed once every four months. Sold only while the pricing flag is on. Existing subscribers keep their price.'
                    )}
                  </p>
                </div>

                {/* Free trial length */}
                <div className="space-y-1">
                  <Label htmlFor="trialDays">
                    {t(
                      'admin.affiliates.trial_days',
                      'Free trial length (days)'
                    )}
                  </Label>
                  <Input
                    type="number"
                    id="trialDays"
                    min="1"
                    max="90"
                    step="1"
                    value={asInput(trialDays)}
                    onChange={(e) =>
                      setTrialDays(Number(e.target.value || 'NaN'))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.trial_days_desc',
                      'Applies to trials started from now on. Pages follow within a few minutes.'
                    )}
                  </p>
                </div>

                {/* PRO alert limit */}
                <div className="space-y-1">
                  <Label htmlFor="maxAlerts">
                    {t(
                      'admin.affiliates.max_alerts',
                      'Active alerts per PRO member'
                    )}
                  </Label>
                  <Input
                    type="number"
                    id="maxAlerts"
                    min="1"
                    max="1000"
                    step="1"
                    value={asInput(maxAlerts)}
                    onChange={(e) =>
                      setMaxAlerts(Number(e.target.value || 'NaN'))
                    }
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.max_alerts_desc',
                      'Lowering it keeps existing alerts; members cannot add more until they are under the limit.'
                    )}
                  </p>
                </div>

                {/* Change Reason */}
                <div className="space-y-1">
                  <Label htmlFor="reason">
                    {t(
                      'admin.affiliates.reason_for_change',
                      'Reason for Change (Optional)'
                    )}
                  </Label>
                  <Input
                    type="text"
                    id="reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder={t(
                      'admin.affiliates.reason_placeholder_promo',
                      'e.g., Holiday promotion, Market adjustment'
                    )}
                  />
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'admin.affiliates.recorded_in_audit',
                      'This will be recorded in the audit history'
                    )}
                  </p>
                </div>

                {/* Submit Button */}
                <Button
                  type="submit"
                  disabled={saving || !settings}
                  className="w-full"
                >
                  {saving ? t('Saving...') : t('Save Changes', 'Save Changes')}
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Preview Panel */}
          <div className="space-y-6">
            {/* Example Calculation */}
            <Card className="border-border bg-card">
              <CardHeader>
                <CardTitle className="text-foreground">
                  {t(
                    'admin.affiliates.example_calculation',
                    'Example Calculation'
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {t('admin.affiliates.regular_price', 'Regular Price:')}
                  </span>
                  <span className="font-medium text-foreground">
                    {formatCurrency(basePrice)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-600 dark:text-amber-400">
                  <span>
                    {t(
                      'admin.affiliates.discount_pct',
                      'Discount ({n}%):'
                    ).replace('{n}', figureText(discountPercent))}
                  </span>
                  <span className="font-medium">
                    -{formatCurrency((basePrice * discountPercent) / 100)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-border pt-2">
                  <span className="text-muted-foreground">
                    {t('admin.affiliates.customer_pays', 'Customer Pays:')}
                  </span>
                  <span className="font-semibold text-foreground">
                    {formatCurrency(exampleNetPrice)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                  <span>
                    {t(
                      'admin.affiliates.affiliate_earns_pct',
                      'Affiliate Earns ({n}%):'
                    ).replace('{n}', figureText(commissionPercent))}
                  </span>
                  <span className="font-semibold">
                    {formatCurrency(exampleCommission)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-blue-500">
                  <span>
                    {t('admin.affiliates.company_revenue', 'Company Revenue:')}
                  </span>
                  <span className="font-semibold">
                    {formatCurrency(exampleNetPrice - exampleCommission)}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Important Notes */}
            <Card className="border-amber-500/30 bg-amber-500/10">
              <CardContent className="p-4">
                <h3 className="mb-2 font-semibold text-amber-700 dark:text-amber-300">
                  {t('admin.affiliates.important_notes', 'Important Notes')}
                </h3>
                <ul className="space-y-2 text-sm text-amber-700 dark:text-amber-300">
                  <li>
                    {t(
                      'admin.affiliates.note_effect_immediately',
                      'A rate change takes effect immediately, for new codes and for codes already issued'
                    )}
                  </li>
                  <li>
                    {t(
                      'admin.affiliates.note_existing_codes',
                      'A code already issued gives no more than the rate set here, and never more than its own rate'
                    )}
                  </li>
                  <li>
                    {t(
                      'admin.affiliates.note_caching',
                      'Frontend pages will update within 5 minutes due to caching'
                    )}
                  </li>
                  <li>
                    {t(
                      'admin.affiliates.note_audit_log',
                      'All changes are logged in the audit history'
                    )}
                  </li>
                </ul>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Related settings (DECISION-LOG F83, spec §8A.4): money in here,
          money out on the payout settings page — same SystemConfig store. */}
      <p className="text-xs text-muted-foreground">
        {t(
          'admin.settings.affiliate.related_prefix',
          'Related settings: minimum payout, pause switch and batch size are on'
        )}{' '}
        <Link
          href="/admin/disbursement/settings"
          className="underline hover:text-foreground"
        >
          {t('admin.settings.affiliate.related_link', 'Payout Settings')}
        </Link>
        .
      </p>
    </div>
  );
}
