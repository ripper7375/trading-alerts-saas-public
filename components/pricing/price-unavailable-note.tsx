'use client';

import { useLocale } from '@/lib/context/locale-context';

/** Shown under the plans when the price could not be read: no number is guessed. */
export function PriceUnavailableNote({
  price,
}: {
  price: number;
}): React.ReactElement | null {
  const { t } = useLocale();
  if (Number.isFinite(price)) return null;

  return (
    <p
      role="status"
      className="mx-auto mt-4 max-w-xl text-center text-sm font-bold text-amber-700 dark:text-amber-400"
    >
      {t(
        'pricing.unavailable',
        'Prices are temporarily unavailable. Please refresh the page.'
      )}
    </p>
  );
}
