'use client';

import { useLocale } from '@/lib/context/locale-context';
import { cn } from '@/lib/utils';

/**
 * Prices are quoted without tax: say so wherever a purchase can start. Tax is
 * added only in countries where we are registered to collect it.
 */
export function TaxExcludedNote({
  className,
}: {
  className?: string;
}): React.ReactElement {
  const { t } = useLocale();

  return (
    <p className={cn('text-xs text-muted-foreground', className)}>
      {t(
        'pricing.tax_excluded',
        'Prices exclude taxes. Where we are required to collect tax in your country, it is added at checkout.'
      )}
    </p>
  );
}
