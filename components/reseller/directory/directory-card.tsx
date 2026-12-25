'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';

import { useLocale } from '@/lib/context/locale-context';
import type { DirectoryItem, DirectoryStatus } from '@/lib/reseller/directory';

const PLATFORM_NAMES: Record<string, string> = {
  TIKTOK: 'TikTok',
  INSTAGRAM_REELS: 'Instagram Reels',
  FACEBOOK_REELS: 'Facebook Reels',
  YOUTUBE_SHORTS: 'YouTube Shorts',
  X: 'X',
};

/** Brand names: the same in every language. */
const CHAT_APP_NAMES: Record<string, string> = {
  LINE: 'LINE',
  TELEGRAM: 'Telegram',
  WHATSAPP: 'WhatsApp',
  ZALO: 'Zalo',
  MESSENGER: 'Messenger',
};

/** A regional-indicator flag for a two-letter code; '' when the code is not two letters. */
export function flagEmoji(country: string): string {
  if (!/^[A-Z]{2}$/.test(country)) return '';
  return String.fromCodePoint(
    ...[...country].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65)
  );
}

/** The country's name in the viewer's language, or the code when the runtime cannot say. */
export function countryName(country: string, language: string): string {
  try {
    return (
      new Intl.DisplayNames([language], { type: 'region' }).of(country) ??
      country
    );
  } catch {
    return country;
  }
}

const STATUS_STYLE: Record<
  DirectoryStatus,
  { box: string; badge: string; Icon: typeof ShieldCheck }
> = {
  VERIFIED_ACTIVE: {
    box: 'border-green-300 dark:border-green-800',
    badge: 'bg-green-100 text-green-900 dark:bg-green-950 dark:text-green-200',
    Icon: ShieldCheck,
  },
  SUSPENDED: {
    box: 'border-amber-400 dark:border-amber-700',
    badge: 'bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200',
    Icon: ShieldAlert,
  },
  NO_LONGER_AUTHORIZED: {
    box: 'border-red-400 dark:border-red-800',
    badge: 'bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200',
    Icon: ShieldX,
  },
};

