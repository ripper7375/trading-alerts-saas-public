'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import {
  CODE_STATUS_LABELS,
  CONTRACT_STATUS_LABELS,
  PLATFORM_LABELS,
  TAX_STATUS_LABELS,
  labelOf,
} from './labels';
import { formatUsd, type DashboardData } from './types';

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex flex-wrap justify-between gap-2 border-b border-border py-2 last:border-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium text-foreground">{children}</dd>
    </div>
  );
}

export function OverviewTab({
  data,
}: {
  data: DashboardData;
}): React.ReactElement {
  const { t, formatDate } = useLocale();
  const [copied, setCopied] = useState(false);
  const { contract, reseller, inventory } = data;

  const copyLink = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(reseller.utmUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access can be blocked: the link stays visible to copy by hand.
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="rounded-lg border border-border bg-card p-5">
        <h2 className="mb-3 text-lg font-semibold text-foreground">
          {t('reseller.contract.title', 'Contract')}
        </h2>
        {contract ? (
          <dl data-testid="reseller-contract">
            <Row label={t('reseller.contract.number', 'Contract no.')}>
              {contract.contractNumber}
            </Row>
            <Row label={t('reseller.contract.status', 'Status')}>
              {labelOf(t, CONTRACT_STATUS_LABELS, contract.status)}
            </Row>
            <Row label={t('reseller.contract.period', 'Term')}>
              {formatDate(contract.startDate)} - {formatDate(contract.endDate)}
            </Row>
            <Row label={t('reseller.contract.days_left_label', 'Time left')}>
              {t('reseller.contract.days_left', '{days} days left').replace(
                '{days}',
                String(contract.daysRemaining)
              )}
            </Row>
            <Row label={t('reseller.contract.code_price', 'Price per code')}>
              {formatUsd(contract.codePriceUsd)}
            </Row>
            <Row
              label={t('reseller.contract.code_days', 'Days of PRO per code')}
            >
              {contract.codeDurationDays}
            </Row>
            <Row
              label={t('reseller.contract.max_unpaid', 'Unpaid codes allowed')}
            >
              {contract.maxUnpaidCodes}
            </Row>
            <Row
              label={t(
                'reseller.contract.sla',
                'Payment deadline after a sale (hours)'
              )}
            >
              {contract.remittanceSlaHours}
            </Row>
            <Row
              label={t(
                'reseller.contract.bonus_rate',
                'View Bonus per 1,000 views'
              )}
            >
              {formatUsd(contract.bonusRatePer1kUsd)}
            </Row>
            <Row
              label={t(
                'reseller.contract.bonus_cap',
                'View Bonus cap per video'
              )}
            >
              {formatUsd(contract.bonusCapUsd)}
            </Row>
            <Row
              label={t(
                'reseller.contract.bonus_window',
                'Days until a claim opens'
              )}
            >
              {contract.bonusWindowDays}
            </Row>
            {contract.bonusGraceDays !== null ? (
              <Row
                label={t(
                  'reseller.contract.grace_days',
                  'Days to file a claim after it opens'
                )}
              >
                {contract.bonusGraceDays}
              </Row>
            ) : null}
            {contract.maxBonusVideos !== null ? (
              <Row
                label={t('reseller.contract.max_videos', 'Bonus videos used')}
              >
                {contract.bonusVideosUsed} / {contract.maxBonusVideos}
              </Row>
            ) : null}
            <Row
              label={t(
                'reseller.contract.min_geo',
                'Minimum audience share from eligible countries'
              )}
            >
              {contract.bonusGeoMode === 'VIEWS_ONLY'
                ? t(
                    'reseller.contract.geo_views_only',
                    'Not required (views only)'
                  )
                : `${contract.minGeoSharePct}%`}
            </Row>
            {contract.bonusGeoMode === 'VIEWS_AND_GEO' ? (
              <Row
                label={t(
                  'reseller.contract.geo_platforms',
                  'Platforms where the audience share applies'
                )}
              >
                {contract.allowedPlatforms
                  .filter((p) => contract.bonusGeoPlatforms.includes(p))
                  .map((p) => labelOf(t, PLATFORM_LABELS, p))
                  .join(', ')}
              </Row>
            ) : null}
          </dl>
        ) : (
          <p
            className="text-muted-foreground"
            data-testid="reseller-no-contract"
          >
            {t(
              'reseller.contract.none',
              'You have no active contract. Contact DavinTrade to start or renew one.'
            )}
          </p>
        )}
      </section>

      <div className="space-y-6">
        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-3 text-lg font-semibold text-foreground">
            {t('reseller.profile.title', 'Your partner account')}
          </h2>
          <dl>
            <Row label={t('reseller.profile.handle', 'Partner handle')}>
              {reseller.partnerHandle}
            </Row>
            <Row label={t('reseller.profile.strikes', 'Compliance strikes')}>
              {reseller.complianceStrikes}
            </Row>
            <Row label={t('reseller.profile.tax', 'W-8BEN status')}>
              {labelOf(t, TAX_STATUS_LABELS, reseller.taxDocStatus)}
            </Row>
          </dl>
          <div className="mt-4 space-y-2">
            <p className="text-sm text-muted-foreground">
              {t('reseller.profile.bio_link', 'Your bio link')}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all rounded bg-muted px-2 py-1 text-sm">
                {reseller.utmUrl}
              </code>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={copyLink}
              >
                {copied
                  ? t('reseller.copied', 'Copied')
                  : t('reseller.copy', 'Copy')}
              </Button>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-border bg-card p-5">
          <h2 className="mb-3 text-lg font-semibold text-foreground">
            {t('reseller.inventory.title', 'Code inventory')}
          </h2>
          <dl
            className="grid grid-cols-3 gap-3 text-center"
            data-testid="reseller-inventory"
          >
            {(
              [
                ['PENDING_PAYMENT', inventory.pendingPayment],
                ['ACTIVE', inventory.active],
                ['REDEEMED', inventory.redeemed],
              ] as const
            ).map(([status, count]) => (
              <div key={status} className="rounded-md bg-muted p-3">
                <dd className="text-2xl font-bold text-foreground">{count}</dd>
                <dt className="text-sm text-muted-foreground">
                  {labelOf(t, CODE_STATUS_LABELS, status)}
                </dt>
              </div>
            ))}
          </dl>
          {inventory.waitingCustomers > 0 ? (
            <p
              className="mt-3 rounded-md bg-primary/10 p-3 text-sm font-medium text-primary"
              data-testid="reseller-waiting-count"
            >
              {t(
                'reseller.overview.waiting',
                'Customers waiting for your payment: {count}'
              ).replace('{count}', String(inventory.waitingCustomers))}
            </p>
          ) : null}
          {inventory.openProblemCases > 0 ? (
            <p
              className="mt-3 rounded-md bg-primary/10 p-3 text-sm font-medium text-primary"
              data-testid="reseller-problem-count"
            >
              {t(
                'reseller.overview.problems',
                'Customers with an open problem: {count}'
              ).replace('{count}', String(inventory.openProblemCases))}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
