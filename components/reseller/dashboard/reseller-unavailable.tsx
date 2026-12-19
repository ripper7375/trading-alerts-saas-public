'use client';

import Link from 'next/link';

import { useLocale } from '@/lib/context/locale-context';

/** What a reseller sees when the portal is closed to them (suspended account, program paused). */
export function ResellerUnavailable({
  reason,
}: {
  reason: 'not-active' | 'disabled';
}): React.ReactElement {
  const { t } = useLocale();
  return (
    <main className="mx-auto flex min-h-[50vh] max-w-xl flex-col justify-center gap-4 px-4 py-12 text-center">
      <h1 className="text-2xl font-bold text-foreground">
        {t(
          'reseller.unavailable.title',
          'The reseller portal is not available'
        )}
      </h1>
      <p className="text-muted-foreground" data-testid="reseller-unavailable">
        {reason === 'not-active'
          ? t(
              'reseller.unavailable.not_active',
              'Your reseller account is not active. Please contact DavinTrade support.'
            )
          : t(
              'reseller.unavailable.disabled',
              'The reseller program is paused right now. Please try again later.'
            )}
      </p>
      <Link className="underline" href="/dashboard">
        {t('Go to Dashboard')}
      </Link>
    </main>
  );
}
