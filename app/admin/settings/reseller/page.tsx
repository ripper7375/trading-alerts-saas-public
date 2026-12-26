'use client';

/**
 * Reseller Settings — Client Component (Reseller Milestone 1)
 *
 * Every value here is a real `SystemConfig` row (category `reseller`), written
 * through `PATCH /api/admin/settings/reseller` with a required reason and audited
 * in `SystemConfigHistory`. The four money settings (wholesale price, retail
 * MSRP floor, view bonus rate, view bonus cap) have NO default: each shows
 * `unset` until an admin saves it, and the program switch stays disabled until
 * all four are saved. New contracts copy these figures when they are created;
 * a signed contract keeps the figures it was signed with.
 *
 * Read-only on purpose: the env emergency stop `RESELLER_PROGRAM_ENABLED=false`
 * (shown, never overridden here). Same shape as `/admin/disbursement/settings`.
 */

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ToastContainer } from '@/components/ui/toast-container';
import { useToast } from '@/hooks/use-toast';
import { useLocale } from '@/lib/context/locale-context';
import { PRIMARY_PLATFORMS } from '@/lib/reseller/application-constants';
import { BONUS_GEO_MODES } from '@/lib/reseller/bonus-terms';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// TYPES
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

type Source = 'database' | 'default' | 'unset' | 'invalid';

type NumericName =
  | 'wholesalePriceUsd'
  | 'retailPriceUsd'
  | 'viewBonusRatePer1kUsd'
  | 'viewBonusCapUsd'
  | 'codeDurationDays'
  | 'defaultBatchSize'
  | 'maxUnpaidCodes'
  | 'pendingCodeTtlDays'
  | 'remittanceSlaHours'
  | 'viewBonusWindowDays'
  | 'minGeoSharePct'
  | 'viewBonusGraceDays'
  | 'maxBonusVideosPerContract'
  | 'bonusMinPayoutUsd'
  | 'buyerMaxWaitingClaims'
  | 'raisedUnpaidCapMax'
  | 'trustedMinOnTimePct'
  | 'trustedMinRating'
  | 'trustedMinReviews';

type PlatformListName = 'bonusGeoPlatforms' | 'allowedPlatforms';

type MoneyName = Extract<
  NumericName,
  | 'wholesalePriceUsd'
  | 'retailPriceUsd'
  | 'viewBonusRatePer1kUsd'
  | 'viewBonusCapUsd'
>;

interface LastChange {
  changedBy: string;
  changedAt: string;
}

interface SettingMeta<T> {
  key: string;
  value: T | null;
  default: T | null;
  min?: number;
  max?: number;
  integer?: boolean;
  money?: boolean;
  /** true = an empty field means "no limit" (saved as null). */
  nullable?: boolean;
  source: Source;
  invalidStoredValue?: string;
  description: string;
  updatedBy: string | null;
  updatedAt: string | null;
  lastChange: LastChange | null;
}

interface RecentChange {
  id: string;
  setting: string;
  configKey: string;
  oldValue: string;
  newValue: string;
  changedBy: string;
  reason: string | null;
  changedAt: string;
}

type SettingsMap = Record<NumericName, SettingMeta<number>> & {
  enabled: SettingMeta<boolean>;
  claimEnabled: SettingMeta<boolean>;
  reviewsEnabled: SettingMeta<boolean>;
  stripeCheckoutEnabled: SettingMeta<boolean>;
  eligibleCountries: SettingMeta<string[]>;
  bonusGeoMode: SettingMeta<string>;
  bonusGeoPlatforms: SettingMeta<string[]>;
  allowedPlatforms: SettingMeta<string[]>;
};

interface SettingsResponse {
  settings: SettingsMap;
  effective: { enabled: boolean; envKillSwitch: boolean };
  moneyUnset: MoneyName[];
  recentChanges: RecentChange[];
  version: string | null;
}

type Draft = Record<NumericName, string> & {
  enabled: boolean;
  claimEnabled: boolean;
  reviewsEnabled: boolean;
  stripeCheckoutEnabled: boolean;
  eligibleCountries: string;
  bonusGeoMode: string;
  bonusGeoPlatforms: string[];
  allowedPlatforms: string[];
};

interface PendingChange {
  setting: keyof Draft;
  from: string;
  to: string;
}

