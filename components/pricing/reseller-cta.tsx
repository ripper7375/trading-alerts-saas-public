'use client';

import Link from 'next/link';

import { useLocale } from '@/lib/context/locale-context';

/**
 * Shown under the plan cards: monthly access is sold by Authorized Resellers as
 * activation codes. No price is quoted here, because each reseller sets the
 * retail terms in its own agreement.
 */
export function ResellerCta(): React.ReactElement {
  const { t } = useLocale();

  return (
    <div
      className="mx-auto mt-6 max-w-3xl space-y-2 text-center text-sm text-slate-700 dark:text-slate-300"
      data-testid="reseller-cta"
    >
      <p>
        {t(
          'pricing.reseller_prompt',
          'Prefer to pay with a local method? Buy a PRO activation code from an Authorized Reseller.'
        )}
      </p>
      <p className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 font-bold text-amber-700 dark:text-amber-400">
        <Link href="/reseller/directory" className="hover:underline">
          {t('pricing.reseller_find', 'Verify an authorized reseller')} →
        </Link>
        <Link href="/redeem" className="hover:underline">
          {t('pricing.reseller_redeem', 'Redeem a code')} →
        </Link>
      </p>
      <p className="text-xs text-slate-600 dark:text-slate-400">
        {t(
          'legal.not_advice',
          'Information and analysis only, not investment advice.'
        )}
      </p>
    </div>
  );
}
