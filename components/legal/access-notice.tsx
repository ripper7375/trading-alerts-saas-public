'use client';

import Link from 'next/link';

import { BusinessContact } from '@/components/legal/business-contact';
import { useLocale } from '@/lib/context/locale-context';

/**
 * The notice under a page where access is bought or activated (checkout,
 * redeem): what the service is, the age limit, and where the terms are.
 */
export function AccessNotice(): React.ReactElement {
  const { t } = useLocale();

  return (
    <div
      className="mx-auto max-w-xl space-y-1 px-4 pb-8 text-center text-xs text-muted-foreground"
      data-testid="access-notice"
    >
      <p>
        {t(
          'legal.not_advice',
          'Information and analysis only, not investment advice.'
        )}{' '}
        {t('legal.adults_only', 'For users aged 18 and over.')}
      </p>
      <p className="flex flex-wrap items-center justify-center gap-x-3">
        <Link href="/terms" className="underline underline-offset-4">
          {t('Terms of Service')}
        </Link>
        <Link href="/terms#refunds" className="underline underline-offset-4">
          {t('legal.refunds_title', 'Refunds and Cancellation')}
        </Link>
        <Link href="/disclaimer" className="underline underline-offset-4">
          {t('Risk Disclaimer')}
        </Link>
      </p>
      <BusinessContact />
    </div>
  );
}