const MONEY: MoneyName[] = [
  'wholesalePriceUsd',
  'retailPriceUsd',
  'viewBonusRatePer1kUsd',
  'viewBonusCapUsd',
];
const INVENTORY: NumericName[] = [
  'codeDurationDays',
  'defaultBatchSize',
  'maxUnpaidCodes',
  'pendingCodeTtlDays',
  'remittanceSlaHours',
  'buyerMaxWaitingClaims',
  'raisedUnpaidCapMax',
  'trustedMinOnTimePct',
  'trustedMinRating',
  'trustedMinReviews',
];
const BONUS: NumericName[] = [
  'viewBonusWindowDays',
  'minGeoSharePct',
  'viewBonusGraceDays',
  'maxBonusVideosPerContract',
  'bonusMinPayoutUsd',
];
const PLATFORM_LISTS: PlatformListName[] = [
  'allowedPlatforms',
  'bonusGeoPlatforms',
];
const NUMERIC: NumericName[] = [...MONEY, ...INVENTORY, ...BONUS];

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// HELPERS
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function toDraft(data: SettingsResponse): Draft {
  const draft = {
    enabled: data.settings.enabled.value === true,
    claimEnabled: data.settings.claimEnabled.value === true,
    reviewsEnabled: data.settings.reviewsEnabled.value === true,
    stripeCheckoutEnabled: data.settings.stripeCheckoutEnabled.value === true,
    eligibleCountries: (data.settings.eligibleCountries.value ?? []).join(', '),
    bonusGeoMode: data.settings.bonusGeoMode.value ?? 'VIEWS_AND_GEO',
    bonusGeoPlatforms: data.settings.bonusGeoPlatforms.value ?? [],
    allowedPlatforms: data.settings.allowedPlatforms.value ?? [],
  } as Draft;
  for (const name of NUMERIC) {
    const value = data.settings[name].value;
    draft[name] = value === null ? '' : String(value);
  }
  return draft;
}

/** Parsed number, or null when the text is not a valid value for the field. */
function parseNumeric(text: string, meta: SettingMeta<number>): number | null {
  if (text.trim() === '') return null;
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  if (meta.min !== undefined && value < meta.min) return null;
  if (meta.max !== undefined && value > meta.max) return null;
  if (meta.integer && !Number.isInteger(value)) return null;
  if (!meta.integer && Math.abs(value * 100 - Math.round(value * 100)) > 1e-6)
    return null;
  return value;
}

/** A platform list in the catalog's order, so ticking order never counts as a change. */
function orderPlatforms(list: string[]): string[] {
  return PRIMARY_PLATFORMS.filter((platform) => list.includes(platform));
}

