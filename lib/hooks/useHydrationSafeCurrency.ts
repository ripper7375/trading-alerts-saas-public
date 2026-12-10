'use client';

import { useLocale } from '@/lib/context/locale-context';
import { useIsServerOrHydrating } from './useIsServerOrHydrating';

/**
 * `formatCurrency` for prices inside a <Suspense> boundary. Such a boundary
 * can hydrate after the rates were refreshed or the visitor's currency was
 * applied, so it formats as the server did while hydrating, then as usual.
 */
export function useHydrationSafeCurrency(): (amountInUSD: number) => string {
  const { formatCurrency, formatServerCurrency } = useLocale();
  return useIsServerOrHydrating() ? formatServerCurrency : formatCurrency;
}
