'use client';

import { useLocale } from '@/lib/context/locale-context';
import type { FxRateProvider } from '@/lib/fx/rate-contract';
import { useIsServerOrHydrating } from '@/lib/hooks/useIsServerOrHydrating';
import { cn } from '@/lib/utils';

const PROVIDERS: Record<
  Exclude<FxRateProvider, 'fixed'>,
  { name: string; href: string }
> = {
  currencybeacon: {
    name: 'CurrencyBeacon',
    href: 'https://currencybeacon.com/',
  },
  frankfurter: {
    name: 'Frankfurter',
    href: 'https://frankfurter.dev/',
  },
};

export interface FxRateAttributionProps {
  className?: string;
}

/** Attributes the snapshot used for the displayed subscription conversion. */
export function FxRateAttribution({ className }: FxRateAttributionProps) {
  const { t, usdRates, serverUsdRates, formatDateTime } = useLocale();
  // The pricing section hydrates in its own Suspense boundary, possibly after
  // the provider has refreshed the rates and moved to the visitor's timezone.
  // Hydrate what the server rendered; the time, which depends on that zone,
  // is only ever written in the browser (its line is held to avoid a shift).
  const hydrating = useIsServerOrHydrating();
  const snapshot = hydrating ? serverUsdRates : usdRates;
  const provider = snapshot?.provider;
  const source = provider && provider !== 'fixed' ? PROVIDERS[provider] : null;
  const updatedAt = snapshot?.rateUpdatedAt;
  const sourceUpdatedAt =
    source && updatedAt && Number.isFinite(Date.parse(updatedAt))
      ? updatedAt
      : null;

  return (
    <div className={cn('space-y-1 text-xs text-muted-foreground', className)}>
      <p>
        {source ? (
          <>
            {t('fx.attribution.source', 'Indicative exchange rates:')}{' '}
            <a
              href={source.href}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2 hover:text-foreground"
            >
              {source.name}
            </a>
          </>
        ) : (
          t(
            'fx.attribution.fixed',
            'Indicative prices use reference exchange rates.'
          )
        )}
      </p>
      {sourceUpdatedAt ? (
        <p className={cn(hydrating && 'invisible')}>
          {t('fx.attribution.updated', 'Source updated:')}{' '}
          {hydrating ? null : (
            <time dateTime={sourceUpdatedAt}>
              {formatDateTime(sourceUpdatedAt)}
            </time>
          )}
        </p>
      ) : null}
    </div>
  );
}