export function StatusBadge({
  status,
}: {
  status: DirectoryStatus;
}): React.ReactElement {
  const { t } = useLocale();
  const { badge, Icon } = STATUS_STYLE[status];
  const label =
    status === 'VERIFIED_ACTIVE'
      ? t('reseller.directory.status_verified', 'Verified Active')
      : status === 'SUSPENDED'
        ? t('reseller.directory.status_suspended', 'Suspended')
        : t('reseller.directory.status_revoked', 'No longer authorized');
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${badge}`}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

function CopyButton({ value }: { value: string }): React.ReactElement {
  const { t } = useLocale();
  const [copied, setCopied] = useState(false);
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the handle stays selectable text beside the button.
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      className="rounded border px-2 py-0.5 text-xs hover:bg-muted"
    >
      {copied
        ? t('reseller.directory.copied', 'Copied')
        : t('reseller.directory.copy', 'Copy')}
    </button>
  );
}

/** The rating and punctuality lines, present only while reviews are on (see the item). */
export function RatingSummary({
  item,
}: {
  item: DirectoryItem;
}): React.ReactElement | null {
  const { t } = useLocale();
  const { ratingCount, ratingAverage, paidOnTimePct } = item;
  if (ratingCount === undefined) return null;
  const rating =
    ratingAverage !== undefined
      ? t(
          'reseller.reviews.rating_summary',
          'Rating {average}/5 · Reviews: {count}'
        )
          .replace('{average}', String(ratingAverage))
          .replace('{count}', String(ratingCount))
      : ratingCount > 0
        ? t('reseller.reviews.count', 'Reviews: {count}').replace(
            '{count}',
            String(ratingCount)
          )
        : t('reseller.reviews.none', 'No reviews yet');
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium">{rating}</p>
      {paidOnTimePct !== undefined ? (
        <>
          <p>
            {t(
              'reseller.reviews.paid_on_time',
              'Paid within the window: {pct}%'
            ).replace('{pct}', String(paidOnTimePct))}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              'reseller.reviews.paid_on_time_hint',
              'Share of registered codes this reseller paid for in time over the last 90 days.'
            )}
          </p>
        </>
      ) : null}
    </div>
  );
}

/**
 * One partner. A verified, published partner shows the full card; any other status shows the
 * handle, the country, the badge and a plain "do not pay" warning, and nothing else (the item
 * itself carries nothing else: see `buildDirectoryItem`).
 */
export function DirectoryCard({
  item,
  linkToReviews = true,
}: {
  item: DirectoryItem;
  /** false on the reviews page itself. */
  linkToReviews?: boolean;
}): React.ReactElement {
  const { t, language } = useLocale();
  const { box } = STATUS_STYLE[item.status];
  const flag = flagEmoji(item.country);
  const verified = item.status === 'VERIFIED_ACTIVE';
  const hasProfile = Boolean(
    item.displayName ||
      item.primaryChannelUrl ||
      item.publicContactHandle ||
      item.verifiedSinceYearMonth
  );

  return (
    <li
      className={`flex flex-col gap-3 rounded-lg border-2 bg-card p-4 text-card-foreground ${box}`}
      data-status={item.status}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            {t('reseller.directory.handle', 'Partner handle')}
          </p>
          <p className="break-all font-mono text-lg font-semibold" dir="ltr">
            @{item.partnerHandle}
          </p>
        </div>
        <StatusBadge status={item.status} />
      </div>

      {item.displayName ? (
        <p className="text-base font-medium">{item.displayName}</p>
      ) : null}

      <p className="text-sm" title={item.country}>
        <span aria-hidden="true">{flag} </span>
        {countryName(item.country, language)}
      </p>

      {item.status === 'SUSPENDED' ? (
        <p
          role="alert"
          className="rounded bg-amber-50 p-2 text-sm font-medium text-amber-950 dark:bg-amber-950/50 dark:text-amber-100"
        >
          {t(
            'reseller.directory.warn_suspended',
            'Temporarily suspended — do NOT send payment until status returns to Verified Active.'
          )}
        </p>
      ) : null}
      {item.status === 'NO_LONGER_AUTHORIZED' ? (
        <p
          role="alert"
          className="rounded bg-red-50 p-2 text-sm font-medium text-red-950 dark:bg-red-950/50 dark:text-red-100"
        >
          {t(
            'reseller.directory.warn_revoked',
            'No longer an authorized reseller — do NOT send payment.'
          )}
        </p>
      ) : null}
      {verified && !hasProfile ? (
        <p className="text-sm text-muted-foreground">
          {t(
            'reseller.directory.verified_unlisted',
            'This handle is an authorized reseller. No public profile is shown for it.'
          )}
        </p>
      ) : null}

      {verified && hasProfile ? (
        <dl className="space-y-2 text-sm">
          {item.primaryPlatform ? (
            <div>
              <dt className="text-xs text-muted-foreground">
                {t('reseller.directory.platform', 'Platform')}
              </dt>
              <dd>
                {item.primaryChannelUrl ? (
                  <a
                    href={item.primaryChannelUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline"
                  >
                    {PLATFORM_NAMES[item.primaryPlatform] ??
                      item.primaryPlatform}
                    <span className="sr-only">
                      {' '}
                      {t(
                        'reseller.directory.opens_new_tab',
                        '(opens in a new tab)'
                      )}
                    </span>
                  </a>
                ) : (
                  (PLATFORM_NAMES[item.primaryPlatform] ?? item.primaryPlatform)
                )}
              </dd>
            </div>
          ) : null}
          {item.publicContactChannel && item.publicContactHandle ? (
            <div>
              <dt className="text-xs text-muted-foreground">
                {t('reseller.directory.chat', 'Official business chat')}
              </dt>
              <dd className="flex flex-wrap items-center gap-2">
                <span>
                  {CHAT_APP_NAMES[item.publicContactChannel] ??
                    item.publicContactChannel}
                </span>
                <span className="break-all font-mono" dir="ltr">
                  {item.publicContactHandle}
                </span>
                <CopyButton value={item.publicContactHandle} />
              </dd>
            </div>
          ) : null}
          {item.verifiedSinceYearMonth ? (
            <div>
              <dt className="text-xs text-muted-foreground">
                {t('reseller.directory.since', 'Verified since')}
              </dt>
              <dd dir="ltr" className="text-start">
                {item.verifiedSinceYearMonth}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      {verified && item.ratingCount !== undefined ? (
        <div className="mt-auto space-y-2 border-t pt-3">
          <RatingSummary item={item} />
          {linkToReviews ? (
            <Link
              href={`/reseller/directory/${item.partnerHandle}`}
              className="inline-block text-sm font-medium text-primary underline"
            >
              {t('reseller.reviews.see', 'See reviews')}
            </Link>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