/** Parsed country list, or null when it is empty, malformed or has duplicates. */
function parseCountries(text: string): string[] | null {
  const codes = text
    .split(/[\s,]+/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  if (codes.length === 0) return null;
  if (!codes.every((c) => /^[A-Z]{2}$/.test(c))) return null;
  if (new Set(codes).size !== codes.length) return null;
  return codes;
}

function sourceBadgeClass(source: Source): string {
  switch (source) {
    case 'database':
      return 'border-emerald-600 text-emerald-600';
    case 'default':
      return 'border-border text-muted-foreground';
    case 'unset':
      return 'border-amber-500 text-amber-600 dark:text-amber-400';
    default:
      return 'border-red-600 text-red-600';
  }
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// PAGE
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default function ResellerSettingsPage(): React.ReactElement {
  const { t, formatDate, formatTimestamp } = useLocale();
  const formatWhen = (utc: string): string =>
    `${formatDate(utc)} ${formatTimestamp(utc)}`;
  const { toasts, success: showSuccess, removeToast } = useToast();

  const [data, setData] = useState<SettingsResponse | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reason, setReason] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    try {
      setIsLoading(true);
      const response = await fetch('/api/admin/settings/reseller');
      const body = await response.json();
      if (!response.ok) {
        throw new Error(
          body.error ||
            t(
              'admin.reseller.settings.error_load',
              'Failed to load reseller settings'
            )
        );
      }
      setData(body as SettingsResponse);
      setDraft(toDraft(body as SettingsResponse));
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('admin.dashboard.unknown_error', 'Unknown error')
      );
    } finally {
      setIsLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const labelFor = (setting: keyof Draft): string => {
    switch (setting) {
      case 'enabled':
        return t(
          'admin.reseller.settings.enabled_label',
          'Reseller program enabled'
        );
      case 'claimEnabled':
        return t(
          'admin.reseller.settings.claim_label',
          'Buyers can register unfunded codes'
        );
      case 'reviewsEnabled':
        return t(
          'admin.reseller.settings.reviews_label',
          'Customers can rate resellers'
        );
      case 'trustedMinRating':
        return t(
          'admin.reseller.settings.min_rating_label',
          'Trusted reseller: rating average'
        );
      case 'trustedMinReviews':
        return t(
          'admin.reseller.settings.min_reviews_label',
          'Trusted reseller: number of reviews'
        );
      case 'buyerMaxWaitingClaims':
        return t(
          'admin.reseller.settings.buyer_claims_label',
          'Waiting codes per buyer account'
        );
      case 'raisedUnpaidCapMax':
        return t(
          'admin.reseller.settings.raised_cap_label',
          'Highest raised unpaid-code ceiling'
        );
      case 'trustedMinOnTimePct':
        return t(
          'admin.reseller.settings.on_time_label',
          'Trusted reseller: paid on time (%)'
        );
      case 'stripeCheckoutEnabled':
        return t(
          'admin.reseller.settings.stripe_checkout_label',
          'Card (Stripe) checkout enabled'
        );
      case 'wholesalePriceUsd':
        return t(
          'admin.reseller.settings.wholesale_label',
          'Wholesale price per code (USD)'
        );
      case 'retailPriceUsd':
        return t(
          'admin.reseller.settings.retail_label',
          'Retail MSRP floor (USD)'
        );
      case 'viewBonusRatePer1kUsd':
        return t(
          'admin.reseller.settings.bonus_rate_label',
          'View bonus per 1,000 verified views (USD)'
        );
      case 'viewBonusCapUsd':
        return t(
          'admin.reseller.settings.bonus_cap_label',
          'View bonus cap per video (USD)'
        );
      case 'codeDurationDays':
        return t('admin.reseller.settings.duration_label', 'PRO days per code');
      case 'defaultBatchSize':
        return t(
          'admin.reseller.settings.batch_label',
          'Default batch size (codes)'
        );
      case 'maxUnpaidCodes':
        return t(
          'admin.reseller.settings.max_unpaid_label',
          'Max unpaid codes per reseller'
        );
      case 'pendingCodeTtlDays':
        return t(
          'admin.reseller.settings.ttl_label',
          'Unfunded code expiry (days)'
        );
      case 'remittanceSlaHours':
        return t('admin.reseller.settings.sla_label', 'Remittance SLA (hours)');
      case 'viewBonusWindowDays':
        return t(
          'admin.reseller.settings.window_label',
          'View bonus window (days after publication)'
        );
      case 'minGeoSharePct':
        return t(
          'admin.reseller.settings.geo_label',
          'Min. viewers in eligible countries (%)'
        );
      case 'viewBonusGraceDays':
        return t(
          'admin.reseller.settings.grace_label',
          'Claim grace period (days after the window)'
        );
      case 'maxBonusVideosPerContract':
        return t(
          'admin.reseller.settings.max_videos_label',
          'Max bonus videos per contract (empty = no limit)'
        );
      case 'bonusMinPayoutUsd':
        return t(
          'admin.reseller.settings.min_payout_label',
          'Minimum monthly bonus payout (USD)'
        );
      case 'bonusGeoMode':
        return t('admin.reseller.settings.geo_mode_label', 'Bonus geo mode');
      case 'bonusGeoPlatforms':
        return t(
          'admin.reseller.settings.geo_platforms_label',
          'Platforms that need the country share'
        );
      case 'allowedPlatforms':
        return t(
          'admin.reseller.settings.allowed_platforms_label',
          'Platforms a new contract allows'
        );
      default:
        return t(
          'admin.reseller.settings.countries_label',
          'Eligible countries (ISO codes)'
        );
    }
  };

  const fieldErrors = useMemo(() => {
    const errors: Partial<Record<keyof Draft, string>> = {};
    if (!data || !draft) return errors;
    for (const name of NUMERIC) {
      const meta = data.settings[name];
      const parsed = parseNumeric(draft[name], meta);
      // An unset money key may stay empty (nothing to save), and an empty
      // nullable field means "no limit"; anything else must be a valid number.
      const emptyAllowed =
        draft[name] === '' && (meta.nullable || meta.value === null);
      if (parsed === null && !emptyAllowed) {
        errors[name] = t(
          meta.integer
            ? 'admin.reseller.settings.error_range_integer'
            : 'admin.reseller.settings.error_range_decimal',
          meta.integer
            ? 'Enter a whole number from {min} to {max}.'
            : 'Enter an amount from {min} to {max}, at most 2 decimal places.'
        )
          .replace('{min}', String(meta.min))
          .replace('{max}', String(meta.max));
      }
    }
    if (parseCountries(draft.eligibleCountries) === null) {
      errors.eligibleCountries = t(
        'admin.reseller.settings.error_countries',
        'Enter at least one unique two-letter country code, separated by commas.'
      );
    }
    for (const name of PLATFORM_LISTS) {
      if (draft[name].length === 0) {
        errors[name] = t(
          'admin.reseller.settings.error_platforms',
          'Select at least one platform.'
        );
      }
    }
    const wholesale = parseNumeric(
      draft.wholesalePriceUsd,
      data.settings.wholesalePriceUsd
    );
    const retail = parseNumeric(
      draft.retailPriceUsd,
      data.settings.retailPriceUsd
    );
    if (wholesale !== null && retail !== null && wholesale > retail) {
      errors.wholesalePriceUsd = t(
        'admin.reseller.settings.error_wholesale_above_retail',
        'The wholesale price must not exceed the retail MSRP floor.'
      );
    }
    const batch = parseNumeric(
      draft.defaultBatchSize,
      data.settings.defaultBatchSize
    );
    const maxUnpaid = parseNumeric(
      draft.maxUnpaidCodes,
      data.settings.maxUnpaidCodes
    );
    if (batch !== null && maxUnpaid !== null && batch > maxUnpaid) {
      errors.defaultBatchSize = t(
        'admin.reseller.settings.error_batch_above_max',
        'The default batch size must not exceed the max unpaid codes.'
      );
    }
    return errors;
  }, [data, draft, t]);

  const pendingChanges = useMemo((): PendingChange[] => {
    if (!data || !draft) return [];
    const changes: PendingChange[] = [];
    if (draft.enabled !== (data.settings.enabled.value === true)) {
      changes.push({
        setting: 'enabled',
        from: String(data.settings.enabled.value === true),
        to: String(draft.enabled),
      });
    }
    const claimSaved = data.settings.claimEnabled.value === true;
    if (draft.claimEnabled !== claimSaved) {
      changes.push({
        setting: 'claimEnabled',
        from: String(claimSaved),
        to: String(draft.claimEnabled),
      });
    }
    const reviewsSaved = data.settings.reviewsEnabled.value === true;
    if (draft.reviewsEnabled !== reviewsSaved) {
      changes.push({
        setting: 'reviewsEnabled',
        from: String(reviewsSaved),
        to: String(draft.reviewsEnabled),
      });
    }
    const cardSaved = data.settings.stripeCheckoutEnabled.value === true;
    if (draft.stripeCheckoutEnabled !== cardSaved) {
      changes.push({
        setting: 'stripeCheckoutEnabled',
        from: String(cardSaved),
        to: String(draft.stripeCheckoutEnabled),
      });
    }
    for (const name of NUMERIC) {
      const meta = data.settings[name];
      const parsed = parseNumeric(draft[name], meta);
      const cleared =
        meta.nullable === true && draft[name] === '' && meta.value !== null;
      if (cleared) {
        changes.push({
          setting: name,
          from: String(meta.value),
          to: t('admin.reseller.settings.value_no_limit', 'no limit'),
        });
      } else if (parsed !== null && parsed !== meta.value) {
        changes.push({
          setting: name,
          from:
            data.settings[name].value === null
              ? t('admin.reseller.settings.value_unset', '(unset)')
              : String(data.settings[name].value),
          to: String(parsed),
        });
      }
    }
    const countries = parseCountries(draft.eligibleCountries);
    const savedCountries = data.settings.eligibleCountries.value ?? [];
    if (countries && countries.join(',') !== savedCountries.join(',')) {
      changes.push({
        setting: 'eligibleCountries',
        from: savedCountries.join(', '),
        to: countries.join(', '),
      });
    }
    const savedMode = data.settings.bonusGeoMode.value ?? '';
    if (draft.bonusGeoMode !== savedMode) {
      changes.push({
        setting: 'bonusGeoMode',
        from: savedMode,
        to: draft.bonusGeoMode,
      });
    }
    for (const name of PLATFORM_LISTS) {
      const saved = orderPlatforms(data.settings[name].value ?? []);
      const next = orderPlatforms(draft[name]);
      if (next.length > 0 && next.join(',') !== saved.join(',')) {
        changes.push({
          setting: name,
          from: saved.join(', '),
          to: next.join(', '),
        });
      }
    }
    return changes;
  }, [data, draft, t]);

  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  const reasonValid = reason.trim().length >= 5;
  const canSave =
    pendingChanges.length > 0 && !hasFieldErrors && reasonValid && !isSaving;

  const handleSave = async (): Promise<void> => {
    if (!data || !draft) return;
    const body: Record<string, unknown> = {
      reason: reason.trim(),
      expectedVersion: data.version,
    };
    for (const change of pendingChanges) {
      if (
        change.setting === 'enabled' ||
        change.setting === 'claimEnabled' ||
        change.setting === 'reviewsEnabled' ||
        change.setting === 'stripeCheckoutEnabled'
      )
        body[change.setting] = change.to === 'true';
      else if (change.setting === 'eligibleCountries')
        body['eligibleCountries'] = parseCountries(draft.eligibleCountries);
      else if (change.setting === 'bonusGeoMode')
        body['bonusGeoMode'] = draft.bonusGeoMode;
      else if (
        change.setting === 'bonusGeoPlatforms' ||
        change.setting === 'allowedPlatforms'
      )
        body[change.setting] = orderPlatforms(draft[change.setting]);
      else
        body[change.setting] =
          draft[change.setting] === '' ? null : Number(draft[change.setting]);
    }

    try {
      setIsSaving(true);
      setError(null);
      setNotice(null);
      const response = await fetch('/api/admin/settings/reseller', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json();

      if (response.status === 409 && result.code === 'SETTINGS_STALE') {
        setNotice(
          t(
            'admin.reseller.settings.stale_reloaded',
            'Settings were changed by someone else — reloaded. Review the current values and save again.'
          )
        );
        await load();
        return;
      }
      if (!response.ok) {
        throw new Error(
          result.error ||
            t(
              'admin.reseller.settings.error_save',
              'Failed to save reseller settings'
            )
        );
      }

      showSuccess(
        t('admin.reseller.settings.saved_title', 'Reseller settings saved'),
        t(
          'admin.reseller.settings.saved_description',
          'New contracts use the new figures. Contracts already signed keep the figures they were signed with.'
        )
      );
      setReason('');
      await load();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('admin.reseller.settings.error_save', 'Failed to save')
      );
    } finally {
      setIsSaving(false);
      setConfirmOpen(false);
    }
  };

  if (isLoading && !data) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="h-12 w-12 animate-spin rounded-full border-b-2 border-green-500" />
      </div>
    );
  }

  if (!data || !draft) {
    return (
      <Card className="border-red-600 bg-red-500/10">
        <CardContent className="py-4">
          <p className="text-red-500">
            {error ??
              t(
                'admin.reseller.settings.error_load',
                'Failed to load reseller settings'
              )}
          </p>
        </CardContent>
      </Card>
    );
  }

  const { settings, effective } = data;
  const moneyUnset = data.moneyUnset.length > 0;
  const envKillSwitch = effective.envKillSwitch;

  const wholesaleNum = parseNumeric(
    draft.wholesalePriceUsd,
    settings.wholesalePriceUsd
  );
  const retailNum = parseNumeric(draft.retailPriceUsd, settings.retailPriceUsd);
  const spread =
    wholesaleNum !== null && retailNum !== null
      ? (Math.round(retailNum * 100) - Math.round(wholesaleNum * 100)) / 100
      : null;

  const sourceLabel = (source: Source): string =>
    t(`admin.reseller.settings.source_${source}`, source);

  const renderMeta = (
    meta: SettingMeta<number | boolean | string | string[]>
  ) => (
    <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
      {meta.default !== null && (
        <p>
          {t(
            'admin.reseller.settings.default_label',
            'Default: {value}'
          ).replace(
            '{value}',
            Array.isArray(meta.default)
              ? meta.default.join(', ')
              : String(meta.default)
          )}
        </p>
      )}
      {meta.source === 'unset' && (
        <p className="text-amber-600 dark:text-amber-400">
          {t(
            'admin.reseller.settings.no_default',
            'No default — set a value before creating contracts.'
          )}
        </p>
      )}
      {meta.lastChange ? (
        <p>
          {t(
            'admin.reseller.settings.last_changed',
            'Last changed by {who} on {when}'
          )
            .replace('{who}', meta.lastChange.changedBy)
            .replace('{when}', formatWhen(meta.lastChange.changedAt))}
        </p>
      ) : (
        <p>
          {t(
            'admin.reseller.settings.never_changed',
            'Never changed in the audit history'
          )}
        </p>
      )}
      {meta.invalidStoredValue !== undefined && (
        <p className="text-red-500">
          {t(
            'admin.reseller.settings.invalid_stored',
            'Stored value "{value}" is invalid and is ignored; save a valid value.'
          ).replace('{value}', meta.invalidStoredValue)}
        </p>
      )}
    </div>
  );

  const renderNumeric = (name: NumericName, step: string) => {
    const meta = settings[name];
    return (
      <div
        key={name}
        className="grid gap-2 border-t border-border pt-4 sm:grid-cols-3 sm:gap-6"
      >
        <div>
          <Label htmlFor={`setting-${name}`} className="text-foreground">
            {labelFor(name)}
          </Label>
          <div className="mt-1">
            <Badge
              variant="outline"
              data-testid={`source-${name}`}
              className={sourceBadgeClass(meta.source)}
            >
              {sourceLabel(meta.source)}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {meta.description}
          </p>
        </div>
        <div className="sm:col-span-2">
          <Input
            id={`setting-${name}`}
            data-testid={`input-${name}`}
            type="number"
            inputMode="decimal"
            step={step}
            min={meta.min}
            max={meta.max}
            value={draft[name]}
            onChange={(e) =>
              setDraft({ ...draft, [name]: e.target.value } as Draft)
            }
            className="max-w-[180px]"
            aria-invalid={fieldErrors[name] ? true : undefined}
          />
          {fieldErrors[name] && (
            <p className="mt-1 text-xs text-red-500">{fieldErrors[name]}</p>
          )}
          {renderMeta(meta)}
        </div>
      </div>
    );
  };

  const renderPlatforms = (name: PlatformListName) => (
    <div
      key={name}
      className="grid gap-2 border-t border-border pt-4 sm:grid-cols-3 sm:gap-6"
    >
      <div>
        <p className="text-sm font-medium text-foreground">{labelFor(name)}</p>
        <div className="mt-1">
          <Badge
            variant="outline"
            data-testid={`source-${name}`}
            className={sourceBadgeClass(settings[name].source)}
          >
            {sourceLabel(settings[name].source)}
          </Badge>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {settings[name].description}
        </p>
      </div>
      <div className="sm:col-span-2">
        <div className="flex flex-wrap gap-4">
          {PRIMARY_PLATFORMS.map((platform) => (
            <label
              key={platform}
              className="flex items-center gap-2 text-sm text-foreground"
            >
              <input
                type="checkbox"
                data-testid={`input-${name}-${platform}`}
                checked={draft[name].includes(platform)}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    [name]: e.target.checked
                      ? orderPlatforms([...draft[name], platform])
                      : draft[name].filter((p) => p !== platform),
                  })
                }
              />
              {platform}
            </label>
          ))}
        </div>
        {fieldErrors[name] && (
          <p className="mt-1 text-xs text-red-500">{fieldErrors[name]}</p>
        )}
        {renderMeta(settings[name])}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <ToastContainer toasts={toasts} onDismiss={removeToast} />

      <div>
        <h1 className="text-2xl font-bold text-foreground sm:text-3xl">
          {t('admin.reseller.settings.title', 'Reseller Settings')}
        </h1>
        <p className="mt-1 text-muted-foreground">
          {t(
            'admin.reseller.settings.subtitle',
            'Wholesale pricing and program limits. New contracts copy these figures; signed contracts keep theirs.'
          )}{' '}
          <Link
            href="/admin/system/config-history"
            className="underline hover:text-foreground"
          >
            {t(
              'admin.reseller.settings.history_link',
              'View config change history'
            )}
          </Link>
        </p>
      </div>

      {envKillSwitch ? (
        <div
          data-testid="status-banner"
          className="rounded-lg border border-red-600 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-400"
        >
          {t(
            'admin.reseller.settings.banner_env_stop',
            'Program stopped at deploy level (RESELLER_PROGRAM_ENABLED=false). This page can’t override it.'
          )}
        </div>
      ) : moneyUnset ? (
        <div
          data-testid="status-banner"
          className="rounded-lg border border-amber-500 bg-amber-500/10 p-4 text-sm text-amber-700 dark:text-amber-400"
        >
          {t(
            'admin.reseller.settings.banner_unset',
            'Pricing is not configured: the wholesale price, retail price, view bonus rate and view bonus cap have no default. The program cannot be enabled, and contracts cannot be created, until all four are saved.'
          )}
        </div>
      ) : effective.enabled ? (
        <div
          data-testid="status-banner"
          className="rounded-lg border border-emerald-600 bg-emerald-500/10 p-4 text-sm text-emerald-700 dark:text-emerald-400"
        >
          {t('admin.reseller.settings.banner_active', 'Program enabled')}
        </div>
      ) : (
        <div
          data-testid="status-banner"
          className="rounded-lg border border-border bg-muted/40 p-4 text-sm text-muted-foreground"
        >
          {t(
            'admin.reseller.settings.banner_off',
            'Program off — pricing is configured; enable it when you are ready to go live.'
          )}
        </div>
      )}

      {error && (
        <Card className="border-red-600 bg-red-500/10">
          <CardContent className="py-4">
            <p className="text-red-500">{error}</p>
          </CardContent>
        </Card>
      )}
      {notice && (
        <Card className="border-amber-500 bg-amber-500/10">
          <CardContent className="py-4">
            <p className="text-amber-700 dark:text-amber-400">{notice}</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            {t('admin.reseller.settings.program_card', 'Program switch')}
          </CardTitle>
          <CardDescription>{settings.enabled.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-3">
            <Switch
              id="setting-enabled"
              data-testid="switch-enabled"
              checked={draft.enabled}
              disabled={moneyUnset && !draft.enabled}
              onCheckedChange={(checked) =>
                setDraft({ ...draft, enabled: checked })
              }
            />
            <Label htmlFor="setting-enabled" className="text-foreground">
              {labelFor('enabled')}
            </Label>
            <Badge
              variant="outline"
              data-testid="source-enabled"
              className={sourceBadgeClass(settings.enabled.source)}
            >
              {sourceLabel(settings.enabled.source)}
            </Badge>
          </div>
          {moneyUnset && (
            <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
              {t(
                'admin.reseller.settings.enable_blocked',
                'Disabled until all four pricing settings are saved.'
              )}
            </p>
          )}
          {renderMeta(settings.enabled)}
          <div className="mt-4 border-t border-border pt-4">
            <div className="flex items-center gap-3">
              <Switch
                id="setting-claimEnabled"
                data-testid="switch-claimEnabled"
                checked={draft.claimEnabled}
                onCheckedChange={(checked) =>
                  setDraft({ ...draft, claimEnabled: checked })
                }
              />
              <Label htmlFor="setting-claimEnabled" className="text-foreground">
                {labelFor('claimEnabled')}
              </Label>
              <Badge
                variant="outline"
                data-testid="source-claimEnabled"
                className={sourceBadgeClass(settings.claimEnabled.source)}
              >
                {sourceLabel(settings.claimEnabled.source)}
              </Badge>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {settings.claimEnabled.description}
            </p>
            {renderMeta(settings.claimEnabled)}
          </div>
          <div className="mt-4 border-t border-border pt-4">
            <div className="flex items-center gap-3">
              <Switch
                id="setting-reviewsEnabled"
                data-testid="switch-reviewsEnabled"
                checked={draft.reviewsEnabled}
                onCheckedChange={(checked) =>
                  setDraft({ ...draft, reviewsEnabled: checked })
                }
              />
              <Label
                htmlFor="setting-reviewsEnabled"
                className="text-foreground"
              >
                {labelFor('reviewsEnabled')}
              </Label>
              <Badge
                variant="outline"
                data-testid="source-reviewsEnabled"
                className={sourceBadgeClass(settings.reviewsEnabled.source)}
              >
                {sourceLabel(settings.reviewsEnabled.source)}
              </Badge>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {settings.reviewsEnabled.description}
            </p>
            {renderMeta(settings.reviewsEnabled)}
          </div>
          <div className="mt-4 border-t border-border pt-4">
            <div className="flex items-center gap-3">
              <Switch
                id="setting-stripeCheckoutEnabled"
                data-testid="switch-stripeCheckoutEnabled"
                aria-describedby="warning-stripeCheckoutEnabled"
                checked={draft.stripeCheckoutEnabled}
                onCheckedChange={(checked) =>
                  setDraft({ ...draft, stripeCheckoutEnabled: checked })
                }
              />
              <Label
                htmlFor="setting-stripeCheckoutEnabled"
                className="text-foreground"
              >
                {labelFor('stripeCheckoutEnabled')}
              </Label>
              <Badge
                variant="outline"
                data-testid="source-stripeCheckoutEnabled"
                className={sourceBadgeClass(
                  settings.stripeCheckoutEnabled.source
                )}
              >
                {sourceLabel(settings.stripeCheckoutEnabled.source)}
              </Badge>
            </div>
            {/* The reseller agreement states no card payment (owner's note, 2026-12-24). */}
            <p
              id="warning-stripeCheckoutEnabled"
              data-testid="warning-stripeCheckoutEnabled"
              className="mt-2 text-sm font-medium text-amber-600 dark:text-amber-400"
            >
              {t(
                'admin.reseller.settings.stripe_checkout_warning',
                'Do not switch on due to no agreement stated in reseller contract'
              )}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {settings.stripeCheckoutEnabled.description}
            </p>
            {renderMeta(settings.stripeCheckoutEnabled)}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {t('admin.reseller.settings.pricing_card', 'Pricing & spread')}
          </CardTitle>
          <CardDescription>
            {t(
              'admin.reseller.settings.pricing_card_desc',
              'Confidential (Agreement 8.2): never shown to customers.'
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {renderNumeric('wholesalePriceUsd', '0.01')}
          {renderNumeric('retailPriceUsd', '0.01')}
          <p
            data-testid="spread-preview"
            className="border-t border-border pt-4 text-sm text-foreground"
          >
            {t(
              'admin.reseller.settings.spread_label',
              'Reseller spread (retail − wholesale):'
            )}{' '}
            <strong>
              {spread === null
                ? t('admin.reseller.settings.spread_unknown', '—')
                : `USD ${spread.toFixed(2)}`}
            </strong>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {t('admin.reseller.settings.inventory_card', 'Inventory & SLA')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {INVENTORY.map((name) => renderNumeric(name, '1'))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {t(
              'admin.reseller.settings.bonus_card',
              'View bonus & eligible countries'
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {renderNumeric('viewBonusRatePer1kUsd', '0.01')}
          {renderNumeric('viewBonusCapUsd', '0.01')}
          {renderNumeric('viewBonusWindowDays', '1')}
          {renderNumeric('minGeoSharePct', '0.01')}
          <p className="border-t border-border pt-4 text-sm text-muted-foreground">
            {t(
              'admin.reseller.settings.v33_note',
              'The settings below apply to agreement v3.3 contracts only. New drafts still use v3.1, which keeps its own terms.'
            )}
          </p>
          {renderNumeric('viewBonusGraceDays', '1')}
          {renderNumeric('maxBonusVideosPerContract', '1')}
          {renderNumeric('bonusMinPayoutUsd', '0.01')}
          <div className="grid gap-2 border-t border-border pt-4 sm:grid-cols-3 sm:gap-6">
            <div>
              <Label htmlFor="setting-bonusGeoMode" className="text-foreground">
                {labelFor('bonusGeoMode')}
              </Label>
              <div className="mt-1">
                <Badge
                  variant="outline"
                  data-testid="source-bonusGeoMode"
                  className={sourceBadgeClass(settings.bonusGeoMode.source)}
                >
                  {sourceLabel(settings.bonusGeoMode.source)}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {settings.bonusGeoMode.description}
              </p>
            </div>
            <div className="sm:col-span-2">
              <select
                id="setting-bonusGeoMode"
                data-testid="input-bonusGeoMode"
                className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
                value={draft.bonusGeoMode}
                onChange={(e) =>
                  setDraft({ ...draft, bonusGeoMode: e.target.value })
                }
              >
                {BONUS_GEO_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
              {renderMeta(settings.bonusGeoMode)}
            </div>
          </div>
          {PLATFORM_LISTS.map(renderPlatforms)}
          <div className="grid gap-2 border-t border-border pt-4 sm:grid-cols-3 sm:gap-6">
            <div>
              <Label
                htmlFor="setting-eligibleCountries"
                className="text-foreground"
              >
                {labelFor('eligibleCountries')}
              </Label>
              <div className="mt-1">
                <Badge
                  variant="outline"
                  data-testid="source-eligibleCountries"
                  className={sourceBadgeClass(
                    settings.eligibleCountries.source
                  )}
                >
                  {sourceLabel(settings.eligibleCountries.source)}
                </Badge>
              </div>
            </div>
            <div className="sm:col-span-2">
              <Input
                id="setting-eligibleCountries"
                data-testid="input-eligibleCountries"
                value={draft.eligibleCountries}
                onChange={(e) =>
                  setDraft({ ...draft, eligibleCountries: e.target.value })
                }
                className="max-w-[320px]"
                aria-invalid={fieldErrors.eligibleCountries ? true : undefined}
              />
              {fieldErrors.eligibleCountries && (
                <p className="mt-1 text-xs text-red-500">
                  {fieldErrors.eligibleCountries}
                </p>
              )}
              {renderMeta(settings.eligibleCountries)}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {t('admin.reseller.settings.save_card', 'Save changes')}
          </CardTitle>
          <CardDescription>
            {pendingChanges.length === 0
              ? t('admin.reseller.settings.no_changes', 'No unsaved changes.')
              : t(
                  'admin.reseller.settings.n_changes',
                  '{count} unsaved change(s).'
                ).replace('{count}', String(pendingChanges.length))}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Label htmlFor="setting-reason" className="text-foreground">
            {t('admin.reseller.settings.reason_label', 'Reason (required)')}
          </Label>
          <Textarea
            id="setting-reason"
            data-testid="input-reason"
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            data-testid="save-button"
            disabled={!canSave}
            onClick={() => setConfirmOpen(true)}
          >
            {t('admin.reseller.settings.save', 'Save')}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            {t('admin.reseller.settings.recent_card', 'Recent changes')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.recentChanges.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t(
                'admin.reseller.settings.recent_empty',
                'No changes recorded yet.'
              )}
            </p>
          ) : (
            <ul className="space-y-2 text-sm">
              {data.recentChanges.map((change) => (
                <li key={change.id} className="text-muted-foreground">
                  <span className="text-foreground">{change.configKey}</span>{' '}
                  {change.oldValue} → {change.newValue} · {change.changedBy} ·{' '}
                  {formatWhen(change.changedAt)}
                  {change.reason ? ` · ${change.reason}` : ''}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(
                'admin.reseller.settings.confirm_title',
                'Save reseller settings?'
              )}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
                <p>
                  {t(
                    'admin.reseller.settings.confirm_body',
                    'These changes apply to new contracts from now on. Signed contracts are not repriced.'
                  )}
                </p>
                <ul className="mt-2 list-disc pl-5">
                  {pendingChanges.map((change) => (
                    <li key={change.setting}>
                      {labelFor(change.setting)}: {change.from} → {change.to}
                    </li>
                  ))}
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('admin.reseller.settings.cancel', 'Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="confirm-save"
              disabled={isSaving}
              onClick={(e) => {
                e.preventDefault();
                void handleSave();
              }}
            >
              {t('admin.reseller.settings.confirm', 'Save')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
